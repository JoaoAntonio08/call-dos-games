"""Fantasy, fase 1: o laço de coleta com PostgreSQL de verdade e fontes falsas (respostas salvas, sem internet).

Confere o que importa para o orçamento: só busca o que precisa, uma súmula por jogo e nunca de novo,
e para no teto do dia.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")

FIX = Path(__file__).parent / "fixtures" / "fantasy"


def load(name: str) -> dict:
    return json.loads((FIX / name).read_text(encoding="utf-8"))


class FakeFd:
    def __init__(self) -> None:
        self.calls = 0

    async def season_matches(self, code: str):
        from app.fantasy.fontes import parse_fd_matches

        self.calls += 1
        return parse_fd_matches(load("fd_bsa_20261018.json"))


class FakeEspn:
    def __init__(self) -> None:
        self.calls: list[str] = []

    async def teams(self, league):
        from app.fantasy.fontes import parse_espn_scoreboard

        self.calls.append("teams")
        evs = parse_espn_scoreboard(load("espn_scoreboard_20261018.json"))
        return [t for e in evs for t in (e.home.team, e.away.team)]

    async def roster(self, league, team_id):
        self.calls.append(f"roster:{team_id}")
        return []

    async def scoreboard(self, league, day):
        from app.fantasy.fontes import parse_espn_scoreboard

        self.calls.append(f"sb:{day}")
        return parse_espn_scoreboard(load("espn_scoreboard_20261018.json")) if day == "20261018" else []

    async def summary(self, league, event_id):
        from app.fantasy.fontes import parse_espn_summary

        self.calls.append(f"sum:{event_id}")
        name = FIX / f"espn_summary_{event_id}.json"
        data = load(name.name) if name.exists() else load("espn_summary_401841276.json")
        sheet = parse_espn_summary(data)
        sheet.event_id = event_id
        return sheet


@pytest.mark.asyncio
async def test_coleta_fetches_only_what_is_needed_and_respects_the_cap():
    from app import core
    from app.fantasy.coleta import Coleta
    from app.fantasy.orcamento import Budget
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        for t in ("fantasy_player_stats", "fantasy_matches", "fantasy_players", "fantasy_team_map", "fantasy_comp_teams",
                  "fantasy_teams", "fantasy_calls", "fantasy_sync", "fantasy_server_comps"):
            await db.execute(f"DELETE FROM {t}")
        uid, sid = core.new_id(), core.new_id()
        await db.execute("INSERT INTO users (id, username, display_name) VALUES ($1, $2, 'Fã')", uid, f"fa{uid % 10**8}")
        await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Liga', $2)", sid, uid)

        clock = {"now": datetime(2026, 10, 18, 23, 0, tzinfo=timezone.utc)}
        fd, espn = FakeFd(), FakeEspn()
        col = Coleta(db, fd, espn, Budget(limit=100), now=lambda: clock["now"])

        # nenhum servidor joga: nenhuma chamada
        assert await col.tick() == {"calendar": 0, "teams": 0, "rosters": 0, "scoreboards": 0, "sheets": 0}
        assert fd.calls == 0 and espn.calls == []

        await db.execute("INSERT INTO fantasy_server_comps (server_id, comp) VALUES ($1, 'BSA')", sid)
        await col.tick()
        assert fd.calls == 1
        assert await db.fetchval("SELECT count(*) FROM fantasy_matches") == 6
        # 1 placar por dia de jogo, não 1 por jogo
        sb = [c for c in espn.calls if c.startswith("sb:")]
        assert sorted(set(sb)) == sb and "sb:20261018" in sb
        # 4 jogos casados, todos acabados, 4 súmulas
        assert await db.fetchval("SELECT count(*) FROM fantasy_matches WHERE espn_id IS NOT NULL") == 4
        sums = [c for c in espn.calls if c.startswith("sum:")]
        assert len(sums) == 4 == len(set(sums))
        assert await db.fetchval("SELECT count(*) FROM fantasy_matches WHERE stats_done") == 4
        assert await db.fetchval("SELECT count(*) FROM fantasy_player_stats") > 4 * 22
        # cores dos times guardadas para o escudo genérico
        assert await db.fetchval("SELECT count(*) FROM fantasy_teams WHERE color LIKE '#%'") >= 8
        # o que foi gasto ficou registrado no dia de Brasília
        used = await db.fetchval("SELECT calls FROM fantasy_calls WHERE source = 'espn'")
        assert used == len(espn.calls)

        # nova volta logo depois: tabela não é buscada de novo e súmula nunca se repete
        before = list(espn.calls)
        clock["now"] += timedelta(minutes=1)
        await col.tick()
        assert fd.calls == 1
        assert not [c for c in espn.calls[len(before):] if c.startswith("sum:")]

        # posição aprendida nos jogos: o goleiro titular é GOL
        keeper = await db.fetchval("SELECT p.pos FROM fantasy_players p JOIN fantasy_player_stats s ON s.player_id = p.id WHERE s.pos = 'GOL' AND s.started LIMIT 1")
        assert keeper == "GOL"


@pytest.mark.asyncio
async def test_budget_stops_at_the_daily_cap():
    from app import core
    from app.fantasy.orcamento import Budget
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        await db.execute("DELETE FROM fantasy_calls")
        b = Budget(limit=3)
        assert [await b.take(db) for _ in range(5)] == [True, True, True, False, False]
        assert await b.used(db) == 3
        # a reserva protege as súmulas: com 2 reservadas, só 1 chamada livre num dia novo
        day = datetime(2030, 1, 1).date()
        assert await b.take(db, reserve=2, day=day) is True
        assert await b.take(db, reserve=2, day=day) is False
        assert await b.take(db, reserve=0, day=day) is True
        # reserva maior que o teto no primeiro uso do dia: não gasta
        other = datetime(2030, 1, 2).date()
        assert await b.take(db, reserve=5, day=other) is False
        assert await b.used(db, other) == 0
