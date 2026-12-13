"""Fantasy, fase 2: pontuação e preço (contas puras)."""

from __future__ import annotations

from app.fantasy.pontos import coach_id, score_coach, score_player
from app.fantasy.preco import DEFAULT_PRICE, initial_price, minimum_to_rise, next_price
from app.fantasy.rodadas import assign_cup_rounds, round_done


def test_striker_goal_and_shots():
    sc = score_player({"gols": 1, "finalizacoes": 4, "no_gol": 2, "trave": 1, "assistencias": 1, "faltas_sofridas": 2}, "ATA", 90, 1)
    # gol 8 + assist 5 + 1 defendida 1.2 + 1 fora 0.8 + trave 3 + 2 faltas sofridas 1.0
    assert sc.scouts == {"G": 1, "A": 1, "FD": 1, "FF": 1, "FT": 1, "FS": 2}
    assert sc.points == 19.0


def test_keeper_clean_sheet_and_saves():
    sc = score_player({"defesas": 4, "defesa_penalti": 1}, "GOL", 90, 0)
    assert sc.scouts == {"DE": 4, "DP": 1, "SG": 1}
    assert sc.points == round(4 * 1.3 + 7 + 5, 2)


def test_clean_sheet_needs_60_minutes_and_defensive_position():
    assert "SG" not in score_player({}, "ZAG", 59, 0).scouts
    assert "SG" in score_player({}, "LAT", 60, 0).scouts
    assert "SG" not in score_player({}, "MEI", 90, 0).scouts
    assert "SG" not in score_player({}, "ZAG", 90, 1).scouts
    assert "SG" not in score_player({}, "ZAG", 90, None).scouts


def test_red_card_does_not_also_count_yellow():
    sc = score_player({"amarelos": 2, "vermelhos": 1, "gols_contra": 1, "penalti_cometido": 1}, "ZAG", 70, 2)
    assert sc.scouts == {"CV": 1, "GC": 1, "PC": 1}
    assert sc.points == -7.0


def test_coach():
    # técnico: 10% da soma dos pontos de quem jogou pelo clube dele (o clube fez 60, ele faz 6)
    assert score_coach([30.0, 20.0, 10.0]).points == 6
    assert score_coach([4.0, -9.0]).points == -0.5, "clube que foi mal tira ponto do técnico"
    assert score_coach([]).points == 0
    assert coach_id(819) == -819


def test_price_moves_with_points_and_caps():
    assert minimum_to_rise(10) == 4.5
    assert next_price(10, 4.5) == 10
    assert next_price(10, 10) > 10
    assert next_price(10, 0) < 10
    assert next_price(10, None) == 10  # não jogou
    assert next_price(10, 100) == 13  # teto de alta: 30%
    assert next_price(10, -50) == 7.5  # teto de baixa: 25%
    assert next_price(1.5, -20) == 1  # preço mínimo


def test_initial_price():
    assert initial_price("ATA") == DEFAULT_PRICE["ATA"]
    assert initial_price("ATA", 4.5, 3) == DEFAULT_PRICE["ATA"]  # poucos jogos: padrão
    assert initial_price("ATA", 4.5, 20) == 10  # média 4,5 = mínimo para valorizar de quem custa 10


class M:
    def __init__(self, rnd, day):
        from datetime import datetime, timezone

        self.round = rnd
        self.kickoff = datetime(2026, 1, day, tzinfo=timezone.utc)


def test_cup_rounds_after_league_phase():
    ms = [M(8, 1), M(None, 10), M(None, 11), M(None, 17), M(None, 18), M(None, 30)]
    assign_cup_rounds(ms)
    assert [m.round for m in ms] == [8, 9, 9, 10, 10, 11]


def test_round_done_gives_up_on_missing_sheet():
    from datetime import datetime, timedelta, timezone

    now = datetime(2026, 1, 2, tzinfo=timezone.utc)
    late = {"stats_done": False, "live_state": "post", "kickoff": now - timedelta(days=3, hours=1)}
    fresh = {"stats_done": False, "live_state": "post", "kickoff": now - timedelta(hours=30)}
    done = {"stats_done": True, "live_state": "post", "kickoff": now - timedelta(hours=3)}
    assert round_done([done, late], now)
    assert not round_done([done, fresh], now)
