"""Fantasy, fases 8 a 10: resumo da rodada, troféus, confrontos e gol na call (contas puras)."""

from __future__ import annotations

from app.fantasy.social import (
    duel_result, duel_table, new_goals, pairs_for, positions, round_summary, trophies_from,
)


def lu(user, points, cap_pts=5.0, bonus_pos=None):
    detail = [{"player_id": 1, "pos": "ATA", "points": cap_pts, "captain": True, "benched": False, "bonus": 0}]
    if bonus_pos:
        detail.append({"player_id": 2, "pos": bonus_pos, "points": 3.0, "captain": False, "benched": False, "bonus": 3.0})
    return {"user_id": user, "points": points, "detail": detail}


def test_round_summary_names_the_highlights():
    rows = [lu(1, 60.0), lu(2, 20.0, cap_pts=0.0), lu(3, 40.0, bonus_pos="ATA")]
    before = {1: 10.0, 2: 50.0, 3: 30.0}
    after = {1: 70.0, 2: 70.0, 3: 70.0}
    names = {1: "Ana", 2: "Bia", 3: "Caio"}
    card = round_summary("Brasileirão", 12, rows, before, after, names)
    text = card["description"]
    assert "Mito da rodada:** Ana com **60,0**" in text
    assert "Lanterna:** Bia" in text
    assert "Capitão que zerou:** Bia" in text
    assert "Quem mais subiu:** Ana (+2 posições, agora em 1º)" in text
    assert "Caio (ataque)" in text
    assert card["title"] == "Rodada 12 fechada · Brasileirão"
    assert card["fields"][0]["value"].startswith("🥇 Ana")


def test_positions_and_empty_round():
    assert positions({5: 1.0, 6: 3.0}) == {6: 1, 5: 2}
    card = round_summary("X", 1, [], {}, {}, {})
    assert card["description"].startswith("Ninguém") and card["fields"] == []


def test_pairs_are_fixed_per_round_and_cover_everyone():
    people = [1, 2, 3, 4, 5]
    a = pairs_for(people, "s:BSA:2026:3")
    assert a == pairs_for(list(reversed(people)), "s:BSA:2026:3")  # mesma rodada, mesmo sorteio
    pairs, bye = a
    seen = {u for p in pairs for u in p} | {bye}
    assert seen == set(people) and len(pairs) == 2
    assert pairs_for([1, 2], "x")[1] is None


def test_duel_table_three_points_a_win():
    assert duel_result(10, 5) == 1 and duel_result(5, 10) == -1 and duel_result(None, 0) == 0
    t = duel_table([([(1, 2)], {1: 50.0, 2: 40.0}), ([(1, 2)], {1: 30.0, 2: 30.0})])
    assert t[1] == {"v": 1, "e": 1, "d": 0, "pts": 4, "pro": 80.0}
    assert t[2]["d"] == 1 and t[2]["pts"] == 1


def test_new_goals_only_once():
    old = [{"kind": "gol", "player": 9, "minute": 10}]
    new = old + [{"kind": "gol", "player": 7, "minute": 30}, {"kind": "amarelo", "player": 3, "minute": 31}, {"kind": "gol", "player": None, "minute": 40}]
    assert new_goals(old, new) == [{"kind": "gol", "player": 7, "minute": 30}]


def test_trophies():
    def row(points, cap, cash=0.0, price=10.0, pts=4.0, mito=False):
        return {
            "server_id": 1, "points": points, "cash": cash, "mito": mito,
            "picks": [{"id": 1, "price": price}, {"id": 2, "price": 3.0}],
            "detail": [
                {"player_id": 1, "pos": "ATA", "points": cap, "captain": True, "benched": False},
                {"player_id": 2, "pos": "MEI", "points": pts, "captain": False, "benched": False},
            ],
        }

    rows = [row(10, 0.0, cash=35), row(10, -1.0, cash=40), row(10, 0.0, cash=31, mito=True), row(10, 8.0, pts=13.0)]
    got = {t["key"]: t["count"] for t in trophies_from(rows, 1, {1: 2.0})}
    assert got == {"campeao": 1, "mito": 1, "pe_frio": 3, "mao_de_vaca": 3, "visionario": 1}
    # capitão barato: conta o que ele fez, sem o multiplicador (24 / 2 = 12)
    cheap_cap = [row(10, 24.0, price=5.0)]
    assert [t["key"] for t in trophies_from(cheap_cap, 0, {1: 2.0})] == ["visionario"]
    assert trophies_from([row(10, 0.0), row(10, 0.0)], 0, {}) == []  # 2 vezes ainda não é pé-frio
