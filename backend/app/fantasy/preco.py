"""Preço dinâmico do Fantasy.

Depois de cada rodada: variação = K × (pontos − mínimo para valorizar), com teto de alta e de baixa.
O "mínimo para valorizar" cresce com o preço: jogador caro precisa pontuar mais para subir.
Quem não jogou não muda. Preço mínimo 1.
"""

from __future__ import annotations

import math

from .pontos import TABELA

K = 0.35
MV_FACTOR = 0.45  # mínimo para valorizar = 45% do preço
MIN_PRICE = 1.0
MAX_PRICE = 40.0
UP_CAP = 0.30     # sobe no máximo 30% do preço (ou 2, o que for maior)
DOWN_CAP = 0.25   # cai no máximo 25% do preço (ou 2, o que for maior)

# preço de quem aparece sem histórico: o mínimo para valorizar fica perto da média da posição
# (medido em 23 jogos do Brasileirão 2026: GOL 4,4  ZAG 1,8  LAT 2,8  MEI 2,3  ATA 5,3; técnico ~1,4)
# com 100 de saldo sobra espaço para alguns caros.
# Os desarmes por setor somam em média ~1,1 (defesa), ~0,9 (meio) e ~0,3 (ataque) por jogo: entram no preço.
DEFAULT_PRICE: dict[str, float] = {"GOL": 9.0, "ZAG": 5.5, "LAT": 7.5, "MEI": 6.0, "ATA": 11.5, "TEC": 4.0}
MIN_GAMES_FOR_HISTORY = 5


def minimum_to_rise(price: float) -> float:
    return round(price * MV_FACTOR, 2)


def variation(price: float, points: float) -> float:
    raw = K * (points - minimum_to_rise(price))
    up = max(2.0, price * UP_CAP)
    down = max(2.0, price * DOWN_CAP)
    return max(-down, min(up, raw))


def next_price(price: float, points: float | None) -> float:
    """points None = não jogou na rodada: o preço fica."""
    if points is None:
        return price
    return round(max(MIN_PRICE, min(MAX_PRICE, price + variation(price, points))), 2)


# ------------------------------------------------------------------ temporada em andamento
# O elenco da ESPN traz os números da temporada de cada um (jogos, gols, chutes, faltas, defesas...).
# Viram os lances da nossa tabela; o que a ESPN não dá por jogador fica estimado:
# - desarmes: a média de cada setor (como na nota acima);
# - sem sofrer gol: chance de 0 gols com a média de gols sofridos dele em campo (Poisson).
DS_MEDIA: dict[str, float] = {"GOL": 0.0, "ZAG": 1.1, "LAT": 1.1, "MEI": 0.9, "ATA": 0.3}
SG_POS = ("GOL", "ZAG", "LAT")
# quem jogou pouco puxa para uma média de reserva: 2 jogos "fantasma" de 1,5 ponto
PRIOR_PONTOS = 1.5
PRIOR_JOGOS = 2
MIN_GAMES_SEASON = 1
SEASON_PRICE_MAX = 26.0


def season_scouts(pos: str, st: dict[str, float]) -> tuple[int, dict[str, float]]:
    """Jogos e lances (no total da temporada) a partir dos números da ESPN."""
    games = int(st.get("appearances") or 0)
    if games <= 0:
        return 0, {}
    goals = st.get("totalGoals", 0.0)
    on = st.get("shotsOnTarget", 0.0)
    shots = st.get("totalShots", 0.0)
    sc: dict[str, float] = {
        "G": goals,
        "A": st.get("goalAssists", 0.0),
        "FD": max(0.0, on - goals),
        "FF": max(0.0, shots - on),
        "FS": st.get("foulsSuffered", 0.0),
        "FC": st.get("foulsCommitted", 0.0),
        "I": st.get("offsides", 0.0),
        "CA": st.get("yellowCards", 0.0),
        "CV": st.get("redCards", 0.0),
        "GC": st.get("ownGoals", 0.0),
        "DS": round(DS_MEDIA.get(pos, 0.0) * games, 1),
    }
    conceded = st.get("goalsConceded", 0.0)
    if pos in SG_POS:
        sc["SG"] = round(games * math.exp(-conceded / games), 1)
    if pos == "GOL":
        sc["DE"] = st.get("saves", 0.0)
        sc["GS"] = conceded
    return games, {k: v for k, v in sc.items() if v}


def season_points(scouts: dict[str, float]) -> float:
    return round(sum(TABELA.get(k, 0.0) * n for k, n in scouts.items()), 2)


def season_price(points: float, games: int) -> float:
    """Preço pela temporada: a média (puxada para a de reserva quando são poucos jogos) vira o mínimo para valorizar."""
    est = (points + PRIOR_PONTOS * PRIOR_JOGOS) / (games + PRIOR_JOGOS)
    return round(max(2.0, min(SEASON_PRICE_MAX, est / MV_FACTOR)), 2)


def coach_season(won: int, drawn: int, games: int) -> tuple[float, float]:
    """Técnico: média de pontos (vitória 3, empate 1) e o preço dela."""
    pts = won * TABELA["V"] + drawn * TABELA["E"]
    return (round(pts / games, 2) if games else 0.0), season_price(pts, games)


def initial_price(pos: str, last_season_avg: float | None = None, last_season_games: int = 0) -> float:
    """Pela média da temporada passada, se houver jogos suficientes; senão, o padrão da posição."""
    if last_season_avg is not None and last_season_games >= MIN_GAMES_FOR_HISTORY:
        # o preço em que a média dele é exatamente o mínimo para valorizar
        return round(max(2.0, min(25.0, last_season_avg / MV_FACTOR)), 2)
    return DEFAULT_PRICE.get(pos, 7.0)
