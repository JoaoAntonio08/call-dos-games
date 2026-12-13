"""Times das pessoas no banco: congelar a escalação quando o mercado fecha e pontuar quando a rodada fecha."""

from __future__ import annotations

import json
from dataclasses import asdict

from .escalacao import CAPITAO, lineup_points

DEFAULT_MULT = CAPITAO[0]


def market_lock(comp: str, season: int) -> str:
    """Chave da trava entre salvar o time (compartilhada) e congelar as escalações (exclusiva)."""
    return f"fantasy-market:{comp}:{season}"


async def snapshot(db, comp: str, season: int, rnd: int) -> int:
    """Copia a escalação atual de todo time completo deste campeonato para a rodada (uma vez só).
    Espera quem está salvando o time terminar: o que a pessoa viu como salvo é o que entra na rodada."""
    async with db.acquire() as con, con.transaction():
        await con.execute("SELECT pg_advisory_xact_lock(hashtext($1))", market_lock(comp, season))
        return await _snapshot(con, comp, season, rnd)


async def _snapshot(db, comp: str, season: int, rnd: int) -> int:
    rows = await db.fetch(
        """
        SELECT q.server_id, q.user_id, q.formation, q.captain, q.luxury, q.cash,
               COALESCE(json_agg(json_build_object('id', k.player_id, 'pos', COALESCE(k.pos, p.pos), 'role', k.role, 'price', fp.price))
                        FILTER (WHERE k.player_id IS NOT NULL), '[]') AS picks
        FROM fantasy_squads q
        LEFT JOIN fantasy_picks k ON (k.server_id, k.user_id, k.comp, k.season) = (q.server_id, q.user_id, q.comp, q.season)
        LEFT JOIN fantasy_players p ON p.id = k.player_id
        LEFT JOIN fantasy_prices fp ON fp.comp = q.comp AND fp.season = q.season AND fp.player_id = k.player_id
        WHERE q.comp = $1 AND q.season = $2
        GROUP BY q.server_id, q.user_id, q.formation, q.captain, q.luxury, q.cash
        """,
        comp, season,
    )
    n = 0
    for r in rows:
        picks = json.loads(r["picks"]) if isinstance(r["picks"], str) else r["picks"]
        if sum(1 for x in picks if x["role"] == "titular") != 11 or not any(x["role"] == "tecnico" for x in picks):
            continue  # time incompleto não joga a rodada
        done = await db.fetchval(
            """
            INSERT INTO fantasy_lineups (server_id, user_id, comp, season, round, formation, captain, luxury, picks, cash)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $10, $8::jsonb, $9) ON CONFLICT DO NOTHING RETURNING round
            """,
            r["server_id"], r["user_id"], comp, season, rnd, r["formation"], r["captain"], json.dumps(picks), r["cash"],
            # o luxo só vale se ainda está no banco
            r["luxury"] if any(x["id"] == r["luxury"] and x["role"] == "reserva" for x in picks) else None,
        )
        n += done is not None
    return n


async def played_in(db, match_ids: list[int]) -> dict[int, float]:
    """Pontos de quem jogou nos jogos da rodada (técnico conta como jogou se o time jogou)."""
    rows = await db.fetch(
        "SELECT player_id, sum(points) AS points FROM fantasy_scores WHERE match_id = ANY($1::bigint[]) AND minutes > 0 GROUP BY player_id",
        match_ids,
    )
    return {r["player_id"]: float(r["points"]) for r in rows}


async def goals_assists(db, match_ids: list[int]) -> tuple[dict[int, int], dict[int, int]]:
    """Gols e assistências de cada jogador nos jogos (para os bônus de setor)."""
    rows = await db.fetch(
        """
        SELECT player_id, sum(COALESCE((scouts ->> 'G')::int, 0)) AS g, sum(COALESCE((scouts ->> 'A')::int, 0)) AS a
        FROM fantasy_scores WHERE match_id = ANY($1::bigint[]) AND minutes > 0 GROUP BY player_id
        """,
        match_ids,
    )
    return {r["player_id"]: int(r["g"]) for r in rows if r["g"]}, {r["player_id"]: int(r["a"]) for r in rows if r["a"]}


def compute(lineup: dict, played: dict[int, float], mult: float, goals: dict[int, int] | None = None, assists: dict[int, int] | None = None):
    picks = lineup["picks"] if isinstance(lineup["picks"], list) else json.loads(lineup["picks"])
    starters = [(x["id"], x["pos"]) for x in picks if x["role"] == "titular"]
    reserves = [(x["id"], x["pos"]) for x in picks if x["role"] == "reserva"]
    coach = next((x["id"] for x in picks if x["role"] == "tecnico"), None)
    return lineup_points(starters, reserves, coach, lineup["captain"], played, mult, goals, assists, lineup.get("luxury"))


async def score_lineups(db, comp: str, season: int, rnd: int, match_ids: list[int]) -> int:
    played = await played_in(db, match_ids)
    goals, assists = await goals_assists(db, match_ids)
    rows = await db.fetch(
        """
        SELECT l.server_id, l.user_id, l.captain, l.luxury, l.picks, COALESCE(g.captain_mult, $4) AS mult
        FROM fantasy_lineups l LEFT JOIN fantasy_leagues g ON g.server_id = l.server_id
        WHERE l.comp = $1 AND l.season = $2 AND l.round = $3
        """,
        comp, season, rnd, DEFAULT_MULT,
    )
    for r in rows:
        res = compute(dict(r), played, float(r["mult"]), goals, assists)
        await db.execute(
            "UPDATE fantasy_lineups SET points = $6, detail = $7::jsonb WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4 AND round = $5",
            r["server_id"], r["user_id"], comp, season, rnd, res.total, json.dumps([asdict(x) for x in res.lines]),
        )
    return len(rows)
