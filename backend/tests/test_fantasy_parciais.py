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


# ---------------------------------------------------------------- fase 7: desarmes por setor e bônus
from app.fantasy.escalacao import BONUS_ATAQUE, BONUS_GARCOM  # noqa: E402
from app.fantasy.fontes import parse_espn_summary  # noqa: E402
from app.fantasy.pontos import score_player, split_tackles  # noqa: E402


def test_split_tackles_by_sector_and_minutes():
    lines = [
        (1, 10, "GOL", 90), (2, 10, "ZAG", 90), (3, 10, "ZAG", 90), (4, 10, "LAT", 90), (5, 10, "LAT", 90),
        (6, 10, "MEI", 90), (7, 10, "MEI", 60), (8, 10, "MEI", 30), (9, 10, "ATA", 90), (10, 10, "ATA", 90),
        (20, 99, "ZAG", 90),
    ]
    ds = split_tackles(lines, {10: 10, 99: 0})
    assert 1 not in ds and 20 not in ds  # goleiro fora; time sem desarme não dá nada
    assert ds[2] == ds[4] == round(10 * 0.55 / 4, 1)
    assert ds[6] == round(3.5 * 90 / 180, 1) and ds[8] == round(3.5 * 30 / 180, 1)
    assert ds[9] == 0.5
    # setor vazio: a fatia vai para os outros
    only_def = split_tackles([(2, 10, "ZAG", 90)], {10: 6})
    assert only_def == {2: 6.0}


def test_tackles_count_as_points():
    sc = score_player({}, "ZAG", 90, 1, 1.4)
    assert sc.scouts == {"DS": 1.4} and sc.points == 1.4


def test_summary_reads_team_tackles(tmp_path):
    import json
    from pathlib import Path

    data = json.loads((Path(__file__).parent / "fixtures/fantasy/espn_summary_401841276.json").read_text(encoding="utf-8"))
    home = int(data["header"]["competitions"][0]["competitors"][0]["team"]["id"])
    data["boxscore"] = {"teams": [{"team": {"id": str(home)}, "statistics": [{"name": "effectiveTackles", "displayValue": "10"}]}]}
    assert parse_espn_summary(data).tackles == {home: 10}


ATTACK = [(1, "GOL"), (2, "ZAG"), (3, "ZAG"), (4, "LAT"), (5, "LAT"), (6, "MEI"), (7, "MEI"), (8, "MEI"), (9, "ATA"), (10, "ATA"), (11, "ATA")]


def test_attack_bonus_needs_every_attacker_and_ignores_captain():
    played = {i: 1.0 for i, _ in ATTACK}
    goals = {9: 1, 10: 2, 11: 1}
    res = lineup_points(ATTACK, [], None, 9, played, 2.0, goals, {})
    assert "ataque" in res.bonuses
    assert res.total == 11 + 1 + 3 * BONUS_ATAQUE  # capitão dobra só o ponto dele, não o bônus
    assert next(x for x in res.lines if x.player_id == 9).bonus == BONUS_ATAQUE
    # um atacante não marcou: nada
    assert lineup_points(ATTACK, [], None, 9, played, 2.0, {9: 1, 10: 1}, {}).bonuses == []
    # reserva que entrou e marcou vale pela vaga
    p2 = {i: 1.0 for i, _ in ATTACK if i != 11} | {30: 2.0}
    res = lineup_points(ATTACK, [(30, "ATA")], None, None, p2, 2.0, {9: 1, 10: 1, 30: 1}, {})
    assert "ataque" in res.bonuses
    # 4-5-1: um atacante só não ganha
    one = [(i, p) for i, p in ATTACK if i not in (10, 11)] + [(12, "MEI"), (13, "MEI")]
    assert lineup_points(one, [], None, None, {i: 1.0 for i, _ in one}, 2.0, {9: 1}, {}).bonuses == []


def test_waiter_bonus_for_every_midfielder():
    played = {i: 1.0 for i, _ in ATTACK}
    res = lineup_points(ATTACK, [], None, None, played, 2.0, {}, {6: 1, 8: 1})
    assert res.bonuses == ["garcom"]
    assert res.total == 11 + 3 * BONUS_GARCOM
    assert lineup_points(ATTACK, [], None, None, played, 2.0, {}, {6: 2}).bonuses == []


def test_partial_bonus_is_provisional():
    live = {i: 0.0 for i, _ in ATTACK}
    res = partial_points(ATTACK, [], None, None, {}, set(), live, 2.0, {9: 1, 10: 1, 11: 1}, {})
    assert "ataque" in res.bonuses
