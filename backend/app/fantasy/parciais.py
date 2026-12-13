"""Parciais ao vivo: pontos da rodada enquanto os jogos rolam.

Jogo terminado e pontuado: pontos completos (fantasy_scores).
Jogo rolando com súmula ao vivo (a coleta lê a cada ~20 min): pontos completos até ali, com desarmes do setor e
"sem sofrer gol" provisório de quem está em campo. O placar ao vivo é mais novo que a súmula: gol ou cartão que
já está no placar e ainda não na súmula soma por cima (só a diferença, para não contar duas vezes).
Jogo rolando ainda sem súmula: gols, cartões e gol contra do placar ao vivo (fantasy_matches.live).
O técnico pontua pelo placar parcial.
"""

from __future__ import annotations

import json
import time

from .escalacao import partial_points
from .liga import DEFAULT_MULT, goals_assists, played_in
from .pontos import TABELA, coach_id, score_coach, score_player, split_tackles
from .rodadas import round_matches, team_tackles
LIVE_KIND = {"gol": "G", "amarelo": "CA", "vermelho": "CV", "gol_contra": "GC"}
CACHE_SECONDS = 30.0
_cache: dict[tuple, tuple[float, dict]] = {}


def live_counts(events: list[dict]) -> dict[int, dict[str, int]]:
    """Quantos gols, cartões e gols contra cada jogador tem no placar ao vivo."""
    out: dict[int, dict[str, int]] = {}
    reds = {e.get("player") for e in events if e.get("kind") == "vermelho"}
    for e in events:
        pid, kind = e.get("player"), LIVE_KIND.get(e.get("kind") or "")
        if pid is None or kind is None:
            continue
        if kind == "CA" and pid in reds:
            continue  # o vermelho já conta (segundo amarelo)
        c = out.setdefault(int(pid), {})
        c[kind] = c.get(kind, 0) + 1
    return out


def live_points(events: list[dict]) -> dict[int, float]:
    return {pid: sum(TABELA[k] * n for k, n in c.items()) for pid, c in live_counts(events).items()}


def reconcile(sheet: dict[int, dict], events: list[dict], live: dict[int, float], goals: dict[int, int]) -> None:
    """Soma o que o placar ao vivo já tem e a súmula (mais velha) ainda não: só a diferença de cada scout."""
    for pid, counts in live_counts(events).items():
        have = sheet.get(pid, {})
        if counts.get("CV") and not have.get("CV") and have.get("CA"):
            # segundo amarelo depois da súmula: o vermelho entra e o amarelo que a súmula contou sai
            live[pid] = live.get(pid, 0.0) - TABELA["CA"] * int(have["CA"])
        for kind, n in counts.items():
            extra = n - int(have.get(kind, 0) or 0)
            if extra <= 0:
                continue
            live[pid] = live.get(pid, 0.0) + TABELA[kind] * extra
            if kind == "G":
                goals[pid] = goals.get(pid, 0) + extra


def coach_live(team_points: list[float]) -> float:
    """Técnico na parcial: 10% do que o clube dele está fazendo agora."""
    return score_coach(team_points).points


async def round_state(db, comp: str, season: int, rnd: int) -> dict:
    """Pontos de cada jogador na rodada agora: final, done (súmula final), live, goals, assists."""
    key = (comp, season, rnd)
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < CACHE_SECONDS:
        return hit[1]
    ms = await round_matches(db, comp, season, rnd)
    ids = [m["id"] for m in ms]
    rows = await db.fetch(
        """
        SELECT m.id, m.scored, m.live_state, m.live, m.home_goals, m.away_goals, m.tackles, m.sheet_at,
               hm.team_id AS home, am.team_id AS away
        FROM fantasy_matches m
        LEFT JOIN fantasy_team_map hm ON hm.fd_id = m.home_fd LEFT JOIN fantasy_team_map am ON am.fd_id = m.away_fd
        WHERE m.id = ANY($1::bigint[])
        """,
        ids,
    )
    scored = [r["id"] for r in rows if r["scored"]]
    final = await played_in(db, scored)
    goals, assists = await goals_assists(db, scored)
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
        if r["sheet_at"] is not None:
            sheet = await _from_sheet(db, r, live, goals, assists)
            reconcile(sheet, events, live, goals)
        else:
            for pid, pts in live_points(events).items():
                live[pid] = live.get(pid, 0.0) + pts
            for e in events:
                if e.get("kind") == "gol" and e.get("player") is not None:
                    goals[int(e["player"])] = goals.get(int(e["player"]), 0) + 1
    players = await db.fetch(
        "SELECT id, team_id FROM fantasy_players WHERE team_id = ANY($1::bigint[])", list(done_teams | live_teams)
    )
    done = {p["id"] for p in players if p["team_id"] in done_teams} | {coach_id(t) for t in done_teams}
    # em jogo rolando, quem ainda não pontuou fica com 0 (está jogando ou no banco, a súmula dirá)
    for p in players:
        if p["team_id"] in live_teams and p["id"] not in done:
            live.setdefault(p["id"], 0.0)
    # técnico de time em jogo: 10% do que os jogadores do clube fizeram até agora
    for team in live_teams - done_teams:
        live[coach_id(team)] = coach_live([live[p["id"]] for p in players if p["team_id"] == team and p["id"] in live])
    out = {"final": final, "done": done, "live": live, "goals": goals, "assists": assists}
    _cache[key] = (time.monotonic(), out)
    return out


async def _from_sheet(db, m, live: dict[int, float], goals: dict[int, int], assists: dict[int, int]) -> dict[int, dict]:
    """Pontos até agora de um jogo rolando, pela última súmula ao vivo. Devolve os scouts de cada um na súmula."""
    lines = await db.fetch(
        """
        SELECT s.player_id, s.team_id, s.minutes, COALESCE(s.pos, p.pos) AS pos, s.stats
        FROM fantasy_player_stats s JOIN fantasy_players p ON p.id = s.player_id WHERE s.match_id = $1
        """,
        m["id"],
    )
    ds = split_tackles([(x["player_id"], x["team_id"], x["pos"], x["minutes"]) for x in lines], team_tackles(m["tackles"]))
    scouts: dict[int, dict] = {}
    for x in lines:
        stats = x["stats"] if isinstance(x["stats"], dict) else json.loads(x["stats"] or "{}")
        conceded = m["away_goals"] if x["team_id"] == m["home"] else m["home_goals"]
        # "sem sofrer gol" provisório: na súmula ao vivo quem segue em campo aparece com o jogo inteiro
        sc = score_player(stats, x["pos"], x["minutes"], conceded, ds.get(x["player_id"], 0.0))
        live[x["player_id"]] = live.get(x["player_id"], 0.0) + sc.points
        if sc.scouts.get("G"):
            goals[x["player_id"]] = goals.get(x["player_id"], 0) + int(sc.scouts["G"])
        if sc.scouts.get("A"):
            assists[x["player_id"]] = assists.get(x["player_id"], 0) + int(sc.scouts["A"])
        scouts[x["player_id"]] = sc.scouts
    return scouts


def lineup_partial(lineup: dict, state: dict, mult: float):
    picks = lineup["picks"] if isinstance(lineup["picks"], list) else json.loads(lineup["picks"])
    starters = [(x["id"], x["pos"]) for x in picks if x["role"] == "titular"]
    reserves = [(x["id"], x["pos"]) for x in picks if x["role"] == "reserva"]
    coach = next((x["id"] for x in picks if x["role"] == "tecnico"), None)
    return partial_points(starters, reserves, coach, lineup["captain"], state["final"], state["done"], state["live"], mult,
                          state["goals"], state["assists"], luxury=lineup.get("luxury"))


async def partials(db, server_id: int, comp: str, season: int, rnd: int) -> dict[int, object]:
    """Parcial de cada time do servidor na rodada: user_id -> Resultado."""
    state = await round_state(db, comp, season, rnd)
    rows = await db.fetch(
        """
        SELECT l.user_id, l.captain, l.luxury, l.picks, COALESCE(g.captain_mult, $5) AS mult
        FROM fantasy_lineups l LEFT JOIN fantasy_leagues g ON g.server_id = l.server_id
        WHERE l.server_id = $1 AND l.comp = $2 AND l.season = $3 AND l.round = $4
        """,
        server_id, comp, season, rnd, DEFAULT_MULT,
    )
    return {r["user_id"]: lineup_partial(dict(r), state, float(r["mult"])) for r in rows}
