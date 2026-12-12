"""O laço que busca os dados do Fantasy gastando o mínimo de chamadas.

Regras (do plano aprovado):
1. Uma busca serve todos os servidores: nada é buscado por pessoa ou por servidor.
2. Só os campeonatos que algum servidor ligou (fantasy_server_comps).
3. Tabela (football-data): a temporada inteira numa chamada, de 6 em 6 horas.
4. Sem jogo no dia, nenhuma chamada à ESPN.
5. Ao vivo: 1 "placar do dia" por campeonato traz todos os jogos (gols e cartões).
6. No fim de cada jogo: 1 súmula (os dois times) e nunca mais.
7. As súmulas e a última olhada no placar ficam reservadas; a parcial ao vivo só usa o que sobra.
8. Elencos: 1 vez por time, e de novo só depois de 14 dias, com folga no orçamento.
9. Uma falha atinge só o recurso dela (um jogo, um placar, um elenco): ele espera em dobro a cada erro
   (ou o que a fonte pedir no Retry-After) e o resto da volta, inclusive o fechamento das rodadas, segue.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, TypeVar

from .competicoes import COMPS
from .fontes import Espn, EspnEvent, EspnTeam, FdMatch, FootballData, MatchSheet, SourceBusy, espn_day, parse_time
from .ligacao import link, name_score
from .orcamento import Budget, live_interval
from .rodadas import advance, assign_cup_rounds, save_season

log = logging.getLogger("fantasy")

CALENDAR_EVERY = timedelta(hours=6)
ROSTER_EVERY = timedelta(days=7)
ROSTER_RETRY_STATS = timedelta(days=1)  # elenco salvo antes de guardarmos os números da temporada: busca de novo
ROSTER_SPARE = 20  # só busca elenco se sobrar isso além da reserva
ROSTERS_PER_TICK = 5
MATCH_LENGTH = timedelta(minutes=115)  # 90 + intervalo + acréscimos
# jogo atrasado ou súmula que ficou para depois (teto do dia estourado, ESPN fora do ar): recupera em até 4 dias,
# sempre do jogo mais antigo para o mais novo
LOOK_BACK = timedelta(days=4)
# súmula de jogo rolando (parcial completa): de quanto em quanto tempo, se o teto do dia deixar
LIVE_SHEET_EVERY = timedelta(minutes=20)
SKIP = ("POSTPONED", "CANCELLED", "SUSPENDED", "AWARDED")
# depois de um erro o recurso espera 2, 4, 8... minutos (até 2 h) antes de tentar de novo
BACKOFF_BASE = timedelta(minutes=2)
BACKOFF_MAX = timedelta(hours=2)
T = TypeVar("T")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Coleta:
    def __init__(self, db, fd: FootballData | None, espn: Espn, budget: Budget, now: Callable[[], datetime] = utcnow) -> None:
        self.db = db
        self.fd = fd
        self.espn = espn
        self.budget = budget
        self.now = now
        if budget.now is None:
            budget.now = now  # o teto do dia segue o mesmo relógio

    # ---------------------------------------------------------------- quando foi a última vez
    async def synced(self, key: str) -> datetime | None:
        return await self.db.fetchval("SELECT at FROM fantasy_sync WHERE key = $1", key)

    async def mark(self, key: str) -> None:
        await self.db.execute(
            "INSERT INTO fantasy_sync (key, at) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET at = EXCLUDED.at", key, self.now()
        )

    async def due(self, key: str, every: timedelta) -> bool:
        at = await self.synced(key)
        return at is None or self.now() - at >= every

    # ---------------------------------------------------------------- erros: cada recurso espera o seu
    async def blocked(self, *resources: str) -> bool:
        """Algum destes recursos (ou a fonte inteira) está esperando depois de um erro?"""
        until = await self.db.fetchval(
            "SELECT max(retry_at) FROM fantasy_sync WHERE key = ANY($1::text[])", [f"erro:{r}" for r in resources]
        )
        return until is not None and until > self.now()

    async def failed(self, resource: str, wait: float | None = None) -> None:
        fails = await self.db.fetchval(
            """
            INSERT INTO fantasy_sync (key, at, fails) VALUES ($1, $2, 1)
            ON CONFLICT (key) DO UPDATE SET at = EXCLUDED.at, fails = fantasy_sync.fails + 1 RETURNING fails
            """,
            f"erro:{resource}", self.now(),
        )
        delay = timedelta(seconds=wait) if wait is not None else min(BACKOFF_MAX, BACKOFF_BASE * 2 ** min(fails - 1, 10))
        await self.db.execute("UPDATE fantasy_sync SET retry_at = $2 WHERE key = $1", f"erro:{resource}", self.now() + delay)

    async def recovered(self, resource: str) -> None:
        await self.db.execute("DELETE FROM fantasy_sync WHERE key = $1", f"erro:{resource}")

    async def attempt(self, resource: str, source: str, call: Callable[[], Awaitable[T]]) -> tuple[bool, T | None]:
        """Faz a chamada; se der erro, só este recurso espera (e a fonte toda, se ela pediu para voltar depois)."""
        try:
            out = await call()
        except asyncio.CancelledError:
            raise
        except SourceBusy as e:
            log.warning("fantasy: %s pediu para esperar (%s, Retry-After %s)", source, e, e.retry_after)
            await self.failed(source, e.retry_after)
            await self.failed(resource, e.retry_after)
            return False, None
        except Exception as e:  # noqa: BLE001
            log.warning("fantasy: %s falhou (%s)", resource, type(e).__name__)
            await self.failed(resource)
            return False, None
        await self.recovered(resource)
        return True, out

    async def stage(self, name: str, call: Callable[[], Awaitable[int]]) -> int:
        """Uma etapa da volta: se quebrar por algo inesperado, as outras seguem."""
        try:
            return int(await call() or 0)
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001
            log.exception("fantasy: etapa %s falhou", name)
            return 0

    async def active_comps(self) -> list[str]:
        rows = await self.db.fetch("SELECT DISTINCT comp FROM fantasy_server_comps")
        return [r["comp"] for r in rows if r["comp"] in COMPS]

    # ---------------------------------------------------------------- tabela (football-data)
    async def refresh_calendar(self, code: str) -> int:
        if not self.fd or await self.blocked(f"fd:{code}", "football-data"):
            return 0
        fd = self.fd
        ok, matches = await self.attempt(f"fd:{code}", "football-data", lambda: fd.season_matches(code))
        if not ok or matches is None:
            return 0
        assign_cup_rounds(matches)
        await self.save_calendar(code, matches)
        await self.mark(f"fd:{code}")
        return len(matches)

    async def save_calendar(self, code: str, matches: list[FdMatch]) -> None:
        async with self.db.acquire() as con, con.transaction():
            for m in matches:
                await con.execute(
                    """
                    INSERT INTO fantasy_matches (id, comp, season, round, stage, kickoff, status, home_fd, away_fd,
                                                 home_name, away_name, home_goals, away_goals, updated_at)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, now())
                    ON CONFLICT (id) DO UPDATE SET
                        round = EXCLUDED.round, stage = EXCLUDED.stage, kickoff = EXCLUDED.kickoff, status = EXCLUDED.status,
                        home_fd = EXCLUDED.home_fd, away_fd = EXCLUDED.away_fd, home_name = EXCLUDED.home_name, away_name = EXCLUDED.away_name,
                        -- o placar da súmula da ESPN vale mais que o do football-data (que pode atrasar)
                        home_goals = CASE WHEN fantasy_matches.stats_done THEN fantasy_matches.home_goals ELSE EXCLUDED.home_goals END,
                        away_goals = CASE WHEN fantasy_matches.stats_done THEN fantasy_matches.away_goals ELSE EXCLUDED.away_goals END,
                        -- remarcado para outra data: a ligação com a ESPN e o ao vivo começam de novo
                        espn_id = CASE WHEN fantasy_matches.kickoff = EXCLUDED.kickoff THEN fantasy_matches.espn_id END,
                        updated_at = now()
                    """,
                    m.id, code, m.season, m.round, m.stage, m.kickoff, m.status, m.home.id, m.away.id,
                    m.home.short or m.home.name, m.away.short or m.away.name, m.home_goals, m.away_goals,
                )

    async def season_of(self, code: str) -> int | None:
        return await self.db.fetchval("SELECT max(season) FROM fantasy_matches WHERE comp = $1", code)

    # ---------------------------------------------------------------- times e elencos (ESPN)
    async def save_teams(self, code: str, season: int | None, teams: list[EspnTeam]) -> None:
        for t in teams:
            await self.db.execute(
                """
                INSERT INTO fantasy_teams (id, name, short, abbr, color, alt_color, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now())
                ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, short = EXCLUDED.short, abbr = EXCLUDED.abbr,
                    color = COALESCE(NULLIF(EXCLUDED.color, ''), fantasy_teams.color),
                    alt_color = COALESCE(NULLIF(EXCLUDED.alt_color, ''), fantasy_teams.alt_color), updated_at = now()
                """,
                t.id, t.name, t.short, t.abbr, t.color, t.alt_color,
            )
            if season:
                await self.db.execute("INSERT INTO fantasy_comp_teams (comp, season, team_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", code, season, t.id)

    async def ensure_teams(self, code: str, reserve: int) -> bool:
        season = await self.season_of(code)
        if season is None:
            return False
        have = await self.db.fetchval("SELECT count(*) FROM fantasy_comp_teams WHERE comp = $1 AND season = $2", code, season)
        if have and not await self.due(f"teams:{code}:{season}", timedelta(days=30)):
            return False
        if await self.blocked(f"teams:{code}", "espn") or not await self.budget.take(self.db, reserve):
            return False
        ok, teams = await self.attempt(f"teams:{code}", "espn", lambda: self.espn.teams(COMPS[code].espn))
        if not ok or teams is None:
            return False
        await self.save_teams(code, season, teams)
        await self.mark(f"teams:{code}:{season}")
        return True

    async def map_by_name(self, code: str) -> int:
        """Casa pelo nome os times do football-data que ainda não jogaram (para o mercado mostrar o adversário já
        na 1ª rodada). Só quando um time da ESPN é claramente o mais parecido. Não gasta chamada."""
        from .fontes import EspnTeam, FdTeam  # noqa: PLC0415

        season = await self.season_of(code)
        if season is None:
            return 0
        fd = await self.db.fetch(
            """
            SELECT DISTINCT ON (fd_id) fd_id, name FROM (
                SELECT home_fd AS fd_id, home_name AS name FROM fantasy_matches WHERE comp = $1 AND season = $2
                UNION ALL SELECT away_fd, away_name FROM fantasy_matches WHERE comp = $1 AND season = $2) x
            WHERE fd_id NOT IN (SELECT fd_id FROM fantasy_team_map)
            """,
            code, season,
        )
        if not fd:
            return 0
        espn = await self.db.fetch(
            """
            SELECT t.* FROM fantasy_teams t JOIN fantasy_comp_teams ct ON ct.team_id = t.id AND ct.comp = $1 AND ct.season = $2
            WHERE t.id NOT IN (SELECT team_id FROM fantasy_team_map)
            """,
            code, season,
        )
        teams = [EspnTeam(r["id"], r["name"], r["short"], r["abbr"]) for r in espn]
        n = 0
        for r in fd:
            ranked = sorted(((name_score(FdTeam(r["fd_id"], r["name"]), t), t.id) for t in teams), reverse=True)
            if ranked and ranked[0][0] >= 0.75 and (len(ranked) == 1 or ranked[0][0] - ranked[1][0] >= 0.15):
                await self.db.execute("INSERT INTO fantasy_team_map (fd_id, team_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", r["fd_id"], ranked[0][1])
                teams = [t for t in teams if t.id != ranked[0][1]]
                n += 1
        return n

    async def fill_rosters(self, code: str, reserve: int) -> int:
        season = await self.season_of(code)
        if season is None or await self.budget.left(self.db) - reserve < ROSTER_SPARE:
            return 0
        rows = await self.db.fetch(
            """
            SELECT ct.team_id FROM fantasy_comp_teams ct
            LEFT JOIN fantasy_sync s ON s.key = 'roster:' || ct.team_id
            WHERE ct.comp = $1 AND ct.season = $2 AND (s.at IS NULL OR s.at < $3 OR (s.at < $5 AND NOT EXISTS (
                SELECT 1 FROM fantasy_season_stats ss JOIN fantasy_players p ON p.id = ss.player_id
                WHERE ss.comp = $1 AND ss.season = $2 AND p.team_id = ct.team_id AND p.pos <> 'TEC')))
            ORDER BY s.at NULLS FIRST LIMIT $4
            """,
            code, season, self.now() - ROSTER_EVERY, ROSTERS_PER_TICK, self.now() - ROSTER_RETRY_STATS,
        )
        done = 0
        for r in rows:
            team = r["team_id"]
            if await self.blocked("espn"):
                break
            if await self.blocked(f"roster:{team}"):
                continue
            if await self.budget.left(self.db) - reserve < ROSTER_SPARE or not await self.budget.take(self.db, reserve):
                break
            ok, players = await self.attempt(f"roster:{team}", "espn", lambda t=team: self.espn.roster(COMPS[code].espn, t))
            if not ok or players is None:
                continue
            # temporada já andando (alguém do elenco com 3+ jogos): quem tem 0 jogos também ganha linha (preço de reserva)
            underway = max((p.season.get("appearances", 0) for p in players), default=0) >= 3
            for p in players:
                await self.db.execute(
                    """
                    INSERT INTO fantasy_players (id, name, pos, team_id, updated_at) VALUES ($1, $2, $3, $4, now())
                    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, team_id = EXCLUDED.team_id, updated_at = now(),
                        -- a posição aprendida nos jogos vale mais que a do elenco (que só diz G/D/M/F)
                        pos = CASE WHEN fantasy_players.pos_seen = '{}'::jsonb THEN EXCLUDED.pos ELSE fantasy_players.pos END
                    """,
                    p.id, p.name, p.pos or "MEI", p.team_id,
                )
                await save_season(self.db, code, season, p, underway)
            await self.mark(f"roster:{r['team_id']}")
            done += 1
        return done

    # ---------------------------------------------------------------- posições de quem entrou no meio
    async def learn_positions(self, code: str, reserve: int) -> int:
        """Campeonato ligado no meio da temporada: o elenco só diz "defensor", e lateral só aparece na súmula.
        Uma vez por temporada, pega o placar dos dias da última rodada completa; com isso os jogos ficam
        encerrados e a busca normal de súmulas lê as escalações (e as posições de todo titular).
        Custa 1 chamada por dia de jogo da rodada (e depois 1 por jogo, nas súmulas)."""
        season = await self.season_of(code)
        if season is None:
            return 0
        key = f"posicoes:{code}:{season}"
        if await self.synced(key) is not None:
            return 0
        laterals = await self.db.fetchval(
            """
            SELECT count(*) FROM fantasy_players p JOIN fantasy_comp_teams ct ON ct.team_id = p.team_id AND ct.comp = $1 AND ct.season = $2
            WHERE p.pos = 'LAT'
            """,
            code, season,
        )
        teams = await self.db.fetchval("SELECT count(*) FROM fantasy_comp_teams WHERE comp = $1 AND season = $2", code, season)
        if laterals >= teams:  # já tem lateral de sobra (temporada acompanhada desde o começo)
            await self.mark(key)
            return 0
        rnd = await self.db.fetchval(
            """
            SELECT max(round) FROM fantasy_matches m WHERE comp = $1 AND season = $2 AND round IS NOT NULL AND kickoff < $3
              AND NOT EXISTS (SELECT 1 FROM fantasy_matches x WHERE x.comp = m.comp AND x.season = m.season AND x.round = m.round
                              AND (x.status <> 'FINISHED' OR x.kickoff >= $3))
            """,
            code, season, self.now() - timedelta(hours=6),
        )
        if rnd is None:
            return 0  # nenhuma rodada completa ainda: as posições vêm das súmulas normais (ou daqui, mais tarde)
        rows = await self.db.fetch(
            "SELECT kickoff FROM fantasy_matches WHERE comp = $1 AND season = $2 AND round = $3 AND espn_id IS NULL",
            code, season, rnd,
        )
        days = sorted({espn_day(r["kickoff"]) for r in rows})
        calls = 0
        for day in days:
            res = f"sb:{code}:{day}"
            if await self.blocked("espn", res):
                return calls
            if await self.budget.left(self.db) - reserve < ROSTER_SPARE or not await self.budget.take(self.db, reserve):
                return calls  # sem folga hoje: tenta na próxima volta
            ok, events = await self.attempt(res, "espn", lambda d=day: self.espn.scoreboard(COMPS[code].espn, d))
            calls += 1
            if not ok or events is None:
                return calls
            await self.apply_scoreboard(code, events)
        await self.mark(key)
        return calls

    # ---------------------------------------------------------------- dia de jogo
    async def pending(self) -> list[dict[str, Any]]:
        """Jogos dos campeonatos ligados que já deviam estar rolando ou acabados e ainda não têm súmula."""
        now = self.now()
        rows = await self.db.fetch(
            """
            SELECT id, comp, kickoff, status, espn_id, live_state FROM fantasy_matches
            WHERE NOT stats_done AND kickoff <= $1 AND kickoff >= $2 AND status <> ALL($3::text[])
              AND live_state NOT IN ('postponed', 'canceled')
              AND comp IN (SELECT DISTINCT comp FROM fantasy_server_comps)
            ORDER BY kickoff
            """,
            now + timedelta(minutes=5), now - LOOK_BACK, list(SKIP),
        )
        return [dict(r) for r in rows]

    @staticmethod
    def reserve_for(pending: list[dict[str, Any]]) -> int:
        """1 súmula por jogo + 1 última olhada no placar por campeonato e dia."""
        slots = {(p["comp"], espn_day(p["kickoff"])) for p in pending}
        return len(pending) + len(slots)

    async def poll_scoreboards(self, pending: list[dict[str, Any]], reserve: int) -> int:
        now = self.now()
        groups: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
        for p in pending:
            if p["live_state"] != "post":
                groups[(p["comp"], espn_day(p["kickoff"]))].append(p)
        if not groups:
            return 0
        left = await self.budget.left(self.db)
        last_end = max(p["kickoff"] for g in groups.values() for p in g) + MATCH_LENGTH
        every = live_interval(left, reserve, len(groups), (last_end - now).total_seconds() / 60)
        calls = 0
        for (code, day), items in groups.items():
            should_be_over = any(now - p["kickoff"] >= MATCH_LENGTH for p in items)
            key = f"sb:{code}:{day}"
            if await self.blocked("espn"):
                break
            if await self.blocked(key):
                continue
            if every is not None:
                if not await self.due(key, timedelta(seconds=every)):
                    continue
                ok = await self.budget.take(self.db, reserve)
            elif should_be_over and await self.due(key, timedelta(minutes=15)):
                # sem folga: só a última olhada, para saber que acabou (usa a reserva desta liga)
                ok = await self.budget.take(self.db, max(0, reserve - 1))
                reserve = max(0, reserve - 1)
            else:
                continue
            if not ok:
                continue
            got, events = await self.attempt(key, "espn", lambda c=code, d=day: self.espn.scoreboard(COMPS[c].espn, d))
            await self.mark(key)
            calls += 1
            if got and events is not None:
                await self.stage(f"placar {code} {day}", lambda c=code, ev=events: self._apply(c, ev))
        return calls

    async def apply_scoreboard(self, code: str, events: list[EspnEvent]) -> None:
        if not events:
            return
        lo = min(e.kickoff for e in events) - timedelta(hours=3)
        hi = max(e.kickoff for e in events) + timedelta(hours=3)
        rows = await self.db.fetch(
            "SELECT * FROM fantasy_matches WHERE comp = $1 AND kickoff BETWEEN $2 AND $3", code, lo, hi
        )
        from .fontes import FdTeam  # noqa: PLC0415

        fd = [
            FdMatch(r["id"], r["season"], r["round"], r["stage"], r["kickoff"], r["status"],
                    FdTeam(r["home_fd"], r["home_name"]), FdTeam(r["away_fd"], r["away_name"]))
            for r in rows
        ]
        known = {r["fd_id"]: r["team_id"] for r in await self.db.fetch("SELECT fd_id, team_id FROM fantasy_team_map")}
        # quem já está casado com um evento fica com ele
        by_id = {e.id: e for e in events}
        pairs = {r["id"]: r["espn_id"] for r in rows if r["espn_id"] in by_id}
        rest = [m for m in fd if m.id not in pairs]
        new_pairs, learned = link(rest, [e for e in events if e.id not in pairs.values()], known)
        pairs.update(new_pairs)
        season = await self.season_of(code)
        await self.save_teams(code, season, [t for e in events for t in (e.home.team, e.away.team)])
        for fd_id, team_id in learned.items():
            await self.db.execute("INSERT INTO fantasy_team_map (fd_id, team_id) VALUES ($1, $2) ON CONFLICT (fd_id) DO NOTHING", fd_id, team_id)
        old_live = {r["id"]: (r["live"] if isinstance(r["live"], list) else json.loads(r["live"] or "[]")) for r in rows}
        for match_id, event_id in pairs.items():
            e = by_id[event_id]
            live = [{"kind": x.kind, "player": x.player_id, "team": x.team_id, "minute": x.minute, "penalty": x.penalty} for x in e.events]
            if e.state == "in":
                await self.goal_alerts(match_id, old_live.get(match_id, []), live)
            await self.db.execute(
                """
                UPDATE fantasy_matches SET espn_id = $2, live_state = $3, live = $4::jsonb, live_clock = $7,
                    home_goals = CASE WHEN stats_done THEN home_goals ELSE COALESCE($5, home_goals) END,
                    away_goals = CASE WHEN stats_done THEN away_goals ELSE COALESCE($6, away_goals) END,
                    updated_at = now()
                WHERE id = $1
                """,
                match_id, event_id, e.state, json.dumps(live), e.home.score, e.away.score, e.clock,
            )

    async def goal_alerts(self, match_id: int, old: list[dict], new: list[dict]) -> None:
        from .social import goals_in_call, new_goals  # noqa: PLC0415

        try:
            await goals_in_call(self.db, match_id, new_goals(old, new))
        except Exception:  # noqa: BLE001
            log.exception("fantasy: aviso de gol falhou")

    async def fetch_sheets(self, reserve: int) -> int:
        rows = await self.db.fetch(
            """
            SELECT id, comp, espn_id FROM fantasy_matches
            WHERE NOT stats_done AND live_state = 'post' AND espn_id IS NOT NULL
              AND comp IN (SELECT DISTINCT comp FROM fantasy_server_comps)
            ORDER BY kickoff
            """
        )
        done = 0
        for r in rows:
            # a reserva já conta com esta súmula: pode gastar até ela
            reserve = max(0, reserve - 1)
            if await self.blocked("espn"):
                break
            if await self.blocked(f"sheet:{r['id']}"):
                continue
            if not await self.budget.take(self.db, reserve):
                break
            if await self._sheet(f"sheet:{r['id']}", r):
                done += 1
        return done

    async def _sheet(self, resource: str, r) -> bool:
        """Busca e grava uma súmula; erro em qualquer das duas coisas só atinge este jogo."""
        ok, sheet = await self.attempt(resource, "espn", lambda: self.espn.summary(COMPS[r["comp"]].espn, r["espn_id"]))
        if not ok or not sheet:
            return False
        try:
            await self.save_sheet(r["id"], sheet)
        except Exception:  # noqa: BLE001
            log.exception("fantasy: gravar a súmula do jogo %s falhou", r["id"])
            await self.failed(resource)
            return False
        return True

    async def _apply(self, code: str, events: list[EspnEvent]) -> int:
        await self.apply_scoreboard(code, events)
        return 1

    async def fetch_live_sheets(self, reserve: int) -> int:
        """Súmula dos jogos rolando, para a parcial completa. Só gasta o que sobra além da reserva das súmulas finais."""
        rows = await self.db.fetch(
            """
            SELECT id, comp, espn_id FROM fantasy_matches
            WHERE NOT stats_done AND live_state = 'in' AND espn_id IS NOT NULL
              AND comp IN (SELECT DISTINCT comp FROM fantasy_server_comps)
            ORDER BY kickoff
            """
        )
        done = 0
        for r in rows:
            key = f"live:{r['id']}"
            if await self.blocked("espn"):
                break
            if await self.blocked(key) or not await self.due(key, LIVE_SHEET_EVERY):
                continue
            if not await self.budget.take(self.db, reserve):
                break
            await self.mark(key)
            if await self._sheet(key, r):
                done += 1
        return done

    async def save_sheet(self, match_id: int, sheet: MatchSheet) -> None:
        async with self.db.acquire() as con, con.transaction():
            for p in sheet.players.values():
                await con.execute(
                    """
                    INSERT INTO fantasy_players (id, name, pos, team_id, updated_at) VALUES ($1, $2, $3, $4, now())
                    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, team_id = EXCLUDED.team_id, updated_at = now()
                    """,
                    p.id, p.name, p.pos or "MEI", p.team_id,
                )
                if p.played and p.pos and sheet.state == "post":  # súmula ao vivo sai várias vezes: só a final ensina
                    # aprende a posição: a que ele mais jogou vira a dele no mercado
                    await con.execute(
                        """
                        UPDATE fantasy_players SET pos_seen = jsonb_set(pos_seen, ARRAY[$2::text],
                            to_jsonb(COALESCE((pos_seen ->> $2)::int, 0) + 1))
                        WHERE id = $1
                        """,
                        p.id, p.pos,
                    )
                    await con.execute(
                        """
                        UPDATE fantasy_players SET pos = (SELECT key FROM jsonb_each_text(pos_seen) ORDER BY value::int DESC, key LIMIT 1)
                        WHERE id = $1
                        """,
                        p.id,
                    )
                if not p.played:
                    continue
                await con.execute(
                    """
                    INSERT INTO fantasy_player_stats (match_id, player_id, team_id, started, played, minutes, pos, stats)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
                    ON CONFLICT (match_id, player_id) DO UPDATE SET team_id = EXCLUDED.team_id, started = EXCLUDED.started,
                        played = EXCLUDED.played, minutes = EXCLUDED.minutes, pos = EXCLUDED.pos, stats = EXCLUDED.stats
                    """,
                    match_id, p.id, p.team_id, p.started, p.played, p.minutes, p.pos, json.dumps(p.stats),
                )
            await con.execute(
                """
                UPDATE fantasy_matches SET stats_done = $2, live_state = $3,
                    home_goals = COALESCE($4, home_goals), away_goals = COALESCE($5, away_goals),
                    tackles = $6::jsonb, sheet_at = now(), updated_at = now()
                WHERE id = $1
                """,
                match_id, sheet.state == "post", sheet.state, sheet.home_goals, sheet.away_goals,
                json.dumps({str(k): v for k, v in sheet.tackles.items()}),
            )

    # ---------------------------------------------------------------- uma volta do laço
    async def tick(self) -> dict[str, int]:
        out = {"calendar": 0, "teams": 0, "rosters": 0, "scoreboards": 0, "sheets": 0, "live_sheets": 0, "rounds": 0}
        comps = await self.active_comps()
        if not comps:
            return out
        for code in comps:
            if self.fd and await self.due(f"fd:{code}", CALENDAR_EVERY):
                out["calendar"] += 1 if await self.stage(f"tabela {code}", lambda c=code: self.refresh_calendar(c)) else 0

        async def reserve_now() -> int:
            return self.reserve_for(await self.pending())

        reserve = await reserve_now()
        out["sheets"] += await self.stage("súmulas", lambda: self.fetch_sheets(reserve))
        pending = await self.pending()
        reserve = self.reserve_for(pending)
        out["scoreboards"] += await self.stage("placares", lambda: self.poll_scoreboards(pending, reserve))
        # placar novo pode ter fechado jogo: súmula já nesta volta
        reserve = await reserve_now()
        out["sheets"] += await self.stage("súmulas", lambda: self.fetch_sheets(reserve))
        reserve = await reserve_now()
        out["live_sheets"] += await self.stage("súmulas ao vivo", lambda: self.fetch_live_sheets(reserve))
        for code in comps:
            out["teams"] += await self.stage(f"times {code}", lambda c=code: self.ensure_teams(c, reserve))
            out["rosters"] += await self.stage(f"elencos {code}", lambda c=code: self.fill_rosters(c, reserve))
            await self.stage(f"nomes {code}", lambda c=code: self.map_by_name(c))
            out["scoreboards"] += await self.stage(f"posições {code}", lambda c=code: self.learn_positions(c, reserve))
        # pontos, preços e rodadas: só banco, nenhuma chamada, e sempre roda (mesmo com a coleta falhando)
        for code in comps:
            closed: list[int] = []

            async def step(c: str = code) -> int:
                closed.extend(await advance(self.db, c, self.now()))
                return len(closed)

            out["rounds"] += await self.stage(f"rodadas {code}", step)
            await self.social(code, closed)
        return out

    async def social(self, code: str, closed: list[int]) -> None:
        """Resumo no chat das rodadas que fecharam e lembrete do mercado (nunca derruba o laço).

        A fila (fantasy_posts) é a fonte de verdade: rodada fechada há pouco sem linha na fila entra de novo,
        e o que falhou antes sai agora, se já venceu a espera.
        """
        from .social import deliver, enqueue_recent, enqueue_round, remind  # noqa: PLC0415

        try:
            season = await self.season_of(code)
            for rnd in closed:
                if season is not None:
                    await enqueue_round(self.db, code, season, rnd)
            await enqueue_recent(self.db, code, self.now())
            await deliver(self.db, self.now(), code)
        except Exception:  # noqa: BLE001
            log.exception("fantasy: resumo de %s falhou", code)
        try:
            await remind(self.db, code, self.now())
        except Exception:  # noqa: BLE001
            log.exception("fantasy: lembrete de %s falhou", code)

async def fantasy_loop() -> None:
    """Roda junto com a API. Sem a chave do football-data, fica parado (não há tabela para seguir)."""
    from ..core import pool, settings  # noqa: PLC0415

    if not settings.football_data_token:
        log.info("fantasy: sem FOOTBALL_DATA_TOKEN, coleta desligada")
        return
    col = Coleta(pool(), FootballData(settings.football_data_token), Espn(), Budget())
    while True:
        try:
            await col.tick()
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            log.warning("fantasy: coleta falhou (%s)", type(e).__name__)
        await asyncio.sleep(60)
