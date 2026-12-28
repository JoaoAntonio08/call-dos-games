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
    assert set(cc.days_of(2027)) == set(cc.HUNTS) and len(cc.HUNTS) == 17


def test_front_has_the_same_items_and_dates():
    src = (ROOT / "lib" / "cacadas.ts").read_text(encoding="utf-8")
    front = {i: (item, title, how) for i, item, title, how in re.findall(r'"?([a-z-]+)"?: \{ item: "([^"]+)", title: "([^"]+)", how: "([^"]+)" \}', src)}
    assert front == {h: (x.item, x.title, x.how) for h, x in cc.HUNTS.items()}
    cal = (ROOT / "lib" / "eventos-app.ts").read_text(encoding="utf-8")
    assert set(cc.HUNTS) == set(re.findall(r'\{ id: "([a-z-]+)", art:', cal)) - {"mulher", "consciencia-negra"}


def test_found_and_joke():
    assert cc.found_in(["caca:virada-2026", "caca:dia-gamer-2027", "caca:virada-2027", "coruja", "caca:nada-2027"]) == ["dia-gamer", "virada"]
    assert cc.joke_text("pascoa", "Beto") == "🥚 **Beto** caiu de boca no ovo."
    assert "@todos" not in cc.joke_text("pascoa", "@todos **x**") and all("{n}" in x.joke for x in cc.HUNTS.values())
