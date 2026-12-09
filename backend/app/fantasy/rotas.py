"""Rotas do Fantasy: campeonatos, mercado, jogador e o meu time."""

from __future__ import annotations

import json
import time
from datetime import datetime, timezone

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..core import Auth, CurrentUser, err, parse_id, pool
from ..perms import member as perms_member
from .competicoes import COMPS
from .escalacao import FORMACOES, SALDO_INICIAL, Invalid, Pedido, cost, validate
from .liga import DEFAULT_MULT
from .preco import minimum_to_rise
from .rodadas import current_round, round_matches

router = APIRouter()

MARKET_TTL = 60.0
_market_cache: dict[tuple[str, int], tuple[float, list[dict]]] = {}


def now() -> datetime:
    return datetime.now(timezone.utc)


def _comp(code: str) -> str:
    code = (code or "").upper()
    if code not in COMPS:
        raise err(404, "Campeonato não encontrado.")
    return code


async def _season(comp: str) -> int:
    season = await pool().fetchval("SELECT max(season) FROM fantasy_matches WHERE comp = $1", comp)
    if season is None:
        raise err(409, "Os dados deste campeonato ainda estão chegando. Tente de novo em alguns minutos.")
    return season


async def _league_member(server_id: int, user_id: int, comp: str) -> None:
    if not await perms_member(server_id, user_id):
        raise err(404, "Servidor não encontrado.")
    on = await pool().fetchval("SELECT 1 FROM fantasy_server_comps WHERE server_id = $1 AND comp = $2", server_id, comp)
    if not on:
        raise err(404, "Este servidor não joga esse campeonato.")


async def round_out(comp: str) -> dict:
    info = await current_round(pool(), comp, now())
    if info is None:
        return {"numero": None, "status": "sem_dados", "fecha_em": None}
    return {"numero": info.round, "status": info.status, "fecha_em": info.first_kickoff.isoformat() if info.first_kickoff else None}


# ---------------------------------------------------------------- mercado
@router.get("/fantasy/campeonatos")
async def campeonatos(me: Auth = CurrentUser) -> list[dict]:
    return [{"code": c.code, "name": c.name} for c in COMPS.values()]


async def market_players(comp: str, season: int) -> list[dict]:
    hit = _market_cache.get((comp, season))
    if hit and time.monotonic() - hit[0] < MARKET_TTL:
        return hit[1]
    db = pool()
    rows = await db.fetch(
        """
        SELECT p.id, p.name, p.pos, p.team_id, fp.price, fp.variation,
               a.games, a.avg, a.home_avg, a.home_games, a.away_avg, a.away_games,
               (SELECT h.points FROM fantasy_price_history h WHERE h.comp = fp.comp AND h.season = fp.season AND h.player_id = p.id
                ORDER BY h.round DESC LIMIT 1) AS last
        FROM fantasy_prices fp
        JOIN fantasy_players p ON p.id = fp.player_id
        JOIN fantasy_comp_teams ct ON ct.team_id = p.team_id AND ct.comp = fp.comp AND ct.season = fp.season
        LEFT JOIN LATERAL (
            SELECT count(*) AS games, avg(points) AS avg,
                   avg(points) FILTER (WHERE home) AS home_avg, count(*) FILTER (WHERE home) AS home_games,
                   avg(points) FILTER (WHERE NOT home) AS away_avg, count(*) FILTER (WHERE NOT home) AS away_games
            FROM fantasy_scores s WHERE s.player_id = p.id AND s.comp = fp.comp AND s.season = fp.season AND s.minutes > 0
        ) a ON true
        WHERE fp.comp = $1 AND fp.season = $2
        """,
        comp, season,
    )
    scouts: dict[int, dict[str, int]] = {}
    for r in await db.fetch(
        """
        SELECT s.player_id, e.key, sum(e.value::int) AS n FROM fantasy_scores s, jsonb_each_text(s.scouts) e
        WHERE s.comp = $1 AND s.season = $2 AND s.minutes > 0 GROUP BY s.player_id, e.key
        """,
        comp, season,
    ):
        scouts.setdefault(r["player_id"], {})[r["key"]] = int(r["n"])
    rnd = lambda v: None if v is None else round(float(v), 2)  # noqa: E731
    out = [
        {
            "id": r["id"],
            "name": r["name"],
            "pos": r["pos"],
            "team": r["team_id"],
            "price": rnd(r["price"]),
            "variation": rnd(r["variation"]),
            "mv": minimum_to_rise(float(r["price"])),
            "games": r["games"] or 0,
            "avg": rnd(r["avg"]),
            "home_avg": rnd(r["home_avg"]),
            "home_games": r["home_games"] or 0,
            "away_avg": rnd(r["away_avg"]),
            "away_games": r["away_games"] or 0,
            "last": rnd(r["last"]),
            "scouts": scouts.get(r["id"], {}),
        }
        for r in rows
    ]
    _market_cache[(comp, season)] = (time.monotonic(), out)
    return out


async def teams_out(comp: str, season: int) -> list[dict]:
    rows = await pool().fetch(
        """
        SELECT t.id, t.name, t.short, t.abbr, t.color, t.alt_color FROM fantasy_teams t
        JOIN fantasy_comp_teams ct ON ct.team_id = t.id WHERE ct.comp = $1 AND ct.season = $2 ORDER BY t.name
        """,
        comp, season,
    )
    return [dict(r) for r in rows]


async def round_games(comp: str, season: int, rnd: int | None) -> list[dict]:
    if rnd is None:
        return []
    ids = [m["id"] for m in await round_matches(pool(), comp, season, rnd)]
    rows = await pool().fetch(
        """
        SELECT m.id, m.kickoff, m.status, m.live_state, m.home_goals, m.away_goals, m.home_name, m.away_name,
               hm.team_id AS home_team, am.team_id AS away_team
        FROM fantasy_matches m
        LEFT JOIN fantasy_team_map hm ON hm.fd_id = m.home_fd LEFT JOIN fantasy_team_map am ON am.fd_id = m.away_fd
        WHERE m.id = ANY($1::bigint[]) ORDER BY m.kickoff
        """,
        ids,
    )
    return [
        {
            "id": str(r["id"]), "kickoff": r["kickoff"].isoformat(), "state": r["live_state"], "home_team": r["home_team"],
            "away_team": r["away_team"], "home_name": r["home_name"], "away_name": r["away_name"],
            "home_goals": r["home_goals"], "away_goals": r["away_goals"],
        }
        for r in rows
    ]


@router.get("/fantasy/{comp}/mercado")
async def mercado(comp: str, me: Auth = CurrentUser) -> dict:
    comp = _comp(comp)
    season = await _season(comp)
    rnd = await round_out(comp)
    return {
        "comp": comp,
        "season": season,
        "rodada": rnd,
        "teams": await teams_out(comp, season),
        "games": await round_games(comp, season, rnd["numero"]),
        "players": await market_players(comp, season),
    }


@router.get("/fantasy/{comp}/jogadores/{player_id}")
async def jogador(comp: str, player_id: int, me: Auth = CurrentUser) -> dict:
    comp = _comp(comp)
    season = await _season(comp)
    p = await pool().fetchrow("SELECT id, name, pos, team_id FROM fantasy_players WHERE id = $1", player_id)
    if not p:
        raise err(404, "Jogador não encontrado.")
    rows = await pool().fetch(
        """
        SELECT s.round, m.kickoff, s.home, s.points, s.scouts, s.minutes,
               CASE WHEN s.home THEN m.away_name ELSE m.home_name END AS opponent,
               m.home_goals, m.away_goals
        FROM fantasy_scores s JOIN fantasy_matches m ON m.id = s.match_id
        WHERE s.player_id = $1 AND s.comp = $2 AND s.season = $3 ORDER BY m.kickoff DESC
        """,
        player_id, comp, season,
    )
    return {
        "id": p["id"], "name": p["name"], "pos": p["pos"], "team": p["team_id"],
        "games": [
            {
                "round": r["round"], "kickoff": r["kickoff"].isoformat(), "home": r["home"], "opponent": r["opponent"],
                "points": round(float(r["points"]), 2), "minutes": r["minutes"],
                "scouts": r["scouts"] if isinstance(r["scouts"], dict) else json.loads(r["scouts"] or "{}"),
                "score": [r["home_goals"], r["away_goals"]],
            }
            for r in rows
        ],
    }


# ---------------------------------------------------------------- meu time
async def league_cfg(server_id: int) -> dict:
    r = await pool().fetchrow("SELECT currency, prize, captain_mult FROM fantasy_leagues WHERE server_id = $1", server_id)
    if not r:
        return {"currency": "moedas", "prize": "", "captain_mult": DEFAULT_MULT}
    return {"currency": r["currency"], "prize": r["prize"], "captain_mult": float(r["captain_mult"])}


async def ensure_squad(server_id: int, user_id: int, comp: str, season: int) -> None:
    await pool().execute(
        "INSERT INTO fantasy_squads (server_id, user_id, comp, season, cash) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING",
        server_id, user_id, comp, season, SALDO_INICIAL,
    )


async def squad_out(server_id: int, user_id: int, comp: str, season: int) -> dict:
    db = pool()
    q = await db.fetchrow(
        "SELECT name, cash, formation, captain FROM fantasy_squads WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4",
        server_id, user_id, comp, season,
    )
    picks = await db.fetch(
        """
        SELECT k.player_id, k.role, p.name, p.pos, p.team_id, fp.price FROM fantasy_picks k
        JOIN fantasy_players p ON p.id = k.player_id
        LEFT JOIN fantasy_prices fp ON fp.comp = k.comp AND fp.season = k.season AND fp.player_id = k.player_id
        WHERE k.server_id = $1 AND k.user_id = $2 AND k.comp = $3 AND k.season = $4
        """,
        server_id, user_id, comp, season,
    )
    value = round(sum(float(p["price"] or 0) for p in picks), 2)
    history = await db.fetch(
        "SELECT round, points FROM fantasy_lineups WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4 ORDER BY round",
        server_id, user_id, comp, season,
    )
    return {
        "name": q["name"] if q else "",
        "cash": round(float(q["cash"]), 2) if q else SALDO_INICIAL,
        "value": value,
        "formation": q["formation"] if q else "4-3-3",
        "captain": q["captain"] if q else None,
        "picks": [
            {"id": p["player_id"], "role": p["role"], "name": p["name"], "pos": p["pos"], "team": p["team_id"],
             "price": round(float(p["price"] or 0), 2)}
            for p in picks
        ],
        "history": [{"round": h["round"], "points": None if h["points"] is None else round(float(h["points"]), 2)} for h in history],
    }


@router.get("/servers/{server_id}/fantasy/{comp}/time")
async def meu_time(server_id: str, comp: str, me: Auth = CurrentUser) -> dict:
    srv, comp = parse_id(server_id), _comp(comp)
    await _league_member(srv, me.id, comp)
    season = await _season(comp)
    await ensure_squad(srv, me.id, comp, season)
    rnd = await round_out(comp)
    out = await squad_out(srv, me.id, comp, season)
    out.update({"comp": comp, "season": season, "rodada": rnd, "league": await league_cfg(srv), "formations": list(FORMACOES)})
    return out


class TimeIn(BaseModel):
    formation: str = Field(max_length=8)
    starters: list[int] = Field(max_length=11)
    reserves: list[int] = Field(default_factory=list, max_length=5)
    captain: int | None = None
    coach: int | None = None
    name: str | None = Field(default=None, max_length=40)


@router.put("/servers/{server_id}/fantasy/{comp}/time")
async def salvar_time(server_id: str, comp: str, body: TimeIn, me: Auth = CurrentUser) -> dict:
    srv, comp = parse_id(server_id), _comp(comp)
    await _league_member(srv, me.id, comp)
    season = await _season(comp)
    rnd = await round_out(comp)
    if rnd["status"] != "aberto":
        raise err(409, "O mercado está fechado. Espere a rodada acabar.")
    await ensure_squad(srv, me.id, comp, season)
    p = Pedido(body.formation, list(body.starters), list(body.reserves), body.captain, body.coach)
    new_ids = set(p.starters) | set(p.reserves) | ({p.coach} if p.coach is not None else set())
    db = pool()
    async with db.acquire() as con, con.transaction():
        q = await con.fetchrow(
            "SELECT cash FROM fantasy_squads WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4 FOR UPDATE",
            srv, me.id, comp, season,
        )
        old_ids = {r["player_id"] for r in await con.fetch(
            "SELECT player_id FROM fantasy_picks WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4",
            srv, me.id, comp, season,
        )}
        rows = await con.fetch(
            """
            SELECT p.id, p.pos, fp.price, ct.team_id IS NOT NULL AS listed FROM fantasy_players p
            JOIN fantasy_prices fp ON fp.player_id = p.id AND fp.comp = $1 AND fp.season = $2
            LEFT JOIN fantasy_comp_teams ct ON ct.team_id = p.team_id AND ct.comp = $1 AND ct.season = $2
            WHERE p.id = ANY($3::bigint[])
            """,
            comp, season, list(new_ids | old_ids),
        )
        info = {r["id"]: r for r in rows}
        # compra nova só de quem está no campeonato agora; quem já era seu pode ficar
        pos_of = {i: info[i]["pos"] for i in new_ids if i in info and (info[i]["listed"] or i in old_ids)}
        try:
            validate(p, pos_of)
        except Invalid as e:
            raise err(400, str(e)) from None
        price = {i: float(r["price"]) for i, r in info.items()}
        cash = round(float(q["cash"]) + cost(old_ids, new_ids, price), 2)
        if cash < 0:
            raise err(400, f"Saldo insuficiente: faltam {abs(cash):.2f}.")
        await con.execute(
            "DELETE FROM fantasy_picks WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4", srv, me.id, comp, season
        )
        role = {**{i: "titular" for i in p.starters}, **{i: "reserva" for i in p.reserves}, p.coach: "tecnico"}
        await con.executemany(
            "INSERT INTO fantasy_picks (server_id, user_id, comp, season, player_id, role) VALUES ($1, $2, $3, $4, $5, $6)",
            [(srv, me.id, comp, season, i, r) for i, r in role.items()],
        )
        await con.execute(
            """
            UPDATE fantasy_squads SET cash = $5, formation = $6, captain = $7, name = COALESCE($8, name), updated_at = now()
            WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4
            """,
            srv, me.id, comp, season, cash, p.formation, p.captain, (body.name or "").strip() or None,
        )
    out = await squad_out(srv, me.id, comp, season)
    out.update({"comp": comp, "season": season, "rodada": rnd, "league": await league_cfg(srv), "formations": list(FORMACOES)})
    return out
