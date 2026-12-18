"""Só Que Não: baralho próprio dentro dos limites, respostas anônimas até o fim do voto, ninguém vota em si,
modos livre/cartas/misto, e o baralho da turma (criar, apagar, denunciar) com o aviso antes da primeira carta."""

from __future__ import annotations

import json
import os

import httpx
import pytest
from fastapi import HTTPException

from app import minigames as mg  # isort: skip  (carrega antes: os jogos importam a base dele)
from app import cartas_so_que_nao as cartas
from app import jogo_so_que_nao as sq
from app.core import Auth, sid
from app.routes.baralho import clean_card
from tests.test_minigames import call, views_of  # noqa: F401  (fixture da call de teste)


async def act(uid, **kw):
    mg._last_act.clear()
    await mg.act_game("9", mg.ActIn(**kw), Auth(uid, 1))


async def start(**kw):
    await mg.start_game("9", mg.StartIn(kind="soquenao", **kw), Auth(1, 1))
    return mg.games[9]


def test_own_deck_is_big_unique_and_fits():
    assert len(cartas.FRASES) >= 120 and len(cartas.RESPOSTAS) >= 300
    assert len(set(cartas.FRASES)) == len(cartas.FRASES) and len(set(cartas.RESPOSTAS)) == len(cartas.RESPOSTAS)
    assert all(f.count("___") <= 1 and len(f) <= 120 for f in cartas.FRASES)
    assert all(0 < len(r) <= 80 and "___" not in r for r in cartas.RESPOSTAS)


def test_card_cleanup():
    assert clean_card("frase", "  Meu   chefe ____ demais  ") == "Meu chefe ___ demais"
    assert clean_card("resposta", " uma  pizza ") == "uma pizza"
    for kind, text in (("frase", "a ___ b ___"), ("resposta", "x" * 81), ("frase", " "), ("outra", "oi")):
        with pytest.raises(HTTPException):
            clean_card(kind, text)


@pytest.mark.asyncio
async def test_answers_stay_anonymous_until_the_vote_ends(call):
    _, sent = call
    g = await start(mode="livre", rounds=5)
    assert g.phase == "answer" and g.hands[1] == [], "modo livre não tem mão"
    with pytest.raises(HTTPException):
        await act(1, action="responder", card=0)  # livre é só escrevendo
    for u in (1, 2, 3):
        await act(u, action="responder", text=f"resposta secreta {u}")
    v4 = views_of(sent, 4)[-1]
    assert "resposta secreta" not in json.dumps(v4), "ninguém vê as respostas antes da votação"
    await act(4, action="responder", text="quarta")
    assert g.phase == "vote"
    v2 = views_of(sent, 2)[-1]
    assert "by" not in json.dumps(v2["entries"]) and sum(e["mine"] for e in v2["entries"]) == 1, "na votação não tem autor"
    own = next(i for i, e in enumerate(g.entries) if e["by"] == 2)
    with pytest.raises(HTTPException):
        await act(2, action="votar", card=own)
    target = next(i for i, e in enumerate(g.entries) if e["by"] == 1)
    for u in (2, 3, 4):
        await act(u, action="votar", card=target)
    other = next(i for i, e in enumerate(g.entries) if e["by"] == 2)
    await act(1, action="votar", card=other)
    assert g.phase == "result" and g.score[1] == 3 and g.score[2] == 1
    res = views_of(sent, 3)[-1]["entries"]
    assert {e["by"] for e in res} == {sid(u) for u in (1, 2, 3, 4)}, "depois do voto aparece quem escreveu"


@pytest.mark.asyncio
async def test_cards_mode_uses_the_hand_and_refills_it(call):
    g = await start(mode="cartas", rounds=5)
    assert all(len(g.hands[u]) == 7 for u in g.order)
    with pytest.raises(HTTPException):
        await act(1, action="responder", text="escrito")  # cartas é só com a mão
    picked = g.hands[1][2][0]
    await act(1, action="responder", card=2)
    assert g.answers[1]["text"] == picked
    await act(1, action="desfazer")
    await act(1, action="responder", card=2)
    await g.close_answers()
    assert picked not in [t for t, _ in g.hands[1]] and len(g.hands[1]) == 6
    await g.finish_round()
    await act(1, action="proxima")
    assert len(g.hands[1]) == 7, "a mão completa na rodada seguinte"


@pytest.mark.asyncio
async def test_mixed_mode_takes_both_and_the_game_ends_with_a_winner(call):
    g = await start(mode="misto", rounds=5)
    assert len(g.hands[1]) == 5
    while g.phase != "end":
        await act(1, action="responder", card=0)
        await act(2, action="responder", text="do zero")
        await g.close_answers()
        for u in (2, 3, 4):
            target = next(i for i, e in enumerate(g.entries) if e["by"] != u)
            await act(u, action="votar", card=target)
        await g.finish_round()
        if g.phase == "result":
            await act(1, action="proxima")
    assert g.round == 5 and max(g.score.values()) > 0


@pytest.mark.asyncio
async def test_lonely_answer_skips_the_vote_and_watchers_cannot_play(call):
    h, _ = call
    g = await start(mode="livre", rounds=5)
    await act(1, action="responder", text="só eu")
    await g.close_answers()
    assert g.phase == "result" and g.notice and not g.gained
    with pytest.raises(HTTPException):
        await act(99, action="responder", text="oi")
    with pytest.raises(HTTPException):
        await start(mode="livre", rounds=7)  # rodadas fora das opções
    await mg.end_game("9", Auth(1, 1))
    with pytest.raises(HTTPException):
        await start(mode="livre", rounds=5, theme="turma")  # a call de teste não é de servidor


# ------------------------------------------------------------------ baralho da turma (precisa do banco)
integration = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


async def _people(client, n: int):
    from app import core

    tag = core.new_id()
    out = []
    for i in range(n):
        r = await client.post("/auth/register", json={
            "email": f"sqn-{tag}-{i}@example.invalid", "username": f"sqn{tag % 10**8}{i}",
            "display_name": f"Pessoa {i}", "password": "correct horse battery staple",
        })
        assert r.status_code == 200, r.text
        s = r.json()
        out.append((int(s["user"]["id"]), {"Authorization": f"Bearer {s['token']}"}))
    return out


@integration
@pytest.mark.asyncio
async def test_class_deck_notice_author_delete_and_report():
    from app.main import app
    from app import realtime

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            (admin, ha), (bia, hb), (_, hc) = await _people(client, 3)
            srv = (await client.post("/servers", headers=ha, json={"name": "Turma"})).json()["id"]
            code = (await client.post(f"/servers/{srv}/invites", headers=ha, json={})).json()["code"]
            for h in (hb, hc):
                assert (await client.post(f"/invites/{code}/join", headers=h, json={})).status_code == 200
            card = {"kind": "resposta", "text": "o churrasco da firma"}
            r = await client.post(f"/servers/{srv}/baralho", headers=hb, json=card)
            assert r.status_code == 400 and "aviso" in r.json()["error"], "primeiro lê o aviso"
            assert (await client.get(f"/servers/{srv}/baralho", headers=hb)).json()["noticed"] is False
            await client.post("/baralho/aviso", headers=hb)
            made = (await client.post(f"/servers/{srv}/baralho", headers=hb, json=card)).json()
            assert made["author"]["name"] == "Pessoa 1"
            assert (await client.post(f"/servers/{srv}/baralho", headers=hb, json={**card, "text": "O  CHURRASCO da firma"})).status_code == 409
            # quem não é do servidor não vê nada
            (_, hx), = await _people(client, 1)
            assert (await client.get(f"/servers/{srv}/baralho", headers=hx)).status_code == 404
            # outro membro não apaga; denuncia (e o admin fica sabendo)
            assert (await client.delete(f"/servers/{srv}/baralho/{made['id']}", headers=hc)).status_code == 403
            sent = []
            orig = realtime.hub.send

            async def spy(users, event, data):
                sent.append((list(users), event))
                await orig(users, event, data)

            realtime.hub.send = spy
            try:
                assert (await client.post(f"/servers/{srv}/baralho/{made['id']}/denunciar", headers=hc, json={"reason": "pesado"})).status_code == 200
            finally:
                realtime.hub.send = orig
            assert ([admin], "deck_report") in sent
            assert (await client.post(f"/servers/{srv}/baralho/{made['id']}/denunciar", headers=hb, json={})).status_code == 400, "a própria carta se apaga, não se denuncia"
            mine = (await client.get(f"/servers/{srv}/baralho", headers=hc)).json()["cards"][0]
            assert mine["reported"] and "reports" not in mine, "só admin vê o número de denúncias"
            seen = (await client.get(f"/servers/{srv}/baralho", headers=ha)).json()["cards"][0]
            assert seen["reports"] == 1 and seen["reasons"] == ["pesado"]
            # admin mantém (limpa a denúncia) e depois apaga
            await client.delete(f"/servers/{srv}/baralho/{made['id']}/denuncias", headers=ha)
            assert (await client.get(f"/servers/{srv}/baralho", headers=ha)).json()["cards"][0]["reports"] == 0
            assert (await client.delete(f"/servers/{srv}/baralho/{made['id']}", headers=ha)).status_code == 200
            assert (await client.get(f"/servers/{srv}/baralho", headers=ha)).json()["cards"] == []
            assert bia


@integration
@pytest.mark.asyncio
async def test_class_deck_feeds_the_game():
    from app.core import pool
    from app.main import app

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            (admin, ha), = await _people(client, 1)
            srv = int((await client.post("/servers", headers=ha, json={"name": "Turma"})).json()["id"])
            await client.post("/baralho/aviso", headers=ha)
            for i in range(3):
                await client.post(f"/servers/{srv}/baralho", headers=ha, json={"kind": "frase", "text": f"Frase da turma {i} ___"})
            g = sq.SoQueNao(1, admin, [admin, 2, 3], srv)
            g.setup({"mode": "livre", "theme": "turma", "rounds": 5})
            with pytest.raises(HTTPException):
                await g.preload()  # 3 frases não dão 5 rodadas
            g.setup({"mode": "livre", "theme": "tudo", "rounds": 5})
            await g.preload()
            texts = {t for t, _ in g.prompt_pool + [g.prompt]}
            assert {f"Frase da turma {i} ___" for i in range(3)} <= texts
            turma = [(t, a) for t, a in g.prompt_pool + [g.prompt] if t.startswith("Frase da turma")]
            assert all(a == admin for _, a in turma), "carta da turma lembra quem escreveu"
            g.retire()
            await pool().execute("DELETE FROM servers WHERE id = $1", srv)


@pytest.mark.asyncio
async def test_rematch_with_a_deck_exactly_the_size_of_the_match(call):
    """Auditoria c61952a: 5 frases e 5 rodadas esgotavam o monte e a revanche quebrava (IndexError)."""
    g = sq.SoQueNao(9, 1, [1, 2, 3, 4], None)
    g.setup({"mode": "livre", "rounds": 5})
    g.all_prompts = [(f"Frase {i} ___", None) for i in range(5)]
    g.all_answers = []
    g.restart()
    for _ in range(2):  # a partida e a revanche
        seen = set()
        while g.phase != "end":
            seen.add(g.prompt[0])
            await g.finish_round()
            if g.phase == "result":
                g.start_round()
        assert len(seen) == 5, "cada frase do baralho sai uma vez por partida"
        g.restart()
        assert g.phase == "answer" and g.round == 1
    g.retire()
