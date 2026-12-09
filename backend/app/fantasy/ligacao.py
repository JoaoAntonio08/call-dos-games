"""Casa o jogo do football-data.org com o mesmo jogo na ESPN.

As duas fontes chamam os times de jeitos diferentes ("CA Mineiro" x "Atlético-MG"), mas o horário do
jogo é o mesmo. Então: primeiro o horário (até 2 h de diferença), depois a parecença dos nomes, e o
que já foi casado uma vez (time do football-data -> time da ESPN) vale para sempre.
"""

from __future__ import annotations

import difflib
import re
from datetime import timedelta

from .fontes import EspnEvent, EspnTeam, FdMatch, FdTeam, plain

WINDOW = timedelta(hours=2)
# palavras que só atrapalham a comparação de nomes de clubes
_NOISE = {
    "fc", "cf", "sc", "ec", "cr", "se", "ca", "ac", "afc", "cd", "ud", "sd", "rc", "rcd", "ssc", "as", "us", "vfb", "vfl", "tsg", "sv", "fsv",
    "club", "clube", "de", "do", "da", "dos", "das", "del", "la", "le", "the", "futebol", "football", "calcio", "esporte", "esportes",
    "regatas", "sport", "sporting", "associacao", "atletica", "1899", "1900", "1904", "1909", "04", "05",
}


def _tokens(name: str) -> list[str]:
    return [w for w in re.split(r"[^a-z0-9]+", plain(name)) if w and w not in _NOISE]


def name_score(fd: FdTeam, espn: EspnTeam) -> float:
    """0 a 1: o quanto os nomes parecem o mesmo clube."""
    best = 0.0
    for a in {fd.name, fd.short, fd.tla}:
        for b in {espn.name, espn.short, espn.abbr}:
            if not a or not b:
                continue
            if plain(a) == plain(b):
                return 1.0
            ta, tb = _tokens(a), _tokens(b)
            if ta and tb:
                inter = len(set(ta) & set(tb)) / min(len(set(ta)), len(set(tb)))
                ratio = difflib.SequenceMatcher(None, " ".join(ta), " ".join(tb)).ratio()
                best = max(best, inter * 0.6 + ratio * 0.4)
    return best


def link(fd_matches: list[FdMatch], events: list[EspnEvent], team_map: dict[int, int]) -> tuple[dict[int, int], dict[int, int]]:
    """Devolve (jogo football-data -> evento ESPN) e os times casados agora (time football-data -> time ESPN)."""
    pairs: dict[int, int] = {}
    learned: dict[int, int] = {}
    used: set[int] = set()
    known = dict(team_map)
    for m in sorted(fd_matches, key=lambda x: x.kickoff):
        candidates = [e for e in events if e.id not in used and abs(e.kickoff - m.kickoff) <= WINDOW]
        if not candidates:
            continue

        def score(e: EspnEvent) -> float:
            s = 0.0
            for fd, side in ((m.home, e.home.team), (m.away, e.away.team)):
                if known.get(fd.id) == side.id:
                    s += 2.0  # time já casado antes: certeza
                elif fd.id in known:
                    s -= 2.0  # já casado com outro time: não é este jogo
                else:
                    s += name_score(fd, side)
            # mesmo horário exato ajuda a desempatar
            return s - abs((e.kickoff - m.kickoff).total_seconds()) / 36000

        best = max(candidates, key=score)
        # sem nenhum time conhecido e nomes nada parecidos: melhor não casar do que casar errado
        if score(best) < 0.9 and not (len(candidates) == 1 and score(best) > 0.4):
            continue
        pairs[m.id] = best.id
        used.add(best.id)
        for fd, side in ((m.home, best.home.team), (m.away, best.away.team)):
            if fd.id not in known:
                known[fd.id] = side.id
                learned[fd.id] = side.id
    return pairs, learned
