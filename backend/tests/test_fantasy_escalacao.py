"""Fantasy, fase 3: escalação (contas puras)."""

from __future__ import annotations

import pytest

from app.fantasy.escalacao import Invalid, Pedido, cost, lineup_points, validate

# um elenco de mentira: ids por posição
POS = {1: "GOL", 2: "ZAG", 3: "ZAG", 4: "LAT", 5: "LAT", 6: "MEI", 7: "MEI", 8: "MEI", 9: "ATA", 10: "ATA", 11: "ATA",
       12: "TEC", 20: "GOL", 21: "ZAG", 22: "MEI", 23: "ATA", 24: "ZAG", 30: "TEC"}
XI = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]


def pedido(**kw):
    base = dict(formation="4-3-3", starters=list(XI), reserves=[20, 21], captain=9, coach=12)
    base.update(kw)
    return Pedido(**base)


def test_valid_433():
    validate(pedido(), POS)


@pytest.mark.parametrize(
    "kw, msg",
    [
        ({"formation": "4-4-2"}, "pede"),
        ({"formation": "2-2-6"}, "Formação"),
        ({"starters": XI[:-1] + [24]}, "pede"),
        ({"captain": 20}, "capitão"),
        ({"captain": None}, "capitão"),
        ({"coach": None}, "técnico"),
        ({"coach": 23}, "técnico"),
        ({"reserves": [21, 24]}, "Só um reserva"),
        ({"reserves": [30]}, "Técnico não fica"),
        ({"reserves": [2]}, "duas vezes"),
        ({"starters": XI[:-1] + [99]}, "mercado"),
    ],
)
def test_invalid(kw, msg):
    with pytest.raises(Invalid, match=msg):
        validate(pedido(**kw), POS)


def test_cost_sells_and_buys_at_current_price():
    price = {1: 5.0, 2: 3.0, 3: 8.0}
    assert cost({1, 2}, {1, 3}, price) == -5.0
    assert cost(set(), {1}, price) == -5.0
    assert cost({1, 2, 3}, set(), price) == 16.0


def test_points_with_captain_reserve_and_coach():
    starters = [(i, POS[i]) for i in XI]
    played = {i: 2.0 for i in XI if i != 2}  # zagueiro 2 não jogou
    played.update({9: 10.0, 21: 4.0, 12: 3.0})
    res = lineup_points(starters, [(20, "GOL"), (21, "ZAG")], 12, 9, played, 2.0)
    # 9 jogadores com 2 + capitão 10×2 + reserva 4 + técnico 3
    assert res.total == 9 * 2 + 20 + 4 + 3
    benched = [x for x in res.lines if x.benched]
    assert [x.player_id for x in benched] == [2]
    assert [x.player_id for x in res.lines if x.from_bench] == [21]


def test_captain_who_did_not_play_multiplies_nothing():
    starters = [(i, POS[i]) for i in XI]
    played = {i: 1.0 for i in XI if i != 9}
    res = lineup_points(starters, [], 12, 9, played, 2.0)
    assert res.total == 10.0


def test_reserve_that_did_not_play_stays_out():
    starters = [(i, POS[i]) for i in XI]
    played = {i: 1.0 for i in XI if i != 1}
    res = lineup_points(starters, [(20, "GOL")], None, None, played, 1.5)
    assert res.total == 10.0
    assert not any(x.from_bench for x in res.lines)
