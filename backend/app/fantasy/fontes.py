"""Leitura das duas fontes do Fantasy.

football-data.org (oficial, chave grátis): a tabela da temporada, com o número da rodada.
ESPN (o JSON público que o site espn.com usa, sem chave): times, elencos, placar do dia e o resumo de
cada jogo (os dois times numa chamada só, com a narração lance a lance).

As funções parse_* são puras (recebem o JSON e devolvem dados nossos) para dar para testar com respostas
salvas, sem internet. As buscas de verdade ficam em fetch_* e passam pelo orçamento de chamadas.
"""

from __future__ import annotations

import asyncio
import re
import time
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

FD_BASE = "https://api.football-data.org/v4"
ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer"
USER_AGENT = "CallDosGames-Fantasy/1.0 (+https://github.com/JoaoAntonio08/call-dos-games)"
TIMEOUT = httpx.Timeout(20.0, connect=10.0)
BUSY_STATUS = (429, 503)
RETRY_AFTER_MAX = 6 * 3600  # nunca espera mais que 6 h, diga a fonte o que disser


class SourceBusy(Exception):
    """A fonte pediu para voltar depois (429/503). retry_after em segundos, se ela disse quanto."""

    def __init__(self, status: int, retry_after: float | None) -> None:
        super().__init__(f"HTTP {status}")
        self.status = status
        self.retry_after = retry_after


def retry_after(value: str | None, now: datetime | None = None) -> float | None:
    """Lê o cabeçalho Retry-After: segundos ("120") ou data HTTP ("Wed, 21 Oct 2026 07:28:00 GMT")."""
    if not value:
        return None
    value = value.strip()
    if value.isascii() and value.isdigit():
        return float(min(int(value), RETRY_AFTER_MAX))
    from email.utils import parsedate_to_datetime  # noqa: PLC0415

    try:
        at = parsedate_to_datetime(value)
    except (TypeError, ValueError, IndexError):
        return None
    if at.tzinfo is None:
        at = at.replace(tzinfo=timezone.utc)
    secs = (at - (now or datetime.now(timezone.utc))).total_seconds()
    return float(min(max(secs, 0.0), RETRY_AFTER_MAX))


def check(r: httpx.Response) -> None:
    if r.status_code in BUSY_STATUS:
        raise SourceBusy(r.status_code, retry_after(r.headers.get("Retry-After")))
    r.raise_for_status()


def plain(s: str) -> str:
    """Sem acento e minúsculo, para comparar nomes ("São Paulo" == "sao paulo")."""
    return "".join(c for c in unicodedata.normalize("NFD", s or "") if unicodedata.category(c) != "Mn").lower().strip()


def parse_time(s: str | None) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc)
    except ValueError:
        return None


# ------------------------------------------------------------------ football-data.org
@dataclass
class FdTeam:
    id: int
    name: str
    short: str = ""
    tla: str = ""


@dataclass
class FdMatch:
    id: int
    season: int
    round: int | None
    stage: str
    kickoff: datetime
    status: str  # SCHEDULED, TIMED, IN_PLAY, PAUSED, FINISHED, POSTPONED, SUSPENDED, CANCELLED
    home: FdTeam
    away: FdTeam
    home_goals: int | None = None
    away_goals: int | None = None


def _fd_team(t: dict[str, Any] | None) -> FdTeam:
    t = t or {}
    return FdTeam(int(t.get("id") or 0), str(t.get("name") or ""), str(t.get("shortName") or ""), str(t.get("tla") or ""))


def parse_fd_matches(data: dict[str, Any]) -> list[FdMatch]:
    out: list[FdMatch] = []
    for m in data.get("matches") or []:
        kickoff = parse_time(m.get("utcDate"))
        home, away = _fd_team(m.get("homeTeam")), _fd_team(m.get("awayTeam"))
        # jogo de mata-mata ainda sem time definido: entra quando os times saírem
        if not kickoff or not m.get("id") or not home.id or not away.id:
            continue
        start = str((m.get("season") or {}).get("startDate") or "")[:4]
        full = (m.get("score") or {}).get("fullTime") or {}
        out.append(
            FdMatch(
                id=int(m["id"]),
                season=int(start) if start.isdigit() else kickoff.year,
                round=int(m["matchday"]) if m.get("matchday") is not None else None,
                stage=str(m.get("stage") or ""),
                kickoff=kickoff,
                status=str(m.get("status") or "SCHEDULED"),
                home=home,
                away=away,
                home_goals=full.get("home"),
                away_goals=full.get("away"),
            )
        )
    return out


# ------------------------------------------------------------------ ESPN: times e elencos
@dataclass
class EspnTeam:
    id: int
    name: str
    short: str = ""
    abbr: str = ""
    color: str = ""
    alt_color: str = ""


def _hex(c: Any) -> str:
    c = str(c or "").strip().lstrip("#")
    return f"#{c.lower()}" if re.fullmatch(r"[0-9a-fA-F]{6}", c) else ""


def _espn_team(t: dict[str, Any]) -> EspnTeam:
    return EspnTeam(
        id=int(t["id"]),
        name=str(t.get("displayName") or t.get("name") or ""),
        short=str(t.get("shortDisplayName") or ""),
        abbr=str(t.get("abbreviation") or ""),
        color=_hex(t.get("color")),
        alt_color=_hex(t.get("alternateColor")),
    )


def parse_espn_teams(data: dict[str, Any]) -> list[EspnTeam]:
    out = []
    for sport in data.get("sports") or []:
        for league in sport.get("leagues") or []:
            for item in league.get("teams") or []:
                t = item.get("team") or {}
                if t.get("id"):
                    out.append(_espn_team(t))
    return out


# Posição detalhada (no jogo) ou genérica (no elenco) -> posição do Fantasy
_POS = {
    "G": "GOL", "GK": "GOL",
    "CD": "ZAG", "CD-L": "ZAG", "CD-R": "ZAG", "CB": "ZAG", "SW": "ZAG",
    "LB": "LAT", "RB": "LAT", "LWB": "LAT", "RWB": "LAT",
    "DM": "MEI", "CM": "MEI", "CM-L": "MEI", "CM-R": "MEI", "AM": "MEI", "AM-L": "MEI", "AM-R": "MEI", "LM": "MEI", "RM": "MEI", "M": "MEI",
    "F": "ATA", "CF": "ATA", "CF-L": "ATA", "CF-R": "ATA", "LF": "ATA", "RF": "ATA", "LW": "ATA", "RW": "ATA", "ST": "ATA",
}
# no elenco a ESPN só diz G/D/M/F; "D" vira zagueiro até o jogador aparecer jogando de lateral
_GENERIC = {"G": "GOL", "D": "ZAG", "M": "MEI", "F": "ATA"}


def position_of(abbr: str | None, generic: bool = False) -> str | None:
    a = (abbr or "").upper().strip()
    if generic:
        return _GENERIC.get(a) or _POS.get(a)
    return _POS.get(a)


@dataclass
class EspnPlayer:
    id: int
    name: str
    pos: str | None
    team_id: int
    # números da temporada no campeonato (vêm de graça no elenco): appearances, totalGoals, saves...
    season: dict[str, float] = field(default_factory=dict)


def _season_stats(a: dict[str, Any]) -> dict[str, float]:
    out: dict[str, float] = {}
    for cat in (((a.get("statistics") or {}).get("splits") or {}).get("categories") or []):
        for s in cat.get("stats") or []:
            v = s.get("value")
            if s.get("name") and isinstance(v, (int, float)) and v >= 0:
                out[str(s["name"])] = float(v)
    return out


def parse_espn_roster(data: dict[str, Any], team_id: int) -> list[EspnPlayer]:
    out = []
    for a in data.get("athletes") or []:
        if not a.get("id"):
            continue
        pos = position_of((a.get("position") or {}).get("abbreviation"), generic=True)
        out.append(EspnPlayer(int(a["id"]), str(a.get("displayName") or a.get("fullName") or ""), pos, team_id, _season_stats(a)))
    return out


# ------------------------------------------------------------------ ESPN: placar do dia
@dataclass
class LiveEvent:
    kind: str  # gol | gol_contra | amarelo | vermelho
    player_id: int | None
    team_id: int | None
    minute: int
    penalty: bool = False


@dataclass
class EspnSide:
    team: EspnTeam
    score: int | None


@dataclass
class EspnEvent:
    id: int
    kickoff: datetime
    state: str  # pre | in | post | postponed | canceled
    home: EspnSide
    away: EspnSide
    events: list[LiveEvent] = field(default_factory=list)
    clock: str = ""  # relógio do jogo rolando ("67'", "45'+2'", "Intervalo")


def _clock(status: dict[str, Any], state: str) -> str:
    if state != "in":
        return ""
    t = (status or {}).get("type") or {}
    if "HALFTIME" in str(t.get("name") or "").upper():
        return "Intervalo"
    return str((status or {}).get("displayClock") or t.get("shortDetail") or "")[:12]


def _state(status: dict[str, Any]) -> str:
    t = (status or {}).get("type") or {}
    name = str(t.get("name") or "").upper()
    if "POSTPONED" in name:
        return "postponed"
    if "CANCELED" in name or "CANCELLED" in name or "ABANDONED" in name:
        return "canceled"
    state = str(t.get("state") or "")
    if state in ("pre", "in", "post"):
        return state
    return "post" if t.get("completed") else "pre"


def _int(v: Any) -> int | None:
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def parse_espn_scoreboard(data: dict[str, Any]) -> list[EspnEvent]:
    out = []
    for e in data.get("events") or []:
        comp = (e.get("competitions") or [{}])[0]
        sides: dict[str, EspnSide] = {}
        for c in comp.get("competitors") or []:
            if c.get("team", {}).get("id"):
                sides[c.get("homeAway") or ""] = EspnSide(_espn_team(c["team"]), _int(c.get("score")))
        kickoff = parse_time(e.get("date"))
        if "home" not in sides or "away" not in sides or not kickoff:
            continue
        events = []
        for d in comp.get("details") or []:
            who = (d.get("athletesInvolved") or [{}])[0]
            pid = _int(who.get("id"))
            team = _int((d.get("team") or {}).get("id"))
            minute = int(((d.get("clock") or {}).get("value") or 0) // 60)
            if d.get("ownGoal"):
                events.append(LiveEvent("gol_contra", pid, team, minute))
            elif d.get("scoringPlay"):
                events.append(LiveEvent("gol", pid, team, minute, penalty=bool(d.get("penaltyKick"))))
            elif d.get("redCard"):
                events.append(LiveEvent("vermelho", pid, team, minute))
            elif d.get("yellowCard"):
                events.append(LiveEvent("amarelo", pid, team, minute))
        status = e.get("status") or comp.get("status") or {}
        state = _state(status)
        out.append(EspnEvent(int(e["id"]), kickoff, state, sides["home"], sides["away"], events, _clock(status, state)))
    return out


# ------------------------------------------------------------------ ESPN: resumo do jogo (súmula)
# Números por jogador que a ESPN dá (nomes dela) -> nossos
_STAT = {
    "totalGoals": "gols",
    "goalAssists": "assistencias",
    "totalShots": "finalizacoes",
    "shotsOnTarget": "no_gol",
    "foulsCommitted": "faltas_cometidas",
    "foulsSuffered": "faltas_sofridas",
    "offsides": "impedimentos",
    "yellowCards": "amarelos",
    "redCards": "vermelhos",
    "ownGoals": "gols_contra",
    "saves": "defesas",
    "goalsConceded": "gols_sofridos",
}
# o que só sai da narração
NARRATION_KEYS = ("trave", "penalti_sofrido", "penalti_cometido", "penalti_perdido", "defesa_penalti")
FULL_MATCH = 90


@dataclass
class PlayerLine:
    id: int
    name: str
    team_id: int
    started: bool
    pos: str | None
    minutes: int = 0
    played: bool = False
    stats: dict[str, int] = field(default_factory=dict)


@dataclass
class MatchSheet:
    event_id: int
    state: str
    home_team: int
    away_team: int
    home_goals: int | None
    away_goals: int | None
    players: dict[int, PlayerLine]
    tackles: dict[int, int] = field(default_factory=dict)  # desarmes certos de cada time (a ESPN não dá por jogador)


def _team_names(data: dict[str, Any]) -> dict[str, int]:
    """Nome do time (sem acento) -> id, para ler a narração ("Fulano (Bahia) hits the bar")."""
    out: dict[str, int] = {}
    for c in ((data.get("header") or {}).get("competitions") or [{}])[0].get("competitors") or []:
        t = c.get("team") or {}
        if t.get("id"):
            for k in ("displayName", "shortDisplayName", "name", "location"):
                if t.get(k):
                    out[plain(t[k])] = int(t["id"])
    return out


_RX = [
    ("penalti_cometido", re.compile(r"^Penalty conceded by (?P<who>.+?) \((?P<team>[^)]+)\)")),
    ("penalti_sofrido", re.compile(r"^Penalty (?P<team>[^.]+)\. (?P<who>.+?) draws a foul in the penalty area")),
    ("trave", re.compile(r"^(?P<who>.+?) \((?P<team>[^)]+)\) hits the (?:left post|right post|bar|post|crossbar)")),
    ("penalti_defendido", re.compile(r"^Penalty saved! (?P<who>.+?) \((?P<team>[^)]+)\) fails to capitalise")),
    ("penalti_perdido", re.compile(r"^Penalty missed! (?:Bad penalty by |Still \d+-\d+\. )?(?P<who>.+?) \((?P<team>[^)]+)\)")),
]


def parse_narration(lines: list[str]) -> list[tuple[str, str, str]]:
    """Lances da narração que viram pontos: (tipo, nome do jogador, nome do time)."""
    out = []
    for text in lines:
        t = (text or "").strip()
        for kind, rx in _RX:
            m = rx.match(t)
            if m:
                out.append((kind, m.group("who").strip(), m.group("team").strip()))
                break
    return out


def parse_espn_summary(data: dict[str, Any]) -> MatchSheet | None:
    header = ((data.get("header") or {}).get("competitions") or [{}])[0]
    sides = {c.get("homeAway"): c for c in header.get("competitors") or []}
    if "home" not in sides or "away" not in sides:
        return None
    home_id, away_id = int(sides["home"]["team"]["id"]), int(sides["away"]["team"]["id"])
    players: dict[int, PlayerLine] = {}
    for roster in data.get("rosters") or []:
        team_id = _int((roster.get("team") or {}).get("id"))
        for p in roster.get("roster") or []:
            a = p.get("athlete") or {}
            pid = _int(a.get("id"))
            if pid is None or team_id is None:
                continue
            raw = {s.get("name"): _int(s.get("value")) or 0 for s in p.get("stats") or []}
            stats = {ours: raw.get(theirs, 0) for theirs, ours in _STAT.items()}
            for k in NARRATION_KEYS:
                stats[k] = 0
            started = bool(p.get("starter"))
            line = PlayerLine(pid, str(a.get("displayName") or ""), team_id, started, position_of((p.get("position") or {}).get("abbreviation")), stats=stats)
            # entrou em campo? titular sempre; do banco só se "appearances"/"subIns" disser
            line.minutes = FULL_MATCH if started else 0
            line.played = bool(started or raw.get("subIns") or raw.get("appearances"))
            players[pid] = line

    # minutos: substituições e expulsões da lista de eventos
    came_in: dict[int, int] = {}
    for ev in data.get("keyEvents") or []:
        kind = ((ev.get("type") or {}).get("text") or "").lower()
        minute = int(((ev.get("clock") or {}).get("value") or 0) // 60)
        parts = [_int((x.get("athlete") or {}).get("id")) for x in ev.get("participants") or []]
        if kind == "substitution" and len(parts) >= 2:
            pin, pout = parts[0], parts[1]
            if pin in players:
                came_in[pin] = minute
                players[pin].minutes = max(1, FULL_MATCH - minute)  # entrou nos acréscimos: conta 1
                players[pin].played = True
            if pout in players:
                start = came_in.get(pout, 0)
                players[pout].minutes = max(0, min(FULL_MATCH, minute) - start)
        elif kind == "red card" and parts and parts[0] in players:
            p = players[parts[0]]
            start = came_in.get(p.id, 0)
            p.minutes = max(0, min(FULL_MATCH, minute) - start)

    # narração: trave, pênalti sofrido/cometido/perdido/defendido
    by_name: dict[tuple[str, int], int] = {(plain(p.name), p.team_id): p.id for p in players.values()}
    teams = _team_names(data)
    lines = [str(c.get("text") or "") for c in data.get("commentary") or []]
    for kind, who, team in parse_narration(lines):
        tid = teams.get(plain(team))
        pid = by_name.get((plain(who), tid)) if tid else None
        if pid is None:  # nome com variação: tenta só pelo nome, se for único
            same = [p.id for p in players.values() if plain(p.name) == plain(who)]
            pid = same[0] if len(same) == 1 else None
        if pid is None:
            continue
        if kind == "penalti_defendido":
            players[pid].stats["penalti_perdido"] += 1
            keeper = _keeper_against(players, players[pid].team_id)
            if keeper is not None:
                players[keeper].stats["defesa_penalti"] += 1
        else:
            players[pid].stats[kind] += 1

    tackles: dict[int, int] = {}
    for t in (data.get("boxscore") or {}).get("teams") or []:
        tid = _int((t.get("team") or {}).get("id"))
        st = {s.get("name"): s for s in t.get("statistics") or []}
        if tid is not None and "effectiveTackles" in st:
            v = st["effectiveTackles"]
            n = _int(v.get("value")) if v.get("value") is not None else _int(v.get("displayValue"))
            tackles[tid] = n or 0

    comp_status = header.get("status") or {}
    return MatchSheet(
        event_id=int(header.get("id") or (data.get("header") or {}).get("id") or 0),
        state=_state(comp_status),
        home_team=home_id,
        away_team=away_id,
        home_goals=_int(sides["home"].get("score")),
        away_goals=_int(sides["away"].get("score")),
        players=players,
        tackles=tackles,
    )


def _keeper_against(players: dict[int, PlayerLine], shooter_team: int) -> int | None:
    """O goleiro do outro time que mais jogou (quem estava no gol no pênalti, na prática)."""
    keepers = [p for p in players.values() if p.team_id != shooter_team and p.pos == "GOL" and p.minutes > 0]
    keepers.sort(key=lambda p: p.minutes, reverse=True)
    return keepers[0].id if keepers else None


# ------------------------------------------------------------------ buscas de verdade
class FootballData:
    """Cliente do football-data.org: no plano grátis, no máximo 10 chamadas por minuto."""

    GAP = 6.5  # segundos entre chamadas

    def __init__(self, token: str, client: httpx.AsyncClient | None = None) -> None:
        self.token = token
        self.client = client
        self._lock = asyncio.Lock()
        self._last = 0.0

    async def get(self, path: str) -> dict[str, Any]:
        async with self._lock:
            wait = self.GAP - (time.monotonic() - self._last)
            if wait > 0:
                await asyncio.sleep(wait)
            self._last = time.monotonic()
            client = self.client or httpx.AsyncClient(timeout=TIMEOUT)
            try:
                r = await client.get(f"{FD_BASE}{path}", headers={"X-Auth-Token": self.token, "User-Agent": USER_AGENT})
                check(r)
                return r.json()
            finally:
                if self.client is None:
                    await client.aclose()

    async def season_matches(self, code: str) -> list[FdMatch]:
        """A temporada atual inteira do campeonato numa chamada só."""
        return parse_fd_matches(await self.get(f"/competitions/{code}/matches"))


class Espn:
    """Cliente do JSON público da ESPN. Quem chama confere o orçamento antes (orcamento.Budget)."""

    def __init__(self, client: httpx.AsyncClient | None = None) -> None:
        self.client = client

    async def get(self, path: str, params: dict[str, str] | None = None) -> dict[str, Any]:
        client = self.client or httpx.AsyncClient(timeout=TIMEOUT)
        try:
            r = await client.get(f"{ESPN_BASE}/{path}", params=params, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            check(r)
            return r.json()
        finally:
            if self.client is None:
                await client.aclose()

    async def teams(self, league: str) -> list[EspnTeam]:
        return parse_espn_teams(await self.get(f"{league}/teams"))

    async def roster(self, league: str, team_id: int) -> list[EspnPlayer]:
        return parse_espn_roster(await self.get(f"{league}/teams/{team_id}/roster"), team_id)

    async def scoreboard(self, league: str, day: str) -> list[EspnEvent]:
        """Todos os jogos do dia (AAAAMMDD, no fuso da ESPN) numa chamada só."""
        return parse_espn_scoreboard(await self.get(f"{league}/scoreboard", {"dates": day}))

    async def summary(self, league: str, event_id: int) -> MatchSheet | None:
        """Os dois times de um jogo numa chamada só."""
        return parse_espn_summary(await self.get(f"{league}/summary", {"event": str(event_id)}))


# A ESPN agrupa os jogos pelo dia no horário da costa leste dos EUA
ESPN_TZ = timezone(timedelta(hours=-5))


def espn_day(kickoff: datetime) -> str:
    return kickoff.astimezone(ESPN_TZ).strftime("%Y%m%d")
