"""Fantasy, fase 6: parciais ao vivo (contas puras)."""

from __future__ import annotations

from app.fantasy.escalacao import lineup_points, partial_points
from app.fantasy.parciais import coach_live, live_points

XI = [(i, p) for i, p in enumerate(["GOL", "ZAG", "ZAG", "LAT", "LAT", "MEI", "MEI", "MEI", "ATA", "ATA", "ATA"], start=1)]


def test_live_points_from_scoreboard_events():
    ev = [
        {"kind": "gol", "player": 9, "minute": 10},
        {"kind": "gol", "player": 9, "minute": 50, "penalty": True},
        {"kind": "amarelo", "player": 2, "minute": 30},
        {"kind": "amarelo", "player": 3, "minute": 20},
        {"kind": "vermelho", "player": 3, "minute": 70},
        {"kind": "gol_contra", "player": 4, "minute": 80},
        {"kind": "gol", "player": None, "minute": 85},
    ]
    assert live_points(ev) == {9: 16.0, 2: -1.0, 3: -3.0, 4: -3.0}


def test_coach_live():
    assert coach_live(2, 1) == 3 and coach_live(1, 1) == 1 and coach_live(0, 2) == 0 and coach_live(None, 0) is None


def test_partial_mixes_finished_live_and_not_started():
    # 1-5 jogaram (jogo acabou; o 2 não entrou e o reserva 20 sim), 6-8 estão em jogo rolando, 9-11 ainda não jogaram
    final = {1: 5.0, 3: 2.0, 4: 1.0, 5: 1.0, 20: 4.0}
    done = {1, 2, 3, 4, 5, 20}
    live = {6: 8.0, 7: 0.0, 8: -1.0}
    res = partial_points(XI, [(20, "ZAG")], None, 6, final, done, live, 2.0)
    assert res.total == 5 + 4 + 2 + 1 + 1 + 16 + 0 - 1
    by = {x.player_id: x for x in res.lines}
    assert by[2].benched and by[20].from_bench
    assert by[9].points is None  # ainda não jogou


def test_partial_equals_final_when_everything_is_done():
    final = {i: float(i) for i, _ in XI}
    final.update({99: 3.0})
    done = set(final)
    a = partial_points(XI, [], 99, 11, final, done, {}, 1.5)
    b = lineup_points(XI, [], 99, 11, final, 1.5)
    assert a.total == b.total
