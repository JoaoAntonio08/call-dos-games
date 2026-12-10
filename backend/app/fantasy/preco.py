"""Preço dinâmico do Fantasy.

Depois de cada rodada: variação = K × (pontos − mínimo para valorizar), com teto de alta e de baixa.
O "mínimo para valorizar" cresce com o preço: jogador caro precisa pontuar mais para subir.
Quem não jogou não muda. Preço mínimo 1.
"""

from __future__ import annotations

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


def initial_price(pos: str, last_season_avg: float | None = None, last_season_games: int = 0) -> float:
    """Pela média da temporada passada, se houver jogos suficientes; senão, o padrão da posição."""
    if last_season_avg is not None and last_season_games >= MIN_GAMES_FOR_HISTORY:
        # o preço em que a média dele é exatamente o mínimo para valorizar
        return round(max(2.0, min(25.0, last_season_avg / MV_FACTOR)), 2)
    return DEFAULT_PRICE.get(pos, 7.0)
