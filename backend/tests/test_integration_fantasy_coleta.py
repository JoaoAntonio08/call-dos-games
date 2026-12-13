"""Fantasy, fase 1: o laço de coleta com PostgreSQL de verdade e fontes falsas (respostas salvas, sem internet).

Confere o que importa para o orçamento: só busca o que precisa, uma súmula por jogo e nunca de novo,
e para no teto do dia.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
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
        for t in ("fantasy_price_history", "fantasy_prices", "fantasy_rounds", "fantasy_scores", "fantasy_player_stats", "fantasy_matches", "fantasy_players", "fantasy_team_map", "fantasy_comp_teams",
                  "fantasy_teams", "fantasy_calls", "fantasy_sync", "fantasy_server_comps"):
            await db.execute(f"DELETE FROM {t}")
        uid, sid = core.new_id(), core.new_id()
        await db.execute("INSERT INTO users (id, username, display_name) VALUES ($1, $2, 'Fã')", uid, f"fa{uid % 10**8}")
        await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Liga', $2)", sid, uid)

        clock = {"now": datetime(2026, 10, 18, 23, 0, tzinfo=timezone.utc)}
        fd, espn = FakeFd(), FakeEspn()
        col = Coleta(db, fd, espn, Budget(limit=100), now=lambda: clock["now"])

        # nenhum servidor joga: nenhuma chamada
        assert await col.tick() == {"calendar": 0, "teams": 0, "rosters": 0, "scoreboards": 0, "sheets": 0, "live_sheets": 0, "rounds": 0}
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


@pytest.mark.asyncio
async def test_round_closes_and_prices_move():
    from app import core
    from app.fantasy.coleta import Coleta
    from app.fantasy.orcamento import Budget
    from app.fantasy.rodadas import current_round
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        for t in ("fantasy_price_history", "fantasy_prices", "fantasy_rounds", "fantasy_scores", "fantasy_player_stats", "fantasy_matches",
                  "fantasy_players", "fantasy_team_map", "fantasy_comp_teams", "fantasy_teams", "fantasy_calls", "fantasy_sync", "fantasy_server_comps"):
            await db.execute(f"DELETE FROM {t}")
        uid, sid = core.new_id(), core.new_id()
        await db.execute("INSERT INTO users (id, username, display_name) VALUES ($1, $2, 'Fã')", uid, f"fb{uid % 10**8}")
        await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Liga', $2)", sid, uid)
        await db.execute("INSERT INTO fantasy_server_comps (server_id, comp) VALUES ($1, 'BSA')", sid)

        clock = {"now": datetime(2026, 10, 18, 23, 0, tzinfo=timezone.utc)}
        col = Coleta(db, FakeFd(), FakeEspn(), Budget(limit=100), now=lambda: clock["now"])
        await col.tick()

        # rodada 31 já começou e ainda tem jogo (Corinthians, dia 19): mercado fechado
        info = await current_round(db, "BSA", clock["now"])
        assert (info.round, info.status) == (31, "fechado")
        assert await db.fetchval("SELECT count(*) FROM fantasy_rounds") == 0
        # 4 jogos pontuados, com os dois técnicos de cada
        assert await db.fetchval("SELECT count(*) FROM fantasy_matches WHERE scored") == 4
        assert await db.fetchval("SELECT count(*) FROM fantasy_scores WHERE player_id < 0") == 8
        # técnicos do jogo com súmula de verdade: cada um faz 10% do que os jogadores do clube dele fizeram
        m = await db.fetchrow("SELECT id, home_goals, away_goals FROM fantasy_matches WHERE espn_id = 401841276")
        rows = await db.fetch(
            """SELECT s.player_id, s.points, st.team_id FROM fantasy_scores s
               LEFT JOIN fantasy_player_stats st ON st.match_id = s.match_id AND st.player_id = s.player_id
               WHERE s.match_id = $1 AND (s.player_id < 0 OR s.minutes > 0)""",
            m["id"],
        )
        for r in [x for x in rows if x["player_id"] < 0]:
            club = sum(x["points"] for x in rows if x["player_id"] > 0 and x["team_id"] == -r["player_id"])
            assert r["points"] == pytest.approx(club * 0.1, abs=0.01)
        # todo mundo dos times do campeonato tem preço (jogadores e técnicos)
        assert await db.fetchval("SELECT count(*) FROM fantasy_prices WHERE player_id < 0") == 8
        assert await db.fetchval("SELECT count(*) FROM fantasy_prices") > 8 + 2 * 18  # a fonte falsa só traz jogadores de 2 times

        # dias depois: o jogo sem súmula não segura mais a rodada, que fecha e muda os preços
        clock["now"] = datetime(2026, 10, 23, 12, 0, tzinfo=timezone.utc)
        await col.tick()
        assert await db.fetchval("SELECT round FROM fantasy_rounds") == 31
        info = await current_round(db, "BSA", clock["now"])
        assert info.status == "fim"  # a fixture só tem a rodada 31
        best = await db.fetchrow("SELECT * FROM fantasy_price_history ORDER BY points DESC LIMIT 1")
        worst = await db.fetchrow("SELECT * FROM fantasy_price_history ORDER BY points LIMIT 1")
        assert best["price_after"] > best["price_before"]
        assert worst["price_after"] < worst["price_before"]
        # quem não jogou não muda
        idle = await db.fetchval(
            "SELECT count(*) FROM fantasy_prices fp WHERE NOT EXISTS (SELECT 1 FROM fantasy_price_history h WHERE h.player_id = fp.player_id) AND variation <> 0"
        )
        assert idle == 0
        # fechar de novo não muda nada
        before = await db.fetchval("SELECT sum(price) FROM fantasy_prices")
        await col.tick()
        assert await db.fetchval("SELECT sum(price) FROM fantasy_prices") == before


@pytest.mark.asyncio
async def test_monday_recovers_the_weekend_oldest_first():
    """Fim de semana sem chamada sobrando (teto estourado): na segunda a coleta recupera do jogo mais antigo ao mais novo."""
    from app import core
    from app.fantasy.coleta import Coleta
    from app.fantasy.orcamento import Budget
    from app.fantasy.rodadas import current_round
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        for t in ("fantasy_price_history", "fantasy_prices", "fantasy_rounds", "fantasy_scores", "fantasy_player_stats", "fantasy_matches",
                  "fantasy_players", "fantasy_team_map", "fantasy_comp_teams", "fantasy_teams", "fantasy_calls", "fantasy_sync", "fantasy_server_comps"):
            await db.execute(f"DELETE FROM {t}")
        uid, sid = core.new_id(), core.new_id()
        await db.execute("INSERT INTO users (id, username, display_name) VALUES ($1, $2, 'Fã')", uid, f"fc{uid % 10**8}")
        await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Liga', $2)", sid, uid)
        await db.execute("INSERT INTO fantasy_server_comps (server_id, comp) VALUES ($1, 'BSA')", sid)

        clock = {"now": datetime(2026, 10, 18, 23, 0, tzinfo=timezone.utc)}
        espn = FakeEspn()
        col = Coleta(db, FakeFd(), espn, Budget(limit=100), now=lambda: clock["now"])
        # domingo à noite: o teto do dia já foi gasto (nada da ESPN)
        await db.execute("INSERT INTO fantasy_calls (day, source, calls) VALUES ('2026-10-18', 'espn', 100)")
        await col.tick()
        assert espn.calls == []
        # o jogo sem súmula ainda segura a rodada
        assert (await current_round(db, "BSA", clock["now"])).status == "fechado"

        # segunda de manhã (dia novo, teto zerado): recupera tudo
        clock["now"] = datetime(2026, 10, 19, 12, 0, tzinfo=timezone.utc)
        await col.tick()
        sums = [int(c.split(":")[1]) for c in espn.calls if c.startswith("sum:")]
        assert len(sums) == 4
        kickoff = {r["espn_id"]: r["kickoff"] for r in await db.fetch("SELECT espn_id, kickoff FROM fantasy_matches WHERE espn_id IS NOT NULL")}
        assert [kickoff[e] for e in sums] == sorted(kickoff[e] for e in sums)  # do mais antigo ao mais novo
        assert await db.fetchval("SELECT count(*) FROM fantasy_matches WHERE stats_done") == 4


class FlakyEspn(FakeEspn):
    """A súmula de um jogo quebra; o resto responde. busy=True: a ESPN manda esperar (429 com Retry-After)."""

    def __init__(self, broken: int | None = None, busy: bool = False) -> None:
        super().__init__()
        self.broken = broken
        self.busy = busy

    async def summary(self, league, event_id):
        from app.fantasy.fontes import SourceBusy

        if self.busy:
            self.calls.append(f"sum:{event_id}")
            raise SourceBusy(429, 600.0)
        if event_id == self.broken:
            self.calls.append(f"sum:{event_id}")
            raise httpx.ConnectError("ESPN caiu para este jogo")
        return await super().summary(league, event_id)


@pytest.mark.asyncio
async def test_one_broken_sheet_does_not_stop_the_others_and_waits_its_turn():
    """Auditoria P2: erro numa súmula só atinge aquele jogo (que espera em dobro); a fonte que pede para esperar é respeitada."""
    from app import core
    from app.fantasy.coleta import BACKOFF_BASE, Coleta
    from app.fantasy.orcamento import Budget
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        for t in ("fantasy_price_history", "fantasy_prices", "fantasy_rounds", "fantasy_scores", "fantasy_player_stats", "fantasy_matches",
                  "fantasy_players", "fantasy_team_map", "fantasy_comp_teams", "fantasy_teams", "fantasy_calls", "fantasy_sync", "fantasy_server_comps"):
            await db.execute(f"DELETE FROM {t}")
        uid, sid = core.new_id(), core.new_id()
        await db.execute("INSERT INTO users (id, username, display_name) VALUES ($1, $2, 'Fã')", uid, f"fk{uid % 10**8}")
        await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Liga', $2)", sid, uid)
        await db.execute("INSERT INTO fantasy_server_comps (server_id, comp) VALUES ($1, 'BSA')", sid)

        clock = {"now": datetime(2026, 10, 18, 23, 0, tzinfo=timezone.utc)}
        # 1ª volta só para aprender a tabela e casar os jogos (sem súmula ainda: teto do dia gasto)
        await db.execute("INSERT INTO fantasy_calls (day, source, calls) VALUES ('2026-10-18', 'espn', 100)")
        await Coleta(db, FakeFd(), FakeEspn(), Budget(limit=100), now=lambda: clock["now"]).tick()

        clock["now"] = datetime(2026, 10, 19, 12, 0, tzinfo=timezone.utc)
        probe = FakeEspn()
        await Coleta(db, FakeFd(), probe, Budget(limit=100), now=lambda: clock["now"]).tick()
        events = [int(c.split(":")[1]) for c in probe.calls if c.startswith("sum:")]
        assert len(events) == 4
        # volta tudo para "sem súmula" e quebra a do jogo mais antigo
        await db.execute("UPDATE fantasy_matches SET stats_done = false, scored = false, sheet_at = NULL WHERE espn_id IS NOT NULL")
        await db.execute("DELETE FROM fantasy_player_stats")
        await db.execute("DELETE FROM fantasy_rounds")
        broken = events[0]
        espn = FlakyEspn(broken=broken)
        col = Coleta(db, FakeFd(), espn, Budget(limit=100), now=lambda: clock["now"])
        out = await col.tick()
        assert out["sheets"] == 3, "as outras três súmulas entram mesmo com uma quebrada"
        assert await db.fetchval("SELECT stats_done FROM fantasy_matches WHERE espn_id = $1", broken) is False
        wait = await db.fetchval("SELECT retry_at FROM fantasy_sync WHERE key LIKE 'erro:sheet:%'")
        assert wait == clock["now"] + BACKOFF_BASE

        # um minuto depois: o jogo quebrado ainda espera (nem gasta chamada)
        espn.calls.clear()
        clock["now"] += timedelta(minutes=1)
        await col.tick()
        assert f"sum:{broken}" not in espn.calls
        # passou a espera e a ESPN voltou: entra
        espn.broken = None
        clock["now"] += BACKOFF_BASE
        await col.tick()
        assert await db.fetchval("SELECT stats_done FROM fantasy_matches WHERE espn_id = $1", broken) is True
        assert await db.fetchval("SELECT count(*) FROM fantasy_sync WHERE key LIKE 'erro:%'") == 0

        # a ESPN manda esperar 10 min: ninguém chama a ESPN até lá, mas o resto da volta segue
        await db.execute("UPDATE fantasy_matches SET stats_done = false, scored = false WHERE espn_id = $1", broken)
        busy = FlakyEspn(busy=True)
        col = Coleta(db, FakeFd(), busy, Budget(limit=100), now=lambda: clock["now"])
        await col.tick()
        assert busy.calls == [f"sum:{broken}"]
        assert await db.fetchval("SELECT retry_at FROM fantasy_sync WHERE key = 'erro:espn'") == clock["now"] + timedelta(seconds=600)
        busy.calls.clear()
        clock["now"] += timedelta(minutes=5)
        out = await col.tick()
        assert busy.calls == []


class StatsEspn(FakeEspn):
    """Elenco com os números da temporada: um craque, um titular comum e um que nunca entrou."""

    async def roster(self, league, team_id):
        from app.fantasy.fontes import EspnPlayer

        self.calls.append(f"roster:{team_id}")
        star = {"appearances": 14.0, "totalGoals": 12.0, "shotsOnTarget": 23.0, "totalShots": 48.0, "foulsCommitted": 11.0,
                "foulsSuffered": 8.0, "offsides": 1.0, "goalsConceded": 17.0}
        return [
            EspnPlayer(team_id * 1000 + 1, "Craque", "ATA", team_id, star),
            EspnPlayer(team_id * 1000 + 2, "Comum", "ATA", team_id, {"appearances": 5.0, "totalGoals": 1.0, "totalShots": 4.0}),
            EspnPlayer(team_id * 1000 + 3, "Banco", "ATA", team_id, {"appearances": 0.0}),
        ]


@pytest.mark.asyncio
async def test_season_numbers_set_prices_and_market_until_our_rounds_count():
    from app import core
    from app.fantasy import rotas
    from app.fantasy.coleta import Coleta
    from app.fantasy.orcamento import Budget
    from app.fantasy.rodadas import season_prices
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        for t in ("fantasy_season_stats", "fantasy_price_history", "fantasy_prices", "fantasy_rounds", "fantasy_scores", "fantasy_player_stats",
                  "fantasy_matches", "fantasy_players", "fantasy_team_map", "fantasy_comp_teams", "fantasy_teams", "fantasy_calls", "fantasy_sync",
                  "fantasy_server_comps"):
            await db.execute(f"DELETE FROM {t}")
        uid, sid = core.new_id(), core.new_id()
        await db.execute("INSERT INTO users (id, username, display_name) VALUES ($1, $2, 'Fã')", uid, f"fs{uid % 10**8}")
        await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Liga', $2)", sid, uid)
        await db.execute("INSERT INTO fantasy_server_comps (server_id, comp) VALUES ($1, 'BSA')", sid)

        espn = StatsEspn()
        col = Coleta(db, FakeFd(), espn, Budget(limit=100), now=lambda: datetime(2026, 10, 18, 23, 0, tzinfo=timezone.utc))
        await col.tick()
        await col.tick()
        team = int(next(c for c in espn.calls if c.startswith("roster:")).split(":")[1])
        star, plain, bench = team * 1000 + 1, team * 1000 + 2, team * 1000 + 3

        stats = {r["player_id"]: r for r in await db.fetch("SELECT * FROM fantasy_season_stats WHERE player_id = ANY($1::bigint[])", [star, plain, bench])}
        assert stats[star]["games"] == 14 and stats[star]["avg"] == pytest.approx(9.57, abs=0.01)
        assert stats[bench]["games"] == 0, "temporada andando: quem nunca entrou também ganha preço (de reserva)"
        price = {r["player_id"]: r["price"] for r in await db.fetch("SELECT player_id, price FROM fantasy_prices WHERE comp = 'BSA'")}
        assert price[star] == pytest.approx(19.03, abs=0.01)
        assert price[star] > 2 * price[plain] and price[bench] == pytest.approx(3.33, abs=0.01)
        # técnicos: pelo resultado dos jogos encerrados do time na temporada
        coaches = await db.fetchval("SELECT count(*) FROM fantasy_season_stats WHERE player_id < 0")
        assert coaches > 0
        assert await db.fetchval(
            "SELECT count(*) FROM fantasy_season_stats ss JOIN fantasy_prices fp USING (comp, season, player_id) WHERE ss.player_id < 0 AND fp.price <> ss.price"
        ) == 0

        # mercado: sem rodada nossa, jogos e média vêm da temporada (marcados como estimativa)
        rotas._market_cache.clear()
        season = await db.fetchval("SELECT max(season) FROM fantasy_matches WHERE comp = 'BSA'")
        mk = {p["id"]: p for p in await rotas.market_players("BSA", season)}
        assert mk[star]["games"] == 14 and mk[star]["estimated"] and mk[star]["scouts"]["G"] == 12
        assert mk[star]["mv"] == pytest.approx(0.45 * 19.03, abs=0.01)
        # desarme do setor fracionado numa súmula nossa não derruba o mercado (somava como inteiro)
        match = await db.fetchval("SELECT id FROM fantasy_matches WHERE comp = 'BSA' LIMIT 1")
        await db.execute(
            "INSERT INTO fantasy_scores (match_id, player_id, comp, season, round, home, points, minutes, scouts) VALUES ($1, $2, 'BSA', $3, 31, true, 1.1, 90, $4::jsonb)",
            match, bench, season, '{"DS": 0.35, "FS": 1}',
        )
        rotas._market_cache.clear()
        mk = {p["id"]: p for p in await rotas.market_players("BSA", season)}
        assert mk[bench]["games"] == 1 and mk[bench]["scouts"] == {"DS": 0.35, "FS": 1} and not mk[bench]["estimated"]

        # quem já tem rodada nossa segue o preço dinâmico: os números da temporada não mexem mais nele
        await db.execute(
            "INSERT INTO fantasy_price_history (comp, season, round, player_id, points, price_before, price_after) VALUES ('BSA', $1, 30, $2, 2, 19.03, 15)",
            season, star,
        )
        await db.execute("UPDATE fantasy_prices SET price = 15 WHERE player_id = $1", star)
        await season_prices(db, "BSA", season)
        assert await db.fetchval("SELECT price FROM fantasy_prices WHERE player_id = $1", star) == 15


@pytest.mark.asyncio
async def test_league_joined_mid_season_learns_laterals_from_the_last_full_round_once():
    from app import core
    from app.fantasy.coleta import Coleta
    from app.fantasy.orcamento import Budget
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        for t in ("fantasy_season_stats", "fantasy_price_history", "fantasy_prices", "fantasy_rounds", "fantasy_scores", "fantasy_player_stats",
                  "fantasy_matches", "fantasy_players", "fantasy_team_map", "fantasy_comp_teams", "fantasy_teams", "fantasy_calls", "fantasy_sync",
                  "fantasy_server_comps"):
            await db.execute(f"DELETE FROM {t}")
        uid, sid = core.new_id(), core.new_id()
        await db.execute("INSERT INTO users (id, username, display_name) VALUES ($1, $2, 'Fã')", uid, f"fp{uid % 10**8}")
        await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Liga', $2)", sid, uid)
        await db.execute("INSERT INTO fantasy_server_comps (server_id, comp) VALUES ($1, 'BSA')", sid)
        clock = {"now": datetime(2026, 10, 5, 12, 0, tzinfo=timezone.utc)}
        espn = FakeEspn()
        col = Coleta(db, FakeFd(), espn, Budget(limit=100), now=lambda: clock["now"])
        await col.tick()  # tabela e times; a rodada 31 ainda não aconteceu
        # semanas depois (liga ligada agora): a rodada 31 acabou toda, mas ninguém leu os placares dela
        clock["now"] = datetime(2026, 10, 25, 12, 0, tzinfo=timezone.utc)
        await db.execute("UPDATE fantasy_matches SET status = 'FINISHED', espn_id = NULL, live_state = 'pre' WHERE round = 31")
        before = len(espn.calls)
        assert await col.learn_positions("BSA", 0) >= 1
        assert "sb:20261018" in espn.calls[before:]
        assert await db.fetchval("SELECT count(*) FROM fantasy_matches WHERE round = 31 AND espn_id IS NOT NULL AND live_state = 'post'") >= 1
        # a busca normal lê as súmulas desses jogos: posições aprendidas (laterais incluídos)
        await col.fetch_sheets(0)
        assert await db.fetchval("SELECT count(*) FROM fantasy_players WHERE pos_seen ? 'LAT'") > 0
        # uma vez só por temporada
        n = len(espn.calls)
        assert await col.learn_positions("BSA", 0) == 0 and len(espn.calls) == n
