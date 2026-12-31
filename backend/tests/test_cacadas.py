"""Caçada das datas: datas certas, itens iguais no site e no servidor, e a piada sem bagunçar o chat."""

from __future__ import annotations

import re
from datetime import date
from pathlib import Path

from app import cacadas as cc

ROOT = Path(__file__).resolve().parents[2]


def test_dates():
    assert cc.easter(2027) == date(2027, 3, 28) and cc.easter(2028) == date(2028, 4, 16)
    assert cc.live_on(date(2027, 2, 9)) == {"carnaval": 2027}
    assert cc.live_on(date(2027, 5, 9)) == {"maes": 2027} and cc.live_on(date(2027, 8, 8)) == {"pais": 2027}
    assert cc.live_on(date(2026, 12, 31)) == cc.live_on(date(2027, 1, 1)) == {"virada": 2026}
    # sem piada nestas datas
    assert cc.live_on(date(2027, 3, 8)) == {} and cc.live_on(date(2027, 11, 20)) == {}
    assert set(cc.days_of(2027)) | set(cc.ONCE) | {"sexta-treze"} == set(cc.HUNTS) and not set(cc.days_of(2027)) & set(cc.ONCE)


def test_once_and_moving_dates():
    assert cc.fridays13(2027) == [date(2027, 8, 13)] and len(cc.fridays13(2026)) == 3
    assert cc.awards_night(2026) == date(2026, 12, 10) and cc.awards_night(2027) == date(2027, 12, 9)
    assert cc.live_on(date(2027, 1, 14)) == {"colmeia": 2027} and cc.live_on(date(2028, 1, 14)) == {}
    assert cc.live_on(date(2027, 8, 13)) == {"sexta-treze": 2027} and cc.live_on(date(2027, 8, 14)) == {"esgoto": 2027}
    # a Copa só nos dias de abertura, jogo do Brasil e final
    assert "copa" in cc.live_on(date(2027, 7, 4)) and "copa" not in cc.live_on(date(2027, 7, 5))
    assert set(cc.live_on(date(2027, 12, 17))) == {"portas", *cc.DOORS}
    assert not cc.is_over("copa", date(2027, 7, 25)) and cc.is_over("copa", date(2027, 7, 26)) and not cc.is_over("natal", date(2030, 1, 1))
    assert cc.rewards_of("reino") == ["plate:caca_reino", "deco:reino"] and cc.rewards_of("colmeia") == ["plate:caca_colmeia"]
    assert {r for h in cc.HUNTS for r in cc.rewards_of(h)} == set(cc.REWARDS)


def test_front_and_server_agree_on_the_one_time_dates():
    cal = (ROOT / "lib" / "eventos-app.ts").read_text(encoding="utf-8")
    front = {}
    for i, year, spans in re.findall(r'\{ id: "([a-z-]+)", art: "[a-z]+", scene: "[a-z-]+", year: (\d+), spans: (\[\[.+?\]\])', cal):
        front[i] = (int(year), tuple((s[0], s[-1]) for s in (re.findall(r'"([\d-]+)"', x) for x in re.findall(r"\[([^\[\]]+)\]", spans))))
    assert front == cc.ONCE


def test_front_has_the_same_items_and_dates():
    src = (ROOT / "lib" / "cacadas.ts").read_text(encoding="utf-8")
    front = {i: (item, title, how) for i, item, title, how in re.findall(r'"?([a-z-]+)"?: \{ item: "([^"]+)", title: "([^"]+)", how: "([^"]+)"(?:, deco: "[a-z]+")? \}', src)}
    assert front == {h: (x.item, x.title, x.how) for h, x in cc.HUNTS.items()}
    cal = (ROOT / "lib" / "eventos-app.ts").read_text(encoding="utf-8")
    assert set(cc.HUNTS) == set(re.findall(r'\{ id: "([a-z-]+)", art:', cal)) - {"mulher", "consciencia-negra"}


def test_found_and_joke():
    assert cc.found_in(["caca:virada-2026", "caca:dia-gamer-2027", "caca:virada-2027", "coruja", "caca:nada-2027"]) == ["dia-gamer", "virada"]
    assert cc.joke_text("pascoa", "Beto") == "🥚 **Beto** caiu de boca no ovo."
    assert "@todos" not in cc.joke_text("pascoa", "@todos **x**") and all("{n}" in x.joke for x in cc.HUNTS.values())
