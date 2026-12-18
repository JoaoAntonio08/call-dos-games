"""Rabisco sem Fio: cada um mexe uma vez em cada corrente, frase e desenho se alternam, ninguém vê o
que não é dele antes da revelação, e o modo artístico espera todo mundo."""

from __future__ import annotations

import json

import pytest
from fastapi import HTTPException

from app import minigames as mg  # isort: skip  (carrega antes: os jogos importam a base dele)
from app import jogo_rabisco as rb
from app.core import Auth
from tests.test_minigames import call, views_of  # noqa: F401  (fixture da call de teste)

LINE = [{"color": "#111214", "size": 4, "pts": [0.1, 0.1, 0.9, 0.9]}]


async def act(uid, **kw):
    mg._last_act.clear()
    await mg.act_game("9", mg.ActIn(**kw), Auth(uid, 1))


async def start(**kw):
    await mg.start_game("9", mg.StartIn(kind="rabisco", **kw), Auth(1, 1))
    return mg.games[9]


async def play_step(g, make):
    """Todo mundo manda a sua parte da etapa e clica em Pronto."""
    for u in list(g.order):
        await act(u, **make(u))


def test_strokes_are_cleaned():
    got = rb.clean_strokes([
        {"color": "#111214", "size": 99, "pts": [1.5, -2, 0.33333, 0.5, 0.7]},
        {"color": "javascript:alert(1)", "size": 3, "pts": [0, 0, 1, 1]},
        {"color": "#5865F2", "size": 3, "pts": [0.2]},
    ])
    assert got == [{"color": "#111214", "size": 40.0, "pts": [1.0, 0.0, 0.3333, 0.5]}], "cor fora da paleta e traço sem ponto somem"
    big = [{"color": "#111214", "size": 3, "pts": [0.5] * 4000}] * 10
    assert sum(len(s["pts"]) for s in rb.clean_strokes(big)) <= rb.MAX_POINTS


@pytest.mark.asyncio
async def test_each_player_touches_each_chain_once_alternating_text_and_drawing(call):
    _, sent = call
    g = await start(mode="80", theme="45")
    assert g.n == 4 and g.phase == "write" and g.ends_at is not None
    # etapa 0: cada um escreve a frase da própria corrente
    await play_step(g, lambda u: {"action": "pronto", "text": f"frase {u}"})
    assert g.step == 1 and g.phase == "draw"
    # etapa 1: quem desenha recebe a frase da corrente de outra pessoa
    for u in g.order:
        c = g.chain_of(u)
        assert c != g.order.index(u), "ninguém desenha a própria frase"
        assert views_of(sent, u)[-1]["task"]["prompt"] == f"frase {g.order[c]}"
    v = views_of(sent, g.order[0])[-1]
    assert "frase" not in json.dumps({k: x for k, x in v.items() if k != "task"}), "a frase dos outros não vaza"
    await play_step(g, lambda u: {"action": "pronto", "strokes": LINE})
    assert g.phase == "write"
    task = views_of(sent, g.order[0])[-1]["task"]
    assert task["strokes"] and "prompt" not in task, "quem adivinha vê só o desenho, não a frase"
    await play_step(g, lambda u: {"action": "pronto", "text": f"palpite {u}"})
    await play_step(g, lambda u: {"action": "pronto", "strokes": LINE})
    assert g.phase == "reveal"
    # toda corrente tem uma etapa de cada pessoa
    for c in range(g.n):
        assert sorted(g.entries[(c, k)]["by"] for k in range(g.n)) == sorted(g.order)


@pytest.mark.asyncio
async def test_time_out_uses_the_draft_or_a_drawn_idea(call):
    g = await start(mode="60", theme="30")
    a, b = g.order[0], g.order[1]
    await act(a, action="rascunho", text="meu rascunho")
    await g.close_step()
    assert g.entries[(g.order.index(a), 0)]["text"] == "meu rascunho"
    assert g.entries[(g.order.index(b), 0)]["text"] in rb.IDEIAS, "quem não escreveu ganha uma ideia sorteada"
    await act(a, action="rascunho", strokes=LINE)
    await g.close_step()
    assert g.entries[(g.chain_of(a, 1), 1)]["strokes"] == LINE
    assert g.entries[(g.chain_of(b, 1), 1)]["strokes"] == [], "quem não desenhou passa um papel em branco"


@pytest.mark.asyncio
async def test_artistic_mode_has_no_clock_and_the_host_can_close_the_step(call):
    g = await start(mode="artistico")
    await play_step(g, lambda u: {"action": "pronto", "text": "x"})
    assert g.phase == "draw" and g.ends_at is None, "desenho sem relógio"
    await act(g.order[0], action="pronto", strokes=LINE)
    assert g.phase == "draw", "espera todo mundo"
    with pytest.raises(HTTPException):
        await act(2, action="proximo")  # só quem começou
    await act(1, action="proximo")
    assert g.phase == "write", "quem começou encerra a etapa de quem estiver demorando"


@pytest.mark.asyncio
async def test_reveal_goes_step_by_step_and_likes_count_points(call):
    _, sent = call
    g = await start()
    for k in range(g.n):
        if g.is_draw(k):
            await play_step(g, lambda u: {"action": "pronto", "strokes": LINE})
        else:
            await play_step(g, lambda u: {"action": "pronto", "text": f"t{u}"})
    assert g.phase == "reveal" and g.shown == 1
    with pytest.raises(HTTPException):
        await act(2, action="curtir", card=1)  # etapa 1 da corrente 0 ainda não apareceu
    await act(1, action="proximo")
    author = g.entries[(0, 1)]["by"]
    fan = next(u for u in g.order if u != author)
    await act(fan, action="curtir", card=1)
    assert g.score[author] == 1
    await act(fan, action="curtir", card=1)
    assert g.score[author] == 0, "curtir de novo desfaz"
    with pytest.raises(HTTPException):
        await act(author, action="curtir", card=1)  # o próprio rabisco não vale
    await act(fan, action="curtir", card=1)
    while g.phase == "reveal":
        await act(1, action="proximo")
    assert g.phase == "end"
    await act(3, action="ver", card=2)
    v3 = views_of(sent, 3)[-1]
    assert v3["chain"] == 2 and len(v3["shown"]) == g.n, "no fim cada um folheia as correntes"


@pytest.mark.asyncio
async def test_needs_three_and_someone_leaving_does_not_lock_the_step(call):
    h, _ = call
    g = await start()
    gone = next(u for u in g.order if u != 1)  # quem sai não é quem começou
    h.voice[9].pop(gone)
    h.user_voice.pop(gone)
    for u in g.order:
        if u != gone:
            await act(u, action="pronto", text="oi")
    assert g.step == 1, "quem saiu conta como pronto"
    h.voice[9][gone] = {"stream": False, "laugh": True}
    h.user_voice[gone] = 9
    await act(gone, action="rascunho", strokes=[])
    assert gone not in g.gone and gone not in g.ready, "quem cai e volta segue na partida"
    await mg.end_game("9", Auth(1, 1))
    for u in (2, 3, 4):
        h.voice[9].pop(u, None)
    with pytest.raises(HTTPException):
        await start()


@pytest.mark.asyncio
async def test_drafts_are_saved_quietly(call):
    _, sent = call
    g = await start()
    before = len(sent)
    await act(g.order[0], action="rascunho", text="segredo")
    assert len(sent) == before, "rascunho não manda a partida para todo mundo de novo"
    await act(g.order[0], action="pronto", text="segredo")
    assert len(sent) > before and "segredo" not in json.dumps(views_of(sent, g.order[1])[-1])


@pytest.mark.asyncio
async def test_likes_close_when_the_result_is_out(call):
    """Auditoria c61952a: curtir depois do fim mudava o placar de uma vitória já dada."""
    g = await start()
    for k in range(g.n):
        if g.is_draw(k):
            await play_step(g, lambda u: {"action": "pronto", "strokes": LINE})
        else:
            await play_step(g, lambda u: {"action": "pronto", "text": f"t{u}"})
    while g.phase == "reveal":
        await act(1, action="proximo")
    assert g.phase == "end"
    before = dict(g.score)
    author = g.entries[(0, 1)]["by"]
    fan = next(u for u in g.order if u != author)
    with pytest.raises(HTTPException):
        await act(fan, action="curtir", card=1)
    assert g.score == before
