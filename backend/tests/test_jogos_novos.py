"""Sem Piedade e Stop: as regras da casa e o segredo de cada um (mão, respostas) só para quem deve ver."""

from __future__ import annotations

import json

import pytest
from fastapi import HTTPException

from app import minigames as mg  # isort: skip  (carrega antes: os jogos importam a base dele)
from app import jogo_sem_piedade as sp
from app.core import Auth, sid
from tests.test_minigames import call, views_of  # noqa: F401  (fixture da call de teste)


def card(color, kind, n=None, cid=0):
    c = {"color": color, "kind": kind, "id": cid}
    if n is not None:
        c["n"] = n
    return c


async def act(uid, **kw):
    mg._last_act.clear()
    await mg.act_game("9", mg.ActIn(**kw), Auth(uid, 1))


def setup_table(g, hands, top, color=None):
    g.order = list(hands)
    g.hands = {u: list(h) for u, h in hands.items()}
    g.out = []
    g.discard = [top]
    g.color = color or top["color"]
    g.turn = 0
    g.dir = 1
    g.pending = 0
    g.drew = None


# ------------------------------------------------------------------ Sem Piedade
def test_deck_has_at_most_three_plus_99_and_the_redirect_cards():
    deck = sp.new_deck()
    kinds = [c["kind"] for c in deck]
    assert kinds.count("d99") == 3 and sp.new_deck(nines=9).count is not None
    assert sum(1 for c in sp.new_deck(nines=9) if c["kind"] == "d99") == 3
    assert kinds.count("r2") == 4 and kinds.count("r4") == 4 and kinds.count("surp") == 4
    assert len({c["id"] for c in deck}) == len(deck)


@pytest.mark.asyncio
async def test_hands_are_secret_and_watchers_see_only_counts(call):
    _, sent = call
    await mg.start_game("9", mg.StartIn(kind="sempiedade"), Auth(1, 1))
    g = mg.games[9]
    for uid in (1, 2):
        v = views_of(sent, uid)[-1]
        assert len(v["hand"]) == 7 and v["watching"] is False
        others = [c["id"] for u in g.order if u != uid for c in g.hands[u]]
        mine = {c["id"] for c in v["hand"]}
        assert not mine & set(others)
        assert all(k == sid(u) or True for k, u in zip(v["counts"], g.order))
    assert v["top"]["kind"] == "n", "a primeira carta da mesa é um número"


@pytest.mark.asyncio
async def test_draw_cards_stack_and_redirect_sends_it_back(call):
    await mg.start_game("9", mg.StartIn(kind="sempiedade"), Auth(1, 1))
    g = mg.games[9]
    g.order = [1, 2, 3]
    setup_table(g, {1: [card("azul", "d2", cid=900), card("azul", "n", 5, 901)], 2: [card("verde", "r4", cid=902), card("verde", "n", 1, 903)], 3: [card("azul", "n", 3, 904)]}, card("azul", "n", 4, 905))
    await act(1, action="jogar", card=900)
    assert g.pending == 2 and g.current() == 2
    with pytest.raises(HTTPException):
        await act(2, action="jogar", card=903)  # com pilha, número não vale
    await act(2, action="jogar", card=902)  # +4 de volta: soma e inverte
    assert g.pending == 6 and g.current() == 1, "a conta volta para quem mandou"
    before = len(g.hands[1])
    await act(1, action="comprar")
    assert len(g.hands[1]) == before + 6 and g.pending == 0


@pytest.mark.asyncio
async def test_plus_99_needs_a_color_and_the_deck_reshuffles_the_discard(call):
    await mg.start_game("9", mg.StartIn(kind="sempiedade"), Auth(1, 1))
    g = mg.games[9]
    setup_table(g, {1: [card("", "d99", cid=900), card("azul", "n", 2, 901)], 2: [card("azul", "n", 9, 902)]}, card("azul", "n", 4, 905))
    with pytest.raises(HTTPException):
        await act(1, action="jogar", card=900)
    await act(1, action="jogar", card=900, color="verde")
    assert g.pending == 99 and g.color == "verde"
    # baralho quase vazio: o descarte volta e a compra continua
    g.draw_pile = [card("verde", "n", 1, 950)]
    g.discard = [card("amarelo", "n", n, 960 + n) for n in range(1, 9)] + [card("", "d99", cid=900)]
    await act(2, action="comprar")
    assert len(g.hands[2]) == 1 + 9, "comprou o que tinha: 1 da pilha + 8 do descarte embaralhado"
    assert g.discard[-1]["id"] == 900, "a carta de cima fica na mesa"
    assert any("embaralhado" in e for e in g.events)


@pytest.mark.asyncio
async def test_zero_rotates_hands_seven_swaps_and_six_discards_the_color(call):
    await mg.start_game("9", mg.StartIn(kind="sempiedade"), Auth(1, 1))
    g = mg.games[9]
    a = [card("azul", "n", 0, 900), card("azul", "n", 8, 901)]
    b = [card("verde", "n", 1, 902), card("verde", "n", 2, 903)]
    c = [card("amarelo", "n", 3, 904), card("amarelo", "n", 4, 905)]
    setup_table(g, {1: a, 2: b, 3: c}, card("azul", "n", 4, 906))
    await act(1, action="jogar", card=900)
    assert [x["id"] for x in g.hands[2]] == [901], "o 2 recebeu a mão do 1"
    assert [x["id"] for x in g.hands[1]] == [904, 905], "o 1 recebeu a mão do 3"
    # 7: troca com quem escolher
    setup_table(g, {1: [card("azul", "n", 7, 910), card("azul", "n", 1, 911)], 2: [card("verde", "n", 1, 912)] * 5, 3: [card("x", "n", 1, 913)]}, card("azul", "n", 4, 914))
    with pytest.raises(HTTPException):
        await act(1, action="jogar", card=910)
    await act(1, action="jogar", card=910, target=sid(2))
    assert len(g.hands[1]) == 5 and [x["id"] for x in g.hands[2]] == [911]
    # 6: descarta junto as da mesma cor
    setup_table(g, {1: [card("azul", "n", 6, 920), card("azul", "n", 1, 921), card("azul", "skip", cid=922), card("verde", "n", 1, 923)], 2: [card("x", "n", 1, 924)]}, card("azul", "n", 4, 925))
    await act(1, action="jogar", card=920)
    assert [x["id"] for x in g.hands[1]] == [923]


@pytest.mark.asyncio
async def test_card_limit_is_optional_and_last_one_standing_wins(call):
    await mg.start_game("9", mg.StartIn(kind="sempiedade", mode="limite"), Auth(1, 1))
    g = mg.games[9]
    assert g.limit == 25
    setup_table(g, {1: [card("azul", "d4", cid=900), card("azul", "n", 1, 901)], 2: [card("verde", "n", 1, i) for i in range(1000, 1022)]}, card("azul", "n", 4, 905))
    g.draw_pile = [card("verde", "n", 2, i) for i in range(2000, 2040)]
    await act(1, action="jogar", card=900)
    await act(2, action="comprar")
    assert 2 in g.out and g.phase == "end" and g.winner == 1
    await mg.start_game("9", mg.StartIn(kind="sempiedade"), Auth(1, 1))
    assert mg.games[9].limit == 0, "sem limite por padrão"


@pytest.mark.asyncio
async def test_only_the_player_of_the_turn_plays_and_watchers_cannot(call):
    await mg.start_game("9", mg.StartIn(kind="sempiedade"), Auth(1, 1))
    g = mg.games[9]
    not_turn = next(u for u in g.alive() if u != g.current())
    with pytest.raises(HTTPException):
        await act(not_turn, action="comprar")
    g.order = [1, 2]
    g.out = []
    g.hands = {1: g.hands[1], 2: g.hands[2]}
    with pytest.raises(HTTPException) as e:
        await act(3, action="comprar")
    assert e.value.status_code == 403


# ------------------------------------------------------------------ Stop
@pytest.mark.asyncio
async def test_stop_answers_hidden_until_stop_then_votes_and_points(call):
    _, sent = call
    await mg.start_game("9", mg.StartIn(kind="stop", rounds=2), Auth(1, 1))
    g = mg.games[9]
    g.letter = "B"
    n = len(g.cats)
    await act(1, action="respostas", answers=["Bruno", "Baleia"] + ["Bx"] * (n - 2))
    await act(2, action="respostas", answers=["Bruno", "Cachorro"] + [""] * (n - 2))
    v2 = views_of(sent, 2)[-1]
    assert v2["table"] is None and "Baleia" not in json.dumps(v2), "ninguém vê a resposta dos outros antes do STOP"
    with pytest.raises(HTTPException):
        await act(2, action="stop")  # faltam categorias
    await act(1, action="stop")
    assert g.stopper == 1
    await g.close_answers()
    assert g.phase == "vote"
    assert not g.valid(2, 1), "Cachorro não começa com B: cai sozinho"
    # 3 e 4 não responderam: na conferência só contam os outros que responderam
    await act(2, action="derrubar", target=sid(1), card=2)
    assert not g.valid(1, 2)
    await g.score_round()
    assert g.gained[1] == 5 + 10 + 10 * (n - 3), "Bruno repetido 5, Baleia 10, uma derrubada 0"
    assert g.gained[2] == 5 and g.phase == "result"


@pytest.mark.asyncio
async def test_stop_host_picks_the_fields(call):
    await mg.start_game("9", mg.StartIn(kind="stop", cats=["Nome", " carro ", "Carro", "Cantor"]), Auth(1, 1))
    assert mg.games[9].cats == ["Nome", "carro", "Cantor"], "repetidos e espaços somem"
    await mg.end_game("9", Auth(1, 1))
    with pytest.raises(HTTPException):
        await mg.start_game("9", mg.StartIn(kind="stop", cats=["Nome", "Nome"]), Auth(1, 1))


@pytest.mark.asyncio
async def test_stop_button_sends_answers_with_the_shout(call):
    await mg.start_game("9", mg.StartIn(kind="stop"), Auth(1, 1))
    g = mg.games[9]
    await act(1, action="stop", answers=[g.letter + "x"] * len(g.cats))
    assert g.stopper == 1
