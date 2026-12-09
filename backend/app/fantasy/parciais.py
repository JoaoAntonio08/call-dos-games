"""Parciais ao vivo: pontos da rodada enquanto os jogos rolam, sem nenhuma chamada a mais.

Jogo com súmula: pontos completos (fantasy_scores). Jogo rolando: gols, cartões e gol contra do placar
ao vivo que o laço já busca (fantasy_matches.live), e o técnico pelo placar parcial.
"""

from __future__ import annotations

import json
import time

from .escalacao import partial_points
from .liga import DEFAULT_MULT, played_in
from .pontos import TABELA, coach_id
from .rodadas import round_matches

LIVE_KIND = {"gol": "G", "amarelo": "CA", "vermelho": "CV", "gol_contra": "GC"}
CACHE_SECONDS = 30.0
_cache: dict[tuple, tuple[float, dict]] = {}


def live_points(events: list[dict]) -> dict[int, float]:
    out: dict[int, float] = {}
    reds = {e.get("player") for e in events if e.get("kind") == "vermelho"}
    for e in events:
        pid, kind = e.get("player"), LIVE_KIND.get(e.get("kind") or "")
        if pid is None or kind is None:
            continue
        if kind == "CA" and pid in reds:
            continue  # o vermelho já conta (segundo amarelo)
        out[int(pid)] = out.get(int(pid), 0.0) + TABELA[kind]
    return out


def coach_live(gf: int | None, ga: int | None) -> float | None:
    if gf is None or ga is None:
        return None
    return TABELA["V"] if gf > ga else TABELA["E"] if gf == ga else 0.0


async def round_state(db, comp: str, season: int, rnd: int) -> dict:
    """Pontos de cada jogador na rodada agora: {"final": {...}, "done": set, "live": {...}}."""
    key = (comp, season, rnd)
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < CACHE_SECONDS:
        return hit[1]
    ms = await round_matches(db, comp, season, rnd)
    ids = [m["id"] for m in ms]
    rows = await db.fetch(
        """
        SELECT m.id, m.scored, m.live_state, m.live, m.home_goals, m.away_goals, hm.team_id AS home, am.team_id AS away
        FROM fantasy_matches m
        LEFT JOIN fantasy_team_map hm ON hm.fd_id = m.home_fd LEFT JOIN fantasy_team_map am ON am.fd_id = m.away_fd
        WHERE m.id = ANY($1::bigint[])
        """,
        ids,
    )
    final = await played_in(db, [r["id"] for r in rows if r["scored"]])
    done_teams: set[int] = set()
    live: dict[int, float] = {}
    live_teams: set[int] = set()
    for r in rows:
        teams = [t for t in (r["home"], r["away"]) if t is not None]
        if r["scored"] or r["live_state"] in ("postponed", "canceled"):
            done_teams.update(teams)
            continue
        if r["live_state"] not in ("in", "post"):
            continue
        live_teams.update(teams)
        events = r["live"] if isinstance(r["live"], list) else json.loads(r["live"] or "[]")
        for pid, pts in live_points(events).items():
            live[pid] = live.get(pid, 0.0) + pts
        for team, gf, ga in ((r["home"], r["home_goals"], r["away_goals"]), (r["away"], r["away_goals"], r["home_goals"])):
            c = coach_live(gf, ga)
            if team is not None and c is not None:
                live[coach_id(team)] = c
    players = await db.fetch(
        "SELECT id, team_id FROM fantasy_players WHERE team_id = ANY($1::bigint[])", list(done_teams | live_teams)
    )
    done = {p["id"] for p in players if p["team_id"] in done_teams} | {coach_id(t) for t in done_teams}
    # em jogo rolando, quem ainda não pontuou fica com 0 (está jogando ou no banco, a súmula dirá)
    for p in players:
        if p["team_id"] in live_teams and p["id"] not in done:
            live.setdefault(p["id"], 0.0)
    out = {"final": final, "done": done, "live": live}
    _cache[key] = (time.monotonic(), out)
    return out


def lineup_partial(lineup: dict, state: dict, mult: float):
    picks = lineup["picks"] if isinstance(lineup["picks"], list) else json.loads(lineup["picks"])
    starters = [(x["id"], x["pos"]) for x in picks if x["role"] == "titular"]
    reserves = [(x["id"], x["pos"]) for x in picks if x["role"] == "reserva"]
    coach = next((x["id"] for x in picks if x["role"] == "tecnico"), None)
    return partial_points(starters, reserves, coach, lineup["captain"], state["final"], state["done"], state["live"], mult)


async def partials(db, server_id: int, comp: str, season: int, rnd: int) -> dict[int, object]:
    """Parcial de cada time do servidor na rodada: user_id -> Resultado."""
    state = await round_state(db, comp, season, rnd)
    rows = await db.fetch(
        """
        SELECT l.user_id, l.captain, l.picks, COALESCE(g.captain_mult, $5) AS mult
        FROM fantasy_lineups l LEFT JOIN fantasy_leagues g ON g.server_id = l.server_id
        WHERE l.server_id = $1 AND l.comp = $2 AND l.season = $3 AND l.round = $4
        """,
        server_id, comp, season, rnd, DEFAULT_MULT,
    )
    return {r["user_id"]: lineup_partial(dict(r), state, float(r["mult"])) for r in rows}
