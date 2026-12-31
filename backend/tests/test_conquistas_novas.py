"""Conquistas da Sala de troféus: trilha de partidas vencidas, secretas dos jogos e o front igual ao servidor."""

from __future__ import annotations

import asyncio
import re
from pathlib import Path

import pytest
from fastapi import HTTPException

from app import minigames as mg  # isort: skip  (carrega antes: os jogos importam a base dele)
from app import conquistas as cq
from app import jogo_poker as pk
from app.core import Auth
from tests.test_jogos_novos import card, setup_table
from tests.test_minigames import call  # noqa: F401  (fixture da call de teste)

BADGES_TS = Path(__file__).resolve().parents[2] / "lib" / "badges.ts"


def _block(src: str, start: str, end: str) -> str:
    i = src.index(start)
    return src[i : src.index(end, i)]


# ------------------------------------------------------------------ front x servidor
def test_front_knows_every_reward_with_the_same_rarity():
    src = BADGES_TS.read_text(encoding="utf-8")
    front = dict(re.findall(r'"([a-z_]+:[a-z_]+)":\s*"(\w+)"', _block(src, "export const REWARD_RARITY", "};")))
    back = {r: rarity for r, (_, rarity) in cq.REWARD_INFO.items() if r not in cq.cacadas.REWARDS}
    assert front == back


def test_front_hides_exactly_the_secret_and_special_rewards():
    src = BADGES_TS.read_text(encoding="utf-8")
    hidden = set(re.findall(r'"([a-z_]+:[a-z_]+)"', _block(src, "const HIDDEN_UNTIL_UNLOCKED", "]);")))
    assert hidden == set(cq.secret_rewards(list(cq.SECRETS)) + cq.special_rewards(list(cq.SPECIALS)))
    # as dos eventos saem da lista de caçadas, e as molduras delas estão escritas na mesma linha
    line = next(x for x in src.splitlines() if x.startswith("const EVENT_REWARDS"))
    assert set(re.findall(r'"(deco:[a-z]+)"', line)) == {r for r in cq.cacadas.REWARDS if r.startswith("deco:")}


def test_every_track_and_secret_has_a_group():
    assert set(cq.GROUP_OF_TRACK) == {t["id"] for t in cq.TRACKS}
    assert set(cq.GROUP_OF_SECRET) <= set(cq.SECRETS)
    for at, code in cq.COUNTERS.values():
        assert at >= 1 and code in cq.SECRETS


# ------------------------------------------------------------------ trilha de vitórias
def test_wins_track_announces_only_when_it_passes_a_step(monkeypatch):
    totals = iter([5, 6, 25])
    shown: list[list[str]] = []

    class FakePool:
        async def fetchval(self, *_a):
            return next(totals)

    async def announce(_uid, rewards):
        shown.append(list(rewards))

    async def unlock(*_a):
        return False

    monkeypatch.setattr(cq, "pool", lambda: FakePool())
    monkeypatch.setattr(cq, "announce", announce)
    monkeypatch.setattr(cq, "unlock_secret", unlock)
    assert asyncio.run(cq.bump(1, "wins")) == 5
    asyncio.run(cq.bump(1, "wins"))
    asyncio.run(cq.bump(1, "wins"))
    assert shown == [["plate:vitoria"], [], ["nameplate:arena"]]


def test_wins_unlock_by_count():
    assert "plate:vitoria" not in cq.unlocked_from({"wins": 4})
    assert {"plate:vitoria", "nameplate:arena", "plate:veterano", "deco:louros"} <= set(cq.unlocked_from({"wins": 100}))


@pytest.mark.asyncio
async def test_every_win_counts_for_the_track_and_the_game(monkeypatch):
    seen: list[tuple] = []

    async def record_win(server_id, uid, game=""):
        seen.append((server_id, uid, game))

    monkeypatch.setattr(cq, "record_win", record_win)
    await mg._reward("win", 3, 7, game="truco")
    assert seen == [(3, 7, "truco")], "uma vitória vira uma gravação só (mês, total e jogo juntos)"


# ------------------------------------------------------------------ ganchos dos jogos
def _recorder(g):
    got: list[tuple[str, int]] = []

    async def give(kind, uid):
        got.append((kind, uid))

    g.give = give
    return got


async def play(g, uid, **kw):
    mg._last_act.clear()  # o anti-spam de jogadas não vale entre os passos do teste
    await g.act(uid, mg.ActIn(**kw))


@pytest.mark.asyncio
async def test_plus_99_counts_only_when_the_play_is_accepted(call):
    await mg.start_game("9", mg.StartIn(kind="sempiedade"), Auth(1, 1))
    g = mg.games[9]
    got = _recorder(g)
    setup_table(g, {1: [card("", "d99", cid=900), card("azul", "n", 2, 901)], 2: [card("azul", "n", 9, 902)]}, card("azul", "n", 4, 905))
    with pytest.raises(HTTPException):
        await play(g, 1, action="jogar", card=900)  # sem cor: não vale
    assert got == []
    await play(g, 1, action="jogar", card=900, color="verde")
    assert got == [("mais99", 1)]


@pytest.mark.asyncio
async def test_sem_piedade_win_now_counts(call):
    await mg.start_game("9", mg.StartIn(kind="sempiedade"), Auth(1, 1))
    g = mg.games[9]
    got = _recorder(g)
    setup_table(g, {1: [card("azul", "n", 2, 901)], 2: [card("azul", "n", 9, 902)]}, card("azul", "n", 4, 905))
    await play(g, 1, action="jogar", card=901)
    assert g.winner == 1 and ("win", 1) in got


@pytest.mark.asyncio
async def test_poker_all_in_winner_gets_the_secret():
    g = pk.Poker.__new__(pk.Poker)
    g.events, g.score = [], {}
    g.cancel_timer = lambda: None
    g.schedule = lambda *a: None
    g.order = [1, 2, 3]
    g.button = 0
    g.in_hand = [1, 2, 3]
    g.folded = set()
    g.chips = {1: 0, 2: 0, 3: 400}
    g.put = {1: 100, 2: 500, 3: 500}
    g.bet = {1: 0, 2: 0, 3: 0}
    g.shown, g.payouts = {}, []
    g.holes = {1: ["Ac", "Ad"], 2: ["Kc", "Kd"], 3: ["2h", "7s"]}
    g.board = ["As", "Kh", "9c", "4d", "3s"]
    g.phase, g.winner = "show", None
    got = _recorder(g)
    g._showdown()
    await g._reward_end()
    # 1 e 2 estavam com tudo na mesa e levaram pote; 3 ainda tinha fichas
    assert ("allin", 1) in got and ("allin", 2) in got and not any(u == 3 for _, u in got)
    await g._reward_end()
    assert len([x for x in got if x[0] == "allin"]) == 2, "entrega uma vez só"


@pytest.mark.asyncio
async def test_telepatia_counts_the_telepath_of_the_winning_team():
    g = mg.Telepatia.__new__(mg.Telepatia)
    g.team = {1: "a", 2: "a", 3: "b", 4: "b"}
    g.master = {"a": 1, "b": 3}
    g.score, g.stage, g.clue = {}, 0, None
    got = _recorder(g)
    await g._end("a", "O time a achou tudo.")
    assert sorted(got) == [("telepata", 1), ("win", 1), ("win", 2)]
