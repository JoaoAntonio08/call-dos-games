"""Truco e Poker: regras, segredo das cartas e potes paralelos."""

from __future__ import annotations

import json

import pytest
from fastapi import HTTPException

from app import minigames as mg  # isort: skip  (carrega antes: os jogos importam a base dele)
from app import jogo_poker as pk
from app import jogo_truco as tr
from app.core import Auth, sid
from tests.test_minigames import call, views_of  # noqa: F401  (fixture da call de teste)


async def act(uid, **kw):
    mg._last_act.clear()
    await mg.act_game("9", mg.ActIn(**kw), Auth(uid, 1))


def c(r, s, i):
    return {"r": r, "s": s, "id": i}


# ------------------------------------------------------------------ Truco
def test_truco_strength_paulista_and_mineiro():
    g = tr.Truco.__new__(tr.Truco)
    g.variant, g.vira = "paulista", c("7", "o", 0)
    # vira 7: a manilha é a dama; zap (Q de paus) > Q de copas > 3 > 2 > A
    assert g.manilha() == "Q"
    assert g.strength(c("Q", "p", 1)) > g.strength(c("Q", "c", 2)) > g.strength(c("3", "o", 3)) > g.strength(c("A", "p", 4))
    g.vira = c("3", "o", 0)
    assert g.manilha() == "4", "depois do 3 volta para o 4"
    g.variant, g.vira = "mineiro", None
    order = [c("4", "p", 1), c("7", "c", 2), c("A", "e", 3), c("7", "o", 4), c("3", "c", 5)]
    assert [g.strength(x) for x in order] == sorted((g.strength(x) for x in order), reverse=True)


def test_truco_tie_rules():
    g = tr.Truco.__new__(tr.Truco)
    for rounds, want in [([0, 0], 0), ([None, 1], 1), ([0, None], 0), ([0, 1, None], 0), ([None, None, 1], 1), ([None, None, None], None), ([0], "pending"), ([0, 1], "pending")]:
        g.rounds = rounds
        assert g._hand_winner() == want, rounds


@pytest.mark.asyncio
async def test_truco_duplas_hands_are_secret_and_teams_sit_opposite(call):
    await mg.start_game("9", mg.StartIn(kind="truco"), Auth(1, 1))
    g = mg.games[9]
    assert len(g.order) == 4 and g.team(g.order[0]) == g.team(g.order[2]) != g.team(g.order[1])
    v = g.view(1)
    assert len(v["hand"]) == 3 and v["vira"] and "hands" not in json.dumps(v)
    other = next(u for u in g.order if u != 1)
    assert not any(x["id"] in {h["id"] for h in g.hands[other]} for x in v["hand"])


@pytest.mark.asyncio
async def test_truco_ask_accept_raise_and_run(call):
    await mg.start_game("9", mg.StartIn(kind="truco"), Auth(1, 1))
    g = mg.games[9]
    first = g.order[g.turn]
    foe = g.order[(g.turn + 1) % 4]
    mate = g.order[(g.turn + 2) % 4]
    await act(first, action="truco")
    assert g.ask and g.view(foe)["ask"]["mine"] and not g.view(mate)["ask"]["mine"]
    with pytest.raises(HTTPException):
        await act(mate, action="aceitar")  # o próprio time não responde
    with pytest.raises(HTTPException):
        await act(first, action="jogar", card=g.hands[first][0]["id"])  # parado até responder
    await act(foe, action="aumentar")  # aceita o truco (3) e pede seis
    assert g.value == 3 and g.ask["team"] == g.team(foe)
    await act(mate, action="correr")
    assert g.points[g.team(foe)] == 3 and g.phase == "pausa"


@pytest.mark.asyncio
async def test_truco_only_the_accepting_team_raises_and_hidden_needs_round_two(call):
    await mg.start_game("9", mg.StartIn(kind="truco"), Auth(1, 1))
    g = mg.games[9]
    first = g.order[g.turn]
    foe = g.order[(g.turn + 1) % 4]
    await act(first, action="truco")
    await act(foe, action="aceitar")
    assert g.value == 3 and g.view(first)["can_raise"] is False
    with pytest.raises(HTTPException):
        await act(first, action="truco")
    with pytest.raises(HTTPException):
        await act(first, action="esconder", card=g.hands[first][0]["id"])
    await act(first, action="jogar", card=g.hands[first][0]["id"])
    assert g.order[g.turn] == foe


@pytest.mark.asyncio
async def test_truco_round_resolution_and_mao_de_onze(call):
    await mg.start_game("9", mg.StartIn(kind="truco", mode="mineiro"), Auth(1, 1))
    g = mg.games[9]
    g.cancel_timer()
    a, b, c2, d = g.order
    g.turn = g.leader = 0
    g.hands = {a: [c("4", "p", 1), c("5", "o", 11)], b: [c("3", "o", 2), c("5", "c", 12)], c2: [c("K", "o", 3), c("5", "e", 13)], d: [c("2", "o", 4), c("5", "p", 14)]}
    for u in (a, b, c2, d):
        await act(u, action="jogar", card=g.hands[u][0]["id"])
    assert g.rounds == [g.team(a)] and g.order[g.turn] == a, "o zap fez; quem fez abre a próxima"
    # mão de onze no mineiro é com 10
    g.points = [10, 4]
    g.deal()
    assert g.phase == "onze" and g.onze_team == 0
    mate_view = g.view(g.order[0])
    assert mate_view["partner"] and mate_view["partner"]["id"] == sid(g.order[2])
    assert g.view(g.order[1])["partner"] is None
    await act(g.order[0], action="onze_jogar")
    assert g.phase == "play" and g.value == 4 and g.no_raise


@pytest.mark.asyncio
async def test_truco_one_on_one_with_two_people(call):
    call[0].voice[9] = {1: {}, 2: {}}
    await mg.start_game("9", mg.StartIn(kind="truco"), Auth(1, 1))
    g = mg.games[9]
    assert sorted(g.order) == [1, 2]


# ------------------------------------------------------------------ Poker
def test_poker_hand_ranking():
    def r(s):
        return pk.best_hand(s.split())[0]

    assert r("Ah Kh Qh Jh Th 2c 3d")[0] == 9
    assert r("5c 4d 3h 2s Ac Kd Qh")[0] == 4 and r("5c 4d 3h 2s Ac Kd Qh")[1] == 3, "roda A-5"
    assert r("9c 9d 9h 4s 4c 2d 3h")[0] == 6
    assert r("Ac Ad 7h 7s Kc 2d 3h") > r("Ac Ad 7h 7s Qc 2d 3h"), "kicker decide"
    assert r("2h 7h 9h Jh Kh Ac Ad") > r("Ac Ad As Kh Qd 2c 3c"), "flush ganha de trinca"


@pytest.mark.asyncio
async def test_poker_blinds_turns_and_secret_cards(call):
    await mg.start_game("9", mg.StartIn(kind="poker"), Auth(1, 1))
    g = mg.games[9]
    assert g.pot() == 30 and g.current == 20
    v = g.view(g.to_act)
    assert len(v["hole"]) == 2 and all(s["cards"] is None for s in v["seats"])
    assert v["owe"] == 20 and v["min_to"] == 40
    with pytest.raises(HTTPException):
        await act(next(u for u in g.order if u != g.to_act), action="passar")
    # todo mundo paga, o big blind passa: abre o flop
    for _ in range(3):
        await act(g.to_act, action="pagar")
    assert g.to_act == g.bb_u
    await act(g.to_act, action="passar")
    assert g.street == "flop" and len(g.board) == 3 and g.pot() == 80


@pytest.mark.asyncio
async def test_poker_fold_to_one_wins_uncontested(call):
    await mg.start_game("9", mg.StartIn(kind="poker"), Auth(1, 1))
    g = mg.games[9]
    bb = g.bb_u
    for _ in range(3):
        await act(g.to_act, action="desistir")
    assert g.phase == "show" and g.chips[bb] == 1000 + 10


def test_poker_side_pots():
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
    # 1 tem a melhor mão mas só cobriu 100: leva 300; o resto vai para o melhor entre 2 e 3
    g.holes = {1: ["Ac", "Ad"], 2: ["Kc", "Kd"], 3: ["2h", "7s"]}
    g.board = ["As", "Kh", "9c", "4d", "3s"]
    g._showdown()
    assert g.chips[1] == 300 and g.chips[2] == 800 and g.chips[3] == 400


@pytest.mark.asyncio
async def test_poker_all_in_runs_the_board_and_busts(call):
    call[0].voice[9] = {1: {}, 2: {}}
    await mg.start_game("9", mg.StartIn(kind="poker"), Auth(1, 1))
    g = mg.games[9]
    first = g.to_act
    assert first == g.order[g.button], "no duelo o botão fala primeiro antes do flop"
    await act(first, action="allin")
    await act(g.to_act, action="pagar")
    assert len(g.board) == 5 and g.phase in ("end", "show")
    if g.phase == "end":
        assert g.winner and g.chips[g.winner] == 2000
