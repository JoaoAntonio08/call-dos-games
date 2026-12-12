"""Reserva sem custo (regra do Cartola) e preço pelos números da temporada que vêm no elenco da ESPN."""

from __future__ import annotations

import pytest

from app.fantasy.escalacao import Invalid, Pedido, bench_limit, cost, paid, validate
from app.fantasy.fontes import parse_espn_roster
from app.fantasy.preco import coach_season, season_points, season_price, season_scouts

POS = {1: "GOL", 2: "ZAG", 3: "ZAG", 4: "LAT", 5: "LAT", 6: "MEI", 7: "MEI", 8: "MEI", 9: "ATA", 10: "ATA", 11: "ATA",
       20: "ATA", 21: "GOL", 30: "TEC"}


def pedido(reserves=(20,)):
    return Pedido("4-3-3", list(range(1, 12)), list(reserves), 9, 30)


def test_reserve_costs_nothing():
    p = pedido()
    assert paid(p) == set(range(1, 12)) | {30}
    price = {i: 5.0 for i in POS}
    # mandar o atacante 11 para o banco e pôr o reserva 20 de titular: o saldo só vê a troca entre titulares
    before = paid(pedido())
    after = paid(Pedido("4-3-3", [*range(1, 11), 20], [11], 9, 30))
    assert cost(before, after, {**price, 11: 9.0, 20: 4.0}) == pytest.approx(9.0 - 4.0)


def test_reserve_must_not_cost_more_than_cheapest_starter():
    price = {i: 10.0 for i in POS} | {9: 6.0, 20: 7.0}
    assert bench_limit(pedido(), POS, price)["ATA"] == 6.0
    with pytest.raises(Invalid, match=r"custa 7,00: tem que custar no máximo 6,00"):
        validate(pedido(), POS, price)
    validate(pedido(), POS, {**price, 20: 6.0})  # igual ao mais barato vale
    validate(pedido(), POS)  # sem preços, a regra não entra (contas puras de antes)


def test_season_numbers_from_espn_roster():
    data = {"athletes": [{
        "id": "7", "displayName": "Centroavante", "position": {"abbreviation": "F"},
        "statistics": {"splits": {"categories": [{"stats": [
            {"name": "appearances", "value": 14.0}, {"name": "totalGoals", "value": 12.0},
            {"name": "shotsOnTarget", "value": 23.0}, {"name": "totalShots", "value": 48.0},
            {"name": "foulsCommitted", "value": 11.0}, {"name": "foulsSuffered", "value": 8.0},
            {"name": "offsides", "value": 1.0}, {"name": "goalsConceded", "value": 17.0},
        ]}]}},
    }]}
    (p,) = parse_espn_roster(data, team_id=5)
    games, sc = season_scouts("ATA", p.season)
    assert games == 14 and sc["G"] == 12 and sc["FD"] == 11 and sc["FF"] == 25 and "SG" not in sc
    assert season_points(sc) / games == pytest.approx(9.57, abs=0.01)
    star = season_price(season_points(sc), games)
    assert star == pytest.approx(19.03, abs=0.01)


def test_prices_spread_by_real_numbers():
    def price(pos, **st):
        g, sc = season_scouts(pos, st)
        return season_price(season_points(sc), g)

    star = price("ATA", appearances=14, totalGoals=12, shotsOnTarget=23, totalShots=48)
    regular = price("ATA", appearances=12, totalGoals=3, goalAssists=1, shotsOnTarget=8, totalShots=20)
    benchwarmer = price("ATA", appearances=1)
    assert star > 2 * regular > 2 * benchwarmer
    assert season_price(0, 0) == pytest.approx(3.33, abs=0.01), "quem nunca jogou fica com preço de reserva"
    keeper = price("GOL", appearances=14, saves=40, goalsConceded=15)
    assert 7 < keeper < 11
    _, sc = season_scouts("ZAG", {"appearances": 10, "goalsConceded": 0})
    assert sc["SG"] == 10, "zagueiro que não sofreu gol em campo: todos os jogos sem sofrer gol"


def test_coach_from_team_results():
    avg, price = coach_season(won=10, drawn=2, games=14)
    assert avg == pytest.approx((10 * 3 + 2) / 14, abs=0.01)
    assert coach_season(0, 0, 14)[1] < price
