"""Rotas do Fantasy: campeonatos, mercado, jogador e o meu time."""

from __future__ import annotations

import json
import re
import time
from dataclasses import asdict
from datetime import datetime, timezone

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..core import Auth, CurrentUser, err, media, parse_id, pool, sid
from ..perms import member as perms_member
from .competicoes import COMPS
from .escalacao import CAPITAO, FORMACOES, SALDO_INICIAL, Invalid, Pedido, cost, paid, validate
from .liga import DEFAULT_MULT, market_lock
from .parciais import partials
from .social import duel_result, duel_table, pairs_for, seed_of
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
               ss.games AS s_games, ss.avg AS s_avg, ss.scouts AS s_scouts,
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
        LEFT JOIN fantasy_season_stats ss ON ss.comp = fp.comp AND ss.season = fp.season AND ss.player_id = p.id
        WHERE fp.comp = $1 AND fp.season = $2
        """,
        comp, season,
    )
    scouts: dict[int, dict[str, float]] = {}
    # desarme do setor vem fracionado (0,1, 0,35...): soma como número, não como inteiro
    for r in await db.fetch(
        """
        SELECT s.player_id, e.key, sum(e.value::numeric) AS n FROM fantasy_scores s, jsonb_each_text(s.scouts) e
        WHERE s.comp = $1 AND s.season = $2 AND s.minutes > 0 GROUP BY s.player_id, e.key
        """,
        comp, season,
    ):
        n = float(r["n"])
        scouts.setdefault(r["player_id"], {})[r["key"]] = int(n) if n.is_integer() else round(n, 2)
    rnd = lambda v: None if v is None else round(float(v), 2)  # noqa: E731

    def season_or_ours(r) -> tuple[int, float | None, dict, bool]:
        """Média e lances: os nossos (das súmulas) quando já cobrem tanto quanto os da temporada na ESPN."""
        ours = int(r["games"] or 0)
        theirs = int(r["s_games"] or 0)
        if theirs > ours:
            sc = r["s_scouts"]
            sc = json.loads(sc) if isinstance(sc, str) else (sc or {})
            return theirs, rnd(r["s_avg"]), sc, True
        return ours, rnd(r["avg"]), scouts.get(r["id"], {}), False

    out = []
    for r in rows:
        games, avg, sc, estimated = season_or_ours(r)
        out.append({
            "id": r["id"],
            "name": r["name"],
            "pos": r["pos"],
            "team": r["team_id"],
            "price": rnd(r["price"]),
            "variation": rnd(r["variation"]),
            "mv": minimum_to_rise(float(r["price"])),
            "games": games,
            "avg": avg,
            "estimated": estimated,
            "home_avg": rnd(r["home_avg"]),
            "home_games": r["home_games"] or 0,
            "away_avg": rnd(r["away_avg"]),
            "away_games": r["away_games"] or 0,
            "last": rnd(r["last"]),
            "scouts": sc,
        })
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


async def round_teams(comp: str, season: int, rnd: int | None) -> set[int] | None:
    """Times (ESPN) que jogam na rodada. None = não dá para saber com certeza (algum time ainda sem casar)."""
    if rnd is None:
        return None
    ids = [m["id"] for m in await round_matches(pool(), comp, season, rnd)]
    if not ids:
        return None
    rows = await pool().fetch(
        """
        SELECT hm.team_id AS home, am.team_id AS away FROM fantasy_matches m
        LEFT JOIN fantasy_team_map hm ON hm.fd_id = m.home_fd LEFT JOIN fantasy_team_map am ON am.fd_id = m.away_fd
        WHERE m.id = ANY($1::bigint[])
        """,
        ids,
    )
    teams = {t for r in rows for t in (r["home"], r["away"])}
    return None if None in teams else teams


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
        # times que jogam na rodada (null = ainda não dá para saber); quem não joga (adiado) não pode ser comprado
        "playing": sorted(t) if (t := await round_teams(comp, season, rnd["numero"])) is not None else None,
        "players": await market_players(comp, season),
    }


# ---------------------------------------------------------------- rodada ao vivo
EVENT_KINDS = ("gol", "gol_contra", "amarelo", "vermelho")
# quando a ESPN não casou o jogo, o estado sai do football-data
FD_STATE = {"FINISHED": "post", "AWARDED": "post", "IN_PLAY": "in", "PAUSED": "in", "LIVE": "in", "POSTPONED": "postponed", "SUSPENDED": "canceled", "CANCELLED": "canceled"}


def state_of(live_state: str, status: str) -> str:
    if live_state != "pre":
        return live_state
    return FD_STATE.get(status, "pre")


def round_view(rows: list, names: dict[int, str]) -> list[dict]:
    """Jogos da rodada com placar, relógio e lances (gols com autor e minuto, cartões), do lado de cada time."""
    out = []
    for r in rows:
        events = r["live"] if isinstance(r["live"], list) else json.loads(r["live"] or "[]")
        lances = []
        for e in events:
            if e.get("kind") not in EVENT_KINDS:
                continue
            team = e.get("team")
            side = "home" if team is not None and team == r["home_team"] else "away" if team is not None and team == r["away_team"] else None
            # gol contra conta para o outro lado
            if e["kind"] == "gol_contra" and side:
                side = "away" if side == "home" else "home"
            pid = e.get("player")
            lances.append({
                "kind": e["kind"], "minute": e.get("minute"), "side": side, "penalty": bool(e.get("penalty")),
                "player": pid, "name": names.get(int(pid)) if pid is not None else None,
            })
        lances.sort(key=lambda x: x["minute"] if x["minute"] is not None else 999)
        out.append({
            "id": str(r["id"]), "kickoff": r["kickoff"].isoformat(), "status": r["status"],
            "state": state_of(r["live_state"], r["status"]), "clock": r["live_clock"],
            "home": {"team": r["home_team"], "name": r["home_name"], "goals": r["home_goals"]},
            "away": {"team": r["away_team"], "name": r["away_name"], "goals": r["away_goals"]},
            "events": lances,
        })
    return out


@router.get("/fantasy/{comp}/rodada")
async def rodada(comp: str, r: int | None = None, me: Auth = CurrentUser) -> dict:
    """Todos os jogos de uma rodada (a atual se não disser), para acompanhar ao vivo."""
    comp = _comp(comp)
    season = await _season(comp)
    rounds = [x["round"] for x in await pool().fetch(
        "SELECT DISTINCT round FROM fantasy_matches WHERE comp = $1 AND season = $2 AND round IS NOT NULL ORDER BY round", comp, season,
    )]
    current = (await round_out(comp))["numero"]
    rnd = r if r in rounds else current
    if rnd is None:
        return {"round": None, "current": None, "rounds": rounds, "matches": [], "teams": []}
    rows = await pool().fetch(
        """
        SELECT m.id, m.kickoff, m.status, m.live_state, m.live_clock, m.live, m.home_goals, m.away_goals, m.home_name, m.away_name,
               hm.team_id AS home_team, am.team_id AS away_team
        FROM fantasy_matches m
        LEFT JOIN fantasy_team_map hm ON hm.fd_id = m.home_fd LEFT JOIN fantasy_team_map am ON am.fd_id = m.away_fd
        WHERE m.comp = $1 AND m.season = $2 AND m.round = $3 ORDER BY m.kickoff, m.id
        """,
        comp, season, rnd,
    )
    pids = {int(e["player"]) for x in rows for e in (x["live"] if isinstance(x["live"], list) else json.loads(x["live"] or "[]")) if e.get("player") is not None}
    names = {p["id"]: p["name"] for p in await pool().fetch("SELECT id, name FROM fantasy_players WHERE id = ANY($1::bigint[])", list(pids))}
    return {"round": rnd, "current": current, "rounds": rounds, "matches": round_view(rows, names), "teams": await teams_out(comp, season)}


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
    r = await pool().fetchrow("SELECT currency, prize, captain_mult, channel_id FROM fantasy_leagues WHERE server_id = $1", server_id)
    if not r:
        return {"currency": "moedas", "prize": "", "captain_mult": DEFAULT_MULT, "channel_id": None}
    return {
        "currency": r["currency"], "prize": r["prize"], "captain_mult": float(r["captain_mult"]),
        # canal do resumo da rodada (None = o primeiro canal de texto aberto)
        "channel_id": sid(r["channel_id"]) if r["channel_id"] else None,
    }


async def ensure_squad(server_id: int, user_id: int, comp: str, season: int) -> None:
    await pool().execute(
        "INSERT INTO fantasy_squads (server_id, user_id, comp, season, cash) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING",
        server_id, user_id, comp, season, SALDO_INICIAL,
    )


async def squad_out(server_id: int, user_id: int, comp: str, season: int) -> dict:
    db = pool()
    q = await db.fetchrow(
        "SELECT name, cash, formation, captain, luxury, crest FROM fantasy_squads WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4",
        server_id, user_id, comp, season,
    )
    picks = await db.fetch(
        """
        SELECT k.player_id, k.role, p.name, COALESCE(k.pos, p.pos) AS pos, p.team_id, fp.price FROM fantasy_picks k
        JOIN fantasy_players p ON p.id = k.player_id
        LEFT JOIN fantasy_prices fp ON fp.comp = k.comp AND fp.season = k.season AND fp.player_id = k.player_id
        WHERE k.server_id = $1 AND k.user_id = $2 AND k.comp = $3 AND k.season = $4
        """,
        server_id, user_id, comp, season,
    )
    # reserva não custa: o valor do time é o dos titulares e do técnico
    value = round(sum(float(p["price"] or 0) for p in picks if p["role"] != "reserva"), 2)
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
        "luxury": q["luxury"] if q else None,
        "crest": crest_of(q["crest"]) if q else None,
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
    luxury: int | None = None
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
    p = Pedido(body.formation, list(body.starters), list(body.reserves), body.captain, body.coach, body.luxury)
    new_ids = set(p.starters) | set(p.reserves) | ({p.coach} if p.coach is not None else set())
    db = pool()
    async with db.acquire() as con, con.transaction():
        # o congelamento das escalações espera este salvamento acabar (e vice-versa); com a trava na mão,
        # confere de novo: o mercado pode ter fechado entre a primeira olhada e agora
        await con.execute("SELECT pg_advisory_xact_lock_shared(hashtext($1))", market_lock(comp, season))
        info = await current_round(con, comp, now())
        frozen = info is not None and await con.fetchval(
            "SELECT 1 FROM fantasy_lineups WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4 AND round = $5",
            srv, me.id, comp, season, info.round,
        )
        if info is None or info.status != "aberto" or info.round != rnd["numero"] or frozen:
            raise err(409, "O mercado acabou de fechar. Seu time desta rodada é o que estava salvo antes.")
        q = await con.fetchrow(
            "SELECT cash FROM fantasy_squads WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4 FOR UPDATE",
            srv, me.id, comp, season,
        )
        old = await con.fetch(
            "SELECT player_id, pos, role FROM fantasy_picks WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4",
            srv, me.id, comp, season,
        )
        old_pos = {r["player_id"]: r["pos"] for r in old}
        old_ids = set(old_pos)
        old_paid = {r["player_id"] for r in old if r["role"] != "reserva"}
        rows = await con.fetch(
            """
            SELECT p.id, p.pos, p.team_id, fp.price, ct.team_id IS NOT NULL AS listed FROM fantasy_players p
            JOIN fantasy_prices fp ON fp.player_id = p.id AND fp.comp = $1 AND fp.season = $2
            LEFT JOIN fantasy_comp_teams ct ON ct.team_id = p.team_id AND ct.comp = $1 AND ct.season = $2
            WHERE p.id = ANY($3::bigint[])
            """,
            comp, season, list(new_ids | old_ids),
        )
        info = {r["id"]: r for r in rows}
        # compra nova só de quem está no campeonato agora; quem já era seu pode ficar
        # e quem já era seu mantém a posição da compra
        pos_of = {i: old_pos.get(i) or info[i]["pos"] for i in new_ids if i in info and (info[i]["listed"] or i in old_ids)}
        price = {i: float(r["price"]) for i, r in info.items()}
        try:
            validate(p, pos_of, price)
        except Invalid as e:
            raise err(400, str(e)) from None
        # jogo adiado ou antecipado para fora da rodada: não dá para comprar quem não vai jogar
        playing = await round_teams(comp, season, rnd["numero"])
        if playing is not None:
            out = [i for i in new_ids - old_ids if i in info and info[i]["team_id"] not in playing]
            if out:
                names = ", ".join(r["name"] for r in await con.fetch("SELECT name FROM fantasy_players WHERE id = ANY($1::bigint[])", out))
                raise err(400, f"Sem jogo nesta rodada (adiado ou fora da data): {names}.")
        # o saldo só paga titular e técnico: mandar para o banco devolve o preço, tirar do banco cobra
        cash = round(float(q["cash"]) + cost(old_paid, paid(p), price), 2)
        if cash < 0:
            raise err(400, f"Saldo insuficiente: faltam {abs(cash):.2f}.")
        await con.execute(
            "DELETE FROM fantasy_picks WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4", srv, me.id, comp, season
        )
        role = {**{i: "titular" for i in p.starters}, **{i: "reserva" for i in p.reserves}, p.coach: "tecnico"}
        await con.executemany(
            "INSERT INTO fantasy_picks (server_id, user_id, comp, season, player_id, role, pos) VALUES ($1, $2, $3, $4, $5, $6, $7)",
            [(srv, me.id, comp, season, i, r, pos_of[i]) for i, r in role.items()],
        )
        await con.execute(
            """
            UPDATE fantasy_squads SET cash = $5, formation = $6, captain = $7, name = COALESCE($8, name), luxury = $9, updated_at = now()
            WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4
            """,
            srv, me.id, comp, season, cash, p.formation, p.captain, (body.name or "").strip() or None, p.luxury,
        )
    out = await squad_out(srv, me.id, comp, season)
    out.update({"comp": comp, "season": season, "rodada": rnd, "league": await league_cfg(srv), "formations": list(FORMACOES)})
    return out


# ---------------------------------------------------------------- liga do servidor
async def _member(server_id: int, user_id: int):
    m = await perms_member(server_id, user_id)
    if not m:
        raise err(404, "Servidor não encontrado.")
    return m


@router.get("/servers/{server_id}/fantasy")
async def liga(server_id: str, me: Auth = CurrentUser) -> dict:
    srv = parse_id(server_id)
    m = await _member(srv, me.id)
    comps = [r["comp"] for r in await pool().fetch("SELECT comp FROM fantasy_server_comps WHERE server_id = $1 ORDER BY comp", srv)]
    cfg = await league_cfg(srv)
    return {
        **cfg,
        "comps": [{"code": c, "name": COMPS[c].name} for c in comps if c in COMPS],
        "available": [{"code": c.code, "name": c.name} for c in COMPS.values()],
        "captain_options": list(CAPITAO),
        "can_edit": m.admin,
    }


class LigaIn(BaseModel):
    comps: list[str] | None = Field(default=None, max_length=len(COMPS))
    currency: str | None = Field(default=None, max_length=20)
    prize: str | None = Field(default=None, max_length=500)
    captain_mult: float | None = None
    channel_id: str | None = Field(default=None, max_length=24)  # "" = volta para o padrão


@router.patch("/servers/{server_id}/fantasy")
async def editar_liga(server_id: str, body: LigaIn, me: Auth = CurrentUser) -> dict:
    srv = parse_id(server_id)
    m = await _member(srv, me.id)
    if not m.admin:
        raise err(403, "Só o dono e os admins configuram o Fantasy.")
    if body.captain_mult is not None and body.captain_mult not in CAPITAO:
        raise err(400, "O capitão vale 1,5× ou 2×.")
    if body.comps is not None and any(c.upper() not in COMPS for c in body.comps):
        raise err(400, "Campeonato desconhecido.")
    currency = None if body.currency is None else (" ".join(body.currency.split()) or "moedas")
    prize = None if body.prize is None else body.prize.strip()
    db = pool()
    channel: int | None = None
    if body.channel_id:
        channel = await db.fetchval(
            "SELECT id FROM channels WHERE id = $1 AND server_id = $2 AND type = 'text'", parse_id(body.channel_id), srv
        )
        if channel is None:
            raise err(400, "Escolha um canal de texto deste servidor.")
    async with db.acquire() as con, con.transaction():
        await con.execute("INSERT INTO fantasy_leagues (server_id) VALUES ($1) ON CONFLICT DO NOTHING", srv)
        await con.execute(
            """
            UPDATE fantasy_leagues SET currency = COALESCE($2, currency), prize = COALESCE($3, prize),
                captain_mult = COALESCE($4, captain_mult) WHERE server_id = $1
            """,
            srv, currency, prize, body.captain_mult,
        )
        if body.channel_id is not None:
            await con.execute("UPDATE fantasy_leagues SET channel_id = $2 WHERE server_id = $1", srv, channel)
        if body.comps is not None:
            want = sorted({c.upper() for c in body.comps})
            await con.execute("DELETE FROM fantasy_server_comps WHERE server_id = $1 AND comp <> ALL($2::text[])", srv, want)
            await con.executemany(
                "INSERT INTO fantasy_server_comps (server_id, comp) VALUES ($1, $2) ON CONFLICT DO NOTHING", [(srv, c) for c in want]
            )
    return await liga(server_id, me)


def _visible_round(rnd: dict, asked: int | None) -> int | None:
    """Rodada cujas escalações todo mundo pode ver: a de agora se o mercado já fechou; senão, a anterior."""
    cur, status = rnd["numero"], rnd["status"]
    if cur is None:
        return None
    last_visible = cur if status in ("fechado", "fim") else cur - 1
    if asked is None:
        return last_visible if last_visible >= 1 else None
    return asked if asked <= last_visible else None


@router.get("/servers/{server_id}/fantasy/{comp}/ranking")
async def ranking(server_id: str, comp: str, rodada: int | None = None, me: Auth = CurrentUser) -> dict:
    srv, comp = parse_id(server_id), _comp(comp)
    await _league_member(srv, me.id, comp)
    season = await _season(comp)
    rnd = await round_out(comp)
    shown = _visible_round(rnd, rodada)
    rows = await pool().fetch(
        """
        SELECT u.id, COALESCE(NULLIF(mb.nickname, ''), u.display_name) AS display_name, u.avatar_id, av.animated AS avatar_animated,
               q.name AS team_name, q.cash, q.crest,
               (SELECT COALESCE(sum(fp.price), 0) FROM fantasy_picks k
                  JOIN fantasy_prices fp ON fp.comp = k.comp AND fp.season = k.season AND fp.player_id = k.player_id
                 WHERE (k.server_id, k.user_id, k.comp, k.season) = (q.server_id, q.user_id, q.comp, q.season) AND k.role <> 'reserva') AS value,
               (SELECT COALESCE(sum(points), 0) FROM fantasy_lineups l
                 WHERE (l.server_id, l.user_id, l.comp, l.season) = (q.server_id, q.user_id, q.comp, q.season)) AS total,
               (SELECT count(*) FROM fantasy_lineups l
                 WHERE (l.server_id, l.user_id, l.comp, l.season) = (q.server_id, q.user_id, q.comp, q.season) AND l.points IS NOT NULL) AS rounds,
               (SELECT l.points FROM fantasy_lineups l
                 WHERE (l.server_id, l.user_id, l.comp, l.season) = (q.server_id, q.user_id, q.comp, q.season) AND l.round = $4) AS round_points,
               EXISTS (SELECT 1 FROM fantasy_lineups l
                 WHERE (l.server_id, l.user_id, l.comp, l.season) = (q.server_id, q.user_id, q.comp, q.season) AND l.round = $4) AS played_round
        FROM fantasy_squads q
        JOIN members mb ON mb.server_id = q.server_id AND mb.user_id = q.user_id
        JOIN users u ON u.id = q.user_id
        LEFT JOIN files av ON av.id = u.avatar_id
        WHERE q.server_id = $1 AND q.comp = $2 AND q.season = $3
        """,
        srv, comp, season, shown if shown is not None else -1,
    )
    f = lambda v: None if v is None else round(float(v), 2)  # noqa: E731
    people = [
        {
            "user": {"id": sid(r["id"]), "display_name": r["display_name"], "avatar": media(r["avatar_id"], r["avatar_animated"])},
            "team_name": r["team_name"],
            "crest": crest_of(r["crest"]),
            "total": f(r["total"]),
            "rounds": r["rounds"],
            "round_points": f(r["round_points"]),
            "played_round": r["played_round"],
            "patrimonio": f(float(r["cash"]) + float(r["value"])),
        }
        for r in rows
    ]
    live = shown is not None and shown == rnd["numero"] and rnd["status"] == "fechado"
    if live:
        # rodada rolando: a parcial entra na rodada e no total
        part = await partials(pool(), srv, comp, season, shown)
        for person, r in zip(people, rows):
            res = part.get(r["id"])
            if res is not None:
                person["round_points"] = f(res.total)
                person["total"] = f((person["total"] or 0) + res.total)
    people.sort(key=lambda p: (-(p["total"] or 0), -(p["patrimonio"] or 0)))
    return {"comp": comp, "season": season, "rodada": rnd, "shown_round": shown, "live": live, "league": await league_cfg(srv), "people": people}


@router.get("/servers/{server_id}/fantasy/{comp}/time/{user_id}")
async def time_de(server_id: str, comp: str, user_id: str, rodada: int | None = None, me: Auth = CurrentUser) -> dict:
    """Escalação de alguém numa rodada: dos outros, só depois que o mercado daquela rodada fechou."""
    srv, comp, uid = parse_id(server_id), _comp(comp), parse_id(user_id)
    await _league_member(srv, me.id, comp)
    season = await _season(comp)
    rnd = await round_out(comp)
    shown = rodada if uid == me.id and rodada is not None else _visible_round(rnd, rodada)
    if shown is None:
        raise err(403, "A escalação dos outros aparece quando o mercado fecha.")
    row = await pool().fetchrow(
        "SELECT formation, captain, luxury, picks, points, detail FROM fantasy_lineups WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4 AND round = $5",
        srv, uid, comp, season, shown,
    )
    if not row:
        raise err(404, "Esse time não jogou essa rodada.")
    picks = row["picks"] if isinstance(row["picks"], list) else json.loads(row["picks"])
    detail = row["detail"] if isinstance(row["detail"], list) else json.loads(row["detail"] or "[]")
    points = None if row["points"] is None else round(float(row["points"]), 2)
    live = row["points"] is None and shown == rnd["numero"] and rnd["status"] == "fechado"
    if live:
        res = (await partials(pool(), srv, comp, season, shown)).get(uid)
        if res is not None:
            detail = [asdict(x) for x in res.lines]
            points = res.total
    names = {
        r["id"]: r for r in await pool().fetch(
            "SELECT id, name, pos, team_id FROM fantasy_players WHERE id = ANY($1::bigint[])", [x["id"] for x in picks]
        )
    }
    by_id = {d["player_id"]: d for d in detail}
    bonus_pos = {d["pos"] for d in detail if d.get("bonus")}
    return {
        "round": shown,
        "formation": row["formation"],
        "captain": row["captain"],
        "luxury": row["luxury"],
        "points": points,
        "live": live,
        # bônus de setor que o time ganhou na rodada
        "bonuses": [name for name, pos in (("ataque", "ATA"), ("garcom", "MEI")) if pos in bonus_pos],
        "picks": [
            {
                "id": x["id"], "role": x["role"], "pos": x["pos"],
                "name": names[x["id"]]["name"] if x["id"] in names else "?",
                "team": names[x["id"]]["team_id"] if x["id"] in names else None,
                "points": by_id.get(x["id"], {}).get("points"),
                "from_bench": by_id.get(x["id"], {}).get("from_bench", False),
                "benched": by_id.get(x["id"], {}).get("benched", False),
                # o luxo entrou e tomou a vaga: a braçadeira pode ter ido com ele
                "luxury": by_id.get(x["id"], {}).get("luxury", False),
                "captain": by_id.get(x["id"], {}).get("captain", x["id"] == row["captain"]),
                "bonus": by_id.get(x["id"], {}).get("bonus", 0.0),
            }
            for x in picks
        ],
    }


# ---------------------------------------------------------------- escudo do seu time
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def crest_of(raw) -> dict | None:
    d = raw if isinstance(raw, dict) else json.loads(raw or "{}")
    return d or None


class EscudoIn(BaseModel):
    color: str = Field(max_length=7)
    alt_color: str = Field(max_length=7)
    abbr: str = Field(max_length=3)


@router.put("/servers/{server_id}/fantasy/{comp}/escudo")
async def salvar_escudo(server_id: str, comp: str, body: EscudoIn, me: Auth = CurrentUser) -> dict:
    srv, comp = parse_id(server_id), _comp(comp)
    await _league_member(srv, me.id, comp)
    season = await _season(comp)
    abbr = "".join(ch for ch in body.abbr.upper() if ch.isalnum())[:3]
    if not HEX.match(body.color) or not HEX.match(body.alt_color):
        raise err(400, "Cor inválida.")
    if not abbr:
        raise err(400, "Escreva a sigla do time (até 3 letras).")
    await ensure_squad(srv, me.id, comp, season)
    crest = {"color": body.color.lower(), "alt_color": body.alt_color.lower(), "abbr": abbr}
    await pool().execute(
        "UPDATE fantasy_squads SET crest = $5::jsonb WHERE server_id = $1 AND user_id = $2 AND comp = $3 AND season = $4",
        srv, me.id, comp, season, json.dumps(crest),
    )
    return {"crest": crest}


# ---------------------------------------------------------------- confronto direto
@router.get("/servers/{server_id}/fantasy/{comp}/confrontos")
async def confrontos(server_id: str, comp: str, rodada: int | None = None, me: Auth = CurrentUser) -> dict:
    """Duelos sorteados da rodada (aparecem quando o mercado fecha) e a tabela dos confrontos da temporada."""
    srv, comp = parse_id(server_id), _comp(comp)
    await _league_member(srv, me.id, comp)
    season = await _season(comp)
    rnd = await round_out(comp)
    shown = _visible_round(rnd, rodada)
    db = pool()
    rows = await db.fetch(
        "SELECT user_id, round, points FROM fantasy_lineups WHERE server_id = $1 AND comp = $2 AND season = $3 ORDER BY round",
        srv, comp, season,
    )
    by_round: dict[int, dict[int, float | None]] = {}
    for r in rows:
        by_round.setdefault(r["round"], {})[r["user_id"]] = None if r["points"] is None else float(r["points"])
    done = [
        (pairs_for(list(pts), seed_of(srv, comp, season, n))[0], {u: p or 0.0 for u, p in pts.items()})
        for n, pts in sorted(by_round.items()) if all(p is not None for p in pts.values())
    ]
    table = duel_table(done)
    live = shown is not None and shown == rnd["numero"] and rnd["status"] == "fechado"
    now_pts = dict(by_round.get(shown, {})) if shown is not None else {}
    if live and now_pts:
        for u, res in (await partials(db, srv, comp, season, shown)).items():
            now_pts[u] = res.total
    pairs, bye = pairs_for(list(now_pts), seed_of(srv, comp, season, shown)) if now_pts else ([], None)
    ids = list(set(table) | set(now_pts))
    people = {
        r["id"]: {
            "id": sid(r["id"]), "display_name": r["display_name"], "avatar": media(r["avatar_id"], r["avatar_animated"]),
            "team_name": r["team_name"] or "", "crest": crest_of(r["crest"]),
        }
        for r in await db.fetch(
            """
            SELECT u.id, COALESCE(NULLIF(mb.nickname, ''), u.display_name) AS display_name, u.avatar_id, av.animated AS avatar_animated,
                   q.name AS team_name, q.crest
            FROM users u LEFT JOIN files av ON av.id = u.avatar_id
            LEFT JOIN members mb ON mb.server_id = $1 AND mb.user_id = u.id
            LEFT JOIN fantasy_squads q ON q.server_id = $1 AND q.user_id = u.id AND q.comp = $2 AND q.season = $3
            WHERE u.id = ANY($4::bigint[])
            """,
            srv, comp, season, ids,
        )
    }
    f = lambda v: None if v is None else round(float(v), 2)  # noqa: E731
    order = sorted(table, key=lambda u: (-table[u]["pts"], -table[u]["v"], -table[u]["pro"], u))
    return {
        "round": shown,
        "live": live,
        "pairs": [
            {
                "a": {**people[a], "points": f(now_pts.get(a))},
                "b": {**people[b], "points": f(now_pts.get(b))},
                "result": duel_result(now_pts.get(a), now_pts.get(b)) if (live or all(now_pts.get(x) is not None for x in (a, b))) else None,
            }
            for a, b in pairs if a in people and b in people
        ],
        "bye": people.get(bye) if bye is not None else None,
        "table": [
            {"user": people[u], "v": int(table[u]["v"]), "e": int(table[u]["e"]), "d": int(table[u]["d"]),
             "pts": int(table[u]["pts"]), "pro": f(table[u]["pro"])}
            for u in order if u in people
        ],
    }
