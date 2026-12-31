"""Contas do Palpitão (sem banco): quanto cada um recebe quando sai o resultado."""

from __future__ import annotations

START = 1000  # fichas de quem chega
HELP = 200  # quem ficou quase zerado volta a ter isto, uma vez por dia
MIN_BET, MAX_BET = 10, 5000


def payouts(bets: list[tuple[int, int, int]], winner: int) -> dict[int, int]:
    """(pessoa, opção, fichas) e a opção certa -> quanto cada pessoa recebe de volta.

    O bolo é dividido entre quem acertou, na proporção do que cada um pôs. A casa garante pelo menos 10% de lucro
    para quem acertou (senão, quando todo mundo acerta, ninguém ganha nada). Ninguém acertou: cada um recebe o seu de volta.
    """
    right = [(who, n) for who, option, n in bets if option == winner]
    if not right:
        return {who: n for who, _, n in bets}
    pot = sum(n for _, _, n in bets)
    share = sum(n for _, n in right)
    return {who: max(pot * n // share, -(-n * 11 // 10)) for who, n in right}
