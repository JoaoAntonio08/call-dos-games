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
    "V": 3.0,      # técnico: vitória
    "E": 1.0,      # técnico: empate
}

NOMES: dict[str, str] = {
    "G": "Gol", "A": "Assistência", "FD": "Finalização no gol", "FF": "Finalização para fora", "FT": "Bola na trave",
    "PS": "Pênalti sofrido", "PC": "Pênalti cometido", "PP": "Pênalti perdido", "DP": "Defesa de pênalti",
    "FS": "Falta sofrida", "DE": "Defesa", "SG": "Sem sofrer gol", "GS": "Gol sofrido", "FC": "Falta cometida",
    "I": "Impedimento", "CA": "Cartão amarelo", "CV": "Cartão vermelho", "GC": "Gol contra", "V": "Vitória", "E": "Empate",
}

SG_MINUTES = 60
SG_POSITIONS = ("GOL", "ZAG", "LAT")
TEC = "TEC"


@dataclass
class Score:
    points: float
    scouts: dict[str, int] = field(default_factory=dict)


def _total(scouts: dict[str, int]) -> float:
    return round(sum(TABELA[k] * n for k, n in scouts.items()), 2)


def score_player(stats: dict[str, int], pos: str | None, minutes: int, conceded: int | None) -> Score:
    """Pontos de um jogador num jogo. `conceded` = gols que o time dele levou (None = placar desconhecido)."""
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
    }
    if pos == "GOL":
        scouts["DE"] = s("defesas")
        scouts["GS"] = s("gols_sofridos")
    if pos in SG_POSITIONS and minutes >= SG_MINUTES and conceded == 0:
        scouts["SG"] = 1
    scouts = {k: n for k, n in scouts.items() if n}
    return Score(_total(scouts), scouts)


def score_coach(goals_for: int | None, goals_against: int | None) -> Score:
    if goals_for is None or goals_against is None:
        return Score(0.0)
    if goals_for > goals_against:
        scouts = {"V": 1}
    elif goals_for == goals_against:
        scouts = {"E": 1}
    else:
        scouts = {}
    return Score(_total(scouts), scouts)


def coach_id(team_id: int) -> int:
    """O técnico entra no mercado como um "jogador" com o id do time em negativo (a ESPN não dá o nome dele)."""
    return -abs(team_id)
