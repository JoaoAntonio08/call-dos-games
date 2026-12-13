"""Pontuação do Fantasy (tabela do plano aprovado, inspirada nos fantasy games de futebol).

Entra a linha do jogador na súmula (fantasy_player_stats) e o placar do jogo; sai o total e os lances
que deram pontos ("scouts"), para a tela mostrar de onde veio cada ponto.
"""

from __future__ import annotations

from dataclasses import dataclass, field

# lance -> pontos
TABELA: dict[str, float] = {
    "G": 8.0,      # gol
    "A": 5.0,      # assistência
    "FD": 1.2,     # finalização defendida (no gol, sem ser gol)
    "FF": 0.8,     # finalização para fora
    "FT": 3.0,     # bola na trave
    "PS": 1.0,     # pênalti sofrido
    "PC": -1.0,    # pênalti cometido
    "PP": -4.0,    # pênalti perdido
    "DP": 7.0,     # defesa de pênalti
    "FS": 0.5,     # falta sofrida
    "DE": 1.3,     # defesa (goleiro)
    "SG": 5.0,     # sem sofrer gol
    "GS": -1.0,    # gol sofrido (goleiro)
    "FC": -0.3,    # falta cometida
    "I": -0.1,     # impedimento
    "CA": -1.0,    # cartão amarelo
    "CV": -3.0,    # cartão vermelho
    "GC": -3.0,    # gol contra
    "DS": 1.0,     # desarme (estimado: os desarmes certos do time divididos por setor)
    "V": 3.0,      # vitória (só para estimar o preço do técnico)
    "E": 1.0,      # empate (idem)
}
# o técnico faz essa fatia da soma dos pontos dos jogadores do clube dele que entraram em campo
COACH_SHARE = 0.10

NOMES: dict[str, str] = {
    "G": "Gol", "A": "Assistência", "FD": "Finalização no gol", "FF": "Finalização para fora", "FT": "Bola na trave",
    "PS": "Pênalti sofrido", "PC": "Pênalti cometido", "PP": "Pênalti perdido", "DP": "Defesa de pênalti",
    "FS": "Falta sofrida", "DE": "Defesa", "SG": "Sem sofrer gol", "GS": "Gol sofrido", "FC": "Falta cometida",
    "I": "Impedimento", "CA": "Cartão amarelo", "CV": "Cartão vermelho", "GC": "Gol contra", "DS": "Desarme (do setor)", "V": "Vitória", "E": "Empate",
}

# desarmes: a ESPN só dá o total do time; vai para cada setor nesta proporção e, dentro dele, pelos minutos
SETOR_DESARME: dict[str, float] = {"DEF": 0.55, "MEI": 0.35, "ATA": 0.10}
SETOR_DE: dict[str, str] = {"ZAG": "DEF", "LAT": "DEF", "MEI": "MEI", "ATA": "ATA"}

SG_MINUTES = 60
SG_POSITIONS = ("GOL", "ZAG", "LAT")
TEC = "TEC"


@dataclass
class Score:
    points: float
    scouts: dict[str, int] = field(default_factory=dict)


def _total(scouts: dict[str, int]) -> float:
    return round(sum(TABELA[k] * n for k, n in scouts.items()), 2)


def split_tackles(lines: list[tuple[int, int, str | None, int]], tackles: dict[int, int]) -> dict[int, float]:
    """Desarmes estimados de cada jogador: (id, time, posição, minutos) + desarmes certos de cada time.

    Cada setor (defesa, meio, ataque) leva sua fatia do total do time, e dentro do setor a divisão é pelos minutos.
    Se um setor do time não tem ninguém em campo, a fatia dele vai para os outros. Goleiro e técnico ficam de fora.
    """
    out: dict[int, float] = {}
    for team, total in tackles.items():
        if not total:
            continue
        by_sector: dict[str, list[tuple[int, int]]] = {}
        for pid, tid, pos, minutes in lines:
            sector = SETOR_DE.get(pos or "")
            if tid == team and sector and minutes > 0:
                by_sector.setdefault(sector, []).append((pid, minutes))
        weight = sum(SETOR_DESARME[s] for s in by_sector)
        for sector, people in by_sector.items():
            share = total * SETOR_DESARME[sector] / weight
            mins = sum(m for _, m in people)
            for pid, m in people:
                out[pid] = round(share * m / mins, 1)
    return out


def score_player(stats: dict[str, int], pos: str | None, minutes: int, conceded: int | None, tackles: float = 0.0) -> Score:
    """Pontos de um jogador num jogo. `conceded` = gols que o time dele levou (None = placar desconhecido).
    `tackles` = desarmes estimados dele (ver split_tackles)."""
    s = lambda k: int(stats.get(k) or 0)  # noqa: E731
    gols, no_gol, trave = s("gols"), s("no_gol"), s("trave")
    scouts = {
        "G": gols,
        "A": s("assistencias"),
        # a ESPN conta o gol como finalização no gol, e a trave como finalização para fora
        "FD": max(0, no_gol - gols),
        "FF": max(0, s("finalizacoes") - no_gol - trave),
        "FT": trave,
        "PS": s("penalti_sofrido"),
        "PC": s("penalti_cometido"),
        "PP": s("penalti_perdido"),
        "DP": s("defesa_penalti"),
        "FS": s("faltas_sofridas"),
        "FC": s("faltas_cometidas"),
        "I": s("impedimentos"),
        # vermelho direto ou segundo amarelo: o amarelo não conta junto
        "CA": s("amarelos") if not s("vermelhos") else 0,
        "CV": s("vermelhos"),
        "GC": s("gols_contra"),
        "DS": round(tackles, 1),
    }
    if pos == "GOL":
        scouts["DE"] = s("defesas")
        scouts["GS"] = s("gols_sofridos")
    if pos in SG_POSITIONS and minutes >= SG_MINUTES and conceded == 0:
        scouts["SG"] = 1
    scouts = {k: n for k, n in scouts.items() if n}
    return Score(_total(scouts), scouts)


def score_coach(club_points: list[float]) -> Score:
    """10% da soma dos pontos de quem jogou pelo clube do técnico no jogo (pode ser negativo, como os jogadores)."""
    return Score(round(sum(club_points) * COACH_SHARE, 2))


def coach_id(team_id: int) -> int:
    """O técnico entra no mercado como um "jogador" com o id do time em negativo (a ESPN não dá o nome dele)."""
    return -abs(team_id)
