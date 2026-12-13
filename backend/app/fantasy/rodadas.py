"""Rodadas do Fantasy: pontuar os jogos, abrir e fechar o mercado e mudar os preços.

Ciclo de cada rodada (por campeonato):
1. mercado aberto até o 1º jogo da rodada começar;
2. fechado enquanto os jogos rolam;
3. quando todos os jogos da rodada têm súmula, a rodada fecha: os preços mudam e a próxima abre.

Jogo remarcado para longe do resto da rodada (mais de 4 dias) não segura a rodada e vale 0 nela.
Jogo sem súmula 3 dias depois do início (a ESPN não tem) também não segura; até lá a coleta tenta recuperar,
do jogo mais antigo para o mais novo.
"""

from __future__ import annotations

import json
import logging
import statistics
from dataclasses import dataclass
from datetime import datetime, timedelta

from .liga import score_lineups, snapshot
from .pontos import TEC, coach_id, score_coach, score_player, split_tackles
from .preco import coach_season, initial_price, next_price, season_points, season_price, season_scouts

log = logging.getLogger("fantasy")

WINDOW = timedelta(days=4)
GIVE_UP = timedelta(days=3)  # sem súmula 3 dias depois (a ESPN não tem o jogo): a rodada não espera mais
SKIP = ("POSTPONED", "CANCELLED", "SUSPENDED", "AWARDED")
CLOSE_PER_TICK = 50


@dataclass
class RoundInfo:
    comp: str
    season: int
    round: int
    status: str  # aberto | fechado | fim (temporada acabou)
    first_kickoff: datetime | None
    match_ids: list[int]


# ---------------------------------------------------------------- rodadas do mata-mata
def assign_cup_rounds(matches: list) -> None:
    """Jogo sem número de rodada (mata-mata): cada leva de jogos vira uma rodada depois da última da fase de liga.

    Levas separadas por mais de 4 dias sem jogo (ida e volta viram rodadas diferentes).
    """
    numbered = [m.round for m in matches if m.round is not None]
    loose = sorted((m for m in matches if m.round is None), key=lambda m: m.kickoff)
    nxt = (max(numbered) if numbered else 0) + 1
    last = None
    for m in loose:
        if last is not None and m.kickoff - last > WINDOW:
            nxt += 1
        m.round = nxt
        last = m.kickoff


# ---------------------------------------------------------------- pontuar
async def score_matches(db) -> int:
    """Pontua os jogos com súmula ainda não pontuados (jogadores e os dois técnicos)."""
    rows = await db.fetch(
        "SELECT id, comp, season, round, home_goals, away_goals, espn_id, tackles FROM fantasy_matches WHERE stats_done AND NOT scored ORDER BY kickoff LIMIT 40"
    )
    done = 0
    for m in rows:
        try:
            await _score_match(db, m)
            done += 1
        except Exception:  # noqa: BLE001
            # um jogo com súmula estranha não segura os outros; a rodada dele espera (round_done olha "scored")
            log.exception("fantasy: pontuar o jogo %s falhou", m["id"])
    return done


async def _score_match(db, m) -> None:
    """Pontos de um jogo (jogadores e os dois técnicos) numa transação."""
    # quem entrou do banco vem sem posição na súmula: vale a posição conhecida dele
    lines = await db.fetch(
        """
        SELECT s.player_id, s.team_id, s.minutes, COALESCE(s.pos, p.pos) AS pos, s.stats
        FROM fantasy_player_stats s JOIN fantasy_players p ON p.id = s.player_id WHERE s.match_id = $1
        """,
        m["id"],
    )
    teams = await db.fetch(
        "SELECT DISTINCT team_id FROM fantasy_player_stats WHERE match_id = $1", m["id"]
    )
    home_team = await _home_team(db, m["id"])
    ds = split_tackles([(ln["player_id"], ln["team_id"], ln["pos"], ln["minutes"]) for ln in lines], team_tackles(m["tackles"]))
    club: dict[int, list[float]] = {}
    async with db.acquire() as con, con.transaction():
        for ln in lines:
            stats = ln["stats"] if isinstance(ln["stats"], dict) else json.loads(ln["stats"] or "{}")
            is_home = ln["team_id"] == home_team
            conceded = m["away_goals"] if is_home else m["home_goals"]
            sc = score_player(stats, ln["pos"], ln["minutes"], conceded, ds.get(ln["player_id"], 0.0))
            await _save_score(con, m, ln["player_id"], is_home, sc.points, sc.scouts, ln["minutes"])
            if ln["minutes"] > 0:
                club.setdefault(ln["team_id"], []).append(sc.points)
        for t in teams:
            tid = t["team_id"]
            is_home = tid == home_team
            await _ensure_coach(con, tid)
            # técnico: 10% do que o clube dele fez no jogo
            sc = score_coach(club.get(tid, []))
            await _save_score(con, m, coach_id(tid), is_home, sc.points, sc.scouts, 90)
        await con.execute("UPDATE fantasy_matches SET scored = true WHERE id = $1", m["id"])


def team_tackles(raw) -> dict[int, int]:
    d = raw if isinstance(raw, dict) else json.loads(raw or "{}")
    return {int(k): int(v or 0) for k, v in d.items()}


async def _home_team(db, match_id: int) -> int | None:
    """Time da casa em ids da ESPN (pelo mapa football-data -> ESPN)."""
    return await db.fetchval(
        "SELECT tm.team_id FROM fantasy_matches m JOIN fantasy_team_map tm ON tm.fd_id = m.home_fd WHERE m.id = $1", match_id
    )


async def _save_score(con, m, player_id: int, home: bool, points: float, scouts: dict, minutes: int) -> None:
    await con.execute(
        """
        INSERT INTO fantasy_scores (match_id, player_id, comp, season, round, home, points, scouts, minutes)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
        ON CONFLICT (match_id, player_id) DO UPDATE SET points = EXCLUDED.points, scouts = EXCLUDED.scouts,
            minutes = EXCLUDED.minutes, home = EXCLUDED.home, round = EXCLUDED.round
        """,
        m["id"], player_id, m["comp"], m["season"], m["round"], home, points, json.dumps(scouts), minutes,
    )


async def _ensure_coach(con, team_id: int) -> None:
    await con.execute(
        """
        INSERT INTO fantasy_players (id, name, pos, team_id)
        SELECT $1, t.name, $3, t.id FROM fantasy_teams t WHERE t.id = $2
        ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name
        """,
        coach_id(team_id), team_id, TEC,
    )


# ---------------------------------------------------------------- temporada em andamento
async def save_season(db, comp: str, season: int, p, underway: bool) -> bool:
    """Guarda os números da temporada de um jogador do elenco (p: EspnPlayer). A posição é a do nosso cadastro."""
    pos = await db.fetchval("SELECT pos FROM fantasy_players WHERE id = $1", p.id) or p.pos or "MEI"
    games, scouts = season_scouts(pos, p.season)
    if games < 1 and not (underway and p.season):
        return False
    total = season_points(scouts)
    await db.execute(
        """
        INSERT INTO fantasy_season_stats (comp, season, player_id, games, scouts, avg, price, updated_at)
        VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, now())
        ON CONFLICT (comp, season, player_id) DO UPDATE SET games = EXCLUDED.games, scouts = EXCLUDED.scouts,
            avg = EXCLUDED.avg, price = EXCLUDED.price, updated_at = now()
        """,
        comp, season, p.id, games, json.dumps(scouts), round(total / games, 2) if games else None, season_price(total, games),
    )
    return True


async def coach_seasons(db, comp: str, season: int) -> int:
    """Técnico de cada time: vitórias e empates nos jogos já encerrados da temporada."""
    rows = await db.fetch(
        """
        WITH r AS (
            SELECT tm.team_id, CASE WHEN m.home_goals = m.away_goals THEN 'E'
                WHEN (m.home_goals > m.away_goals) = (tm.fd_id = m.home_fd) THEN 'V' ELSE 'D' END AS res
            FROM fantasy_matches m
            JOIN fantasy_team_map tm ON tm.fd_id IN (m.home_fd, m.away_fd)
            JOIN fantasy_comp_teams ct ON ct.team_id = tm.team_id AND ct.comp = m.comp AND ct.season = m.season
            WHERE m.comp = $1 AND m.season = $2 AND m.status = 'FINISHED' AND m.home_goals IS NOT NULL AND m.away_goals IS NOT NULL
        )
        SELECT team_id, count(*) AS games, count(*) FILTER (WHERE res = 'V') AS won, count(*) FILTER (WHERE res = 'E') AS drawn
        FROM r GROUP BY team_id
        """,
        comp, season,
    )
    for r in rows:
        avg, price = coach_season(int(r["won"]), int(r["drawn"]), int(r["games"]))
        await db.execute(
            """
            INSERT INTO fantasy_season_stats (comp, season, player_id, games, scouts, avg, price, updated_at)
            SELECT $1, $2, $3, $4, $5::jsonb, $6, $7, now() WHERE EXISTS (SELECT 1 FROM fantasy_players WHERE id = $3)
            ON CONFLICT (comp, season, player_id) DO UPDATE SET games = EXCLUDED.games, scouts = EXCLUDED.scouts,
                avg = EXCLUDED.avg, price = EXCLUDED.price, updated_at = now()
            WHERE fantasy_season_stats.scouts <> EXCLUDED.scouts OR fantasy_season_stats.games <> EXCLUDED.games
            """,
            comp, season, coach_id(r["team_id"]), int(r["games"]),
            json.dumps({k: v for k, v in (("V", int(r["won"])), ("E", int(r["drawn"]))) if v}), avg, price,
        )
    return len(rows)


async def season_prices(db, comp: str, season: int) -> int:
    """Quem ainda não tem rodada nossa nesta temporada fica com o preço dos números da temporada."""
    n = await db.fetchval(
        """
        WITH up AS (
            UPDATE fantasy_prices fp SET price = ss.price, variation = 0
            FROM fantasy_season_stats ss
            WHERE ss.comp = fp.comp AND ss.season = fp.season AND ss.player_id = fp.player_id
              AND fp.comp = $1 AND fp.season = $2 AND fp.price <> ss.price
              AND NOT EXISTS (SELECT 1 FROM fantasy_price_history h WHERE h.comp = fp.comp AND h.season = fp.season AND h.player_id = fp.player_id)
            RETURNING 1
        ) SELECT count(*) FROM up
        """,
        comp, season,
    )
    return int(n or 0)


# ---------------------------------------------------------------- preços
async def ensure_prices(db, comp: str, season: int) -> int:
    """Dá preço inicial a quem está num time do campeonato e ainda não tem (inclusive os técnicos)."""
    teams = await db.fetch("SELECT team_id FROM fantasy_comp_teams WHERE comp = $1 AND season = $2", comp, season)
    async with db.acquire() as con:
        for t in teams:
            await _ensure_coach(con, t["team_id"])
    rows = await db.fetch(
        """
        SELECT p.id, p.pos,
               (SELECT avg(s.points) FROM fantasy_scores s WHERE s.player_id = p.id AND s.comp = $1 AND s.season = $2 - 1 AND s.minutes > 0) AS avg,
               (SELECT count(*) FROM fantasy_scores s WHERE s.player_id = p.id AND s.comp = $1 AND s.season = $2 - 1 AND s.minutes > 0) AS games
        FROM fantasy_players p
        JOIN fantasy_comp_teams ct ON ct.team_id = p.team_id AND ct.comp = $1 AND ct.season = $2
        WHERE NOT EXISTS (SELECT 1 FROM fantasy_prices fp WHERE fp.comp = $1 AND fp.season = $2 AND fp.player_id = p.id)
        """,
        comp, season,
    )
    for r in rows:
        price = initial_price(r["pos"], float(r["avg"]) if r["avg"] is not None else None, int(r["games"] or 0))
        await db.execute(
            "INSERT INTO fantasy_prices (comp, season, player_id, price) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
            comp, season, r["id"], price,
        )
    await coach_seasons(db, comp, season)
    await season_prices(db, comp, season)
    return len(rows)


# ---------------------------------------------------------------- estado da rodada
async def current_round(db, comp: str, now: datetime) -> RoundInfo | None:
    season = await db.fetchval("SELECT max(season) FROM fantasy_matches WHERE comp = $1", comp)
    if season is None:
        return None
    closed = {r["round"] for r in await db.fetch("SELECT round FROM fantasy_rounds WHERE comp = $1 AND season = $2", comp, season)}
    rounds = [r["round"] for r in await db.fetch(
        "SELECT DISTINCT round FROM fantasy_matches WHERE comp = $1 AND season = $2 AND round IS NOT NULL ORDER BY round", comp, season
    )]
    open_rounds = [r for r in rounds if r not in closed]
    if not open_rounds:
        last = rounds[-1] if rounds else 0
        return RoundInfo(comp, season, last, "fim", None, [])
    rnd = open_rounds[0]
    ms = await round_matches(db, comp, season, rnd)
    first = min((m["kickoff"] for m in ms), default=None)
    status = "aberto" if first is None or now < first else "fechado"
    return RoundInfo(comp, season, rnd, status, first, [m["id"] for m in ms])


async def round_matches(db, comp: str, season: int, rnd: int) -> list[dict]:
    """Os jogos que valem na rodada: os da rodada perto da data da maioria (remarcado para longe fica de fora)."""
    rows = [dict(r) for r in await db.fetch(
        "SELECT id, kickoff, status, stats_done, scored, live_state FROM fantasy_matches WHERE comp = $1 AND season = $2 AND round = $3 AND status <> ALL($4::text[])",
        comp, season, rnd, list(SKIP),
    )]
    if not rows:
        return []
    mid = datetime.fromtimestamp(statistics.median(r["kickoff"].timestamp() for r in rows), tz=rows[0]["kickoff"].tzinfo)
    return [r for r in rows if abs(r["kickoff"] - mid) <= WINDOW]


def round_done(matches: list[dict], now: datetime) -> bool:
    for m in matches:
        if m["stats_done"] and not m.get("scored", True) and now - m["kickoff"] < GIVE_UP:
            return False  # súmula chegou mas ainda não virou ponto: espera a próxima volta pontuar
        if m["stats_done"] or m["live_state"] in ("postponed", "canceled"):
            continue
        if now - m["kickoff"] >= GIVE_UP:
            continue  # sem súmula há 3 dias: não segura a rodada (vale 0)
        return False
    return True


async def close_round(db, comp: str, season: int, rnd: int, match_ids: list[int]) -> int:
    """Fecha a rodada numa transação só: marca a rodada, muda os preços e grava os pontos de cada time.

    Se qualquer parte falhar, nada fica gravado e a próxima volta do laço tenta de novo (a rodada nunca fica
    fechada com pontos pela metade). Devolve quantos preços mudaram.
    """
    changed = 0
    async with db.acquire() as con, con.transaction():
        # trava a rodada: duas voltas ao mesmo tempo não fecham a mesma rodada duas vezes
        await con.execute("SELECT pg_advisory_xact_lock(hashtext($1))", f"fantasy-round:{comp}:{season}:{rnd}")
        pts = {
            r["player_id"]: float(r["points"])
            for r in await con.fetch(
                "SELECT player_id, sum(points) AS points FROM fantasy_scores WHERE match_id = ANY($1::bigint[]) AND minutes > 0 GROUP BY player_id",
                match_ids,
            )
        }
        inserted = await con.fetchval(
            "INSERT INTO fantasy_rounds (comp, season, round, closed_at) VALUES ($1, $2, $3, now()) ON CONFLICT DO NOTHING RETURNING round",
            comp, season, rnd,
        )
        if inserted is None:
            return 0  # outra volta já fechou
        prices = await con.fetch("SELECT player_id, price FROM fantasy_prices WHERE comp = $1 AND season = $2", comp, season)
        for p in prices:
            before = float(p["price"])
            points = pts.get(p["player_id"])
            after = next_price(before, points)
            if points is not None:
                await con.execute(
                    """
                    INSERT INTO fantasy_price_history (comp, season, round, player_id, points, price_before, price_after)
                    VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING
                    """,
                    comp, season, rnd, p["player_id"], points, before, after,
                )
            if after != before:
                await con.execute(
                    "UPDATE fantasy_prices SET price = $4, variation = $5 WHERE comp = $1 AND season = $2 AND player_id = $3",
                    comp, season, p["player_id"], after, round(after - before, 2),
                )
                changed += 1
            elif points is None:
                await con.execute(
                    "UPDATE fantasy_prices SET variation = 0 WHERE comp = $1 AND season = $2 AND player_id = $3 AND variation <> 0",
                    comp, season, p["player_id"],
                )
        await score_lineups(con, comp, season, rnd, match_ids)
    return changed


async def advance(db, comp: str, now: datetime) -> list[int]:
    """Pontua o que falta, dá preço a quem chegou e fecha as rodadas que terminaram. Devolve as rodadas fechadas."""
    await score_matches(db)
    info = await current_round(db, comp, now)
    if info is None:
        return []
    await ensure_prices(db, comp, info.season)
    closed = []
    for _ in range(CLOSE_PER_TICK):
        if info is None or info.status == "fim":
            break
        if info.first_kickoff is None:
            # rodada sem jogo valendo (todos cancelados): só passa adiante
            await db.execute(
                "INSERT INTO fantasy_rounds (comp, season, round, closed_at) VALUES ($1, $2, $3, now()) ON CONFLICT DO NOTHING",
                comp, info.season, info.round,
            )
        elif info.status == "aberto":
            break
        else:
            # mercado fechou: a escalação de cada um congela (idempotente)
            await snapshot(db, comp, info.season, info.round)
            ms = await round_matches(db, comp, info.season, info.round)
            if not round_done(ms, now):
                break
            ids = [m["id"] for m in ms]
            await close_round(db, comp, info.season, info.round, ids)
            closed.append(info.round)
        info = await current_round(db, comp, now)
    return closed
