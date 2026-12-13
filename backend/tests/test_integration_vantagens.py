"""Vantagens de graça: tag do servidor, estilo e ícone de cargo, fundo do convite, link personalizado e mais figurinhas."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_tag_roles_vanity():
    from app import core
    from app.main import app

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"vtg-{tag}-{n}@example.invalid", "username": f"vtg{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                assert r.status_code == 200, r.text
                sessions.append(r.json())
            a, b, c = (int(s["user"]["id"]) for s in sessions)
            ha, hb, hc = ({"Authorization": f"Bearer {s['token']}"} for s in sessions)
            srv = (await client.post("/servers", headers=ha, json={"name": "Turma"})).json()["id"]
            code = (await client.post(f"/servers/{srv}/invites", headers=ha, json={})).json()["code"]
            await client.post(f"/invites/{code}/join", headers=hb)

            # tag: valida, só admin define, membro usa; quem não é do servidor não usa
            assert (await client.put(f"/servers/{srv}/tag", headers=ha, json={"text": "turma1"})).status_code == 400
            assert (await client.put(f"/servers/{srv}/tag", headers=hb, json={"text": "CDG"})).status_code == 403
            assert (await client.put("/users/me/tag", headers=hb, json={"server_id": srv})).status_code == 400, "ainda sem tag"
            r = await client.put(f"/servers/{srv}/tag", headers=ha, json={"text": "cdg", "icon": "🎮", "color": "#E0457B"})
            assert r.status_code == 200 and r.json()["tag"] == {"text": "CDG", "icon": "🎮", "color": "#e0457b"}
            me = (await client.put("/users/me/tag", headers=hb, json={"server_id": srv})).json()
            assert me["tag"] == {"server_id": srv, "text": "CDG", "icon": "🎮", "color": "#e0457b"}
            assert (await client.put("/users/me/tag", headers=hc, json={"server_id": srv})).status_code in (403, 404)
            # trocar a tag atualiza quem usa; quem sai perde a tag
            await client.put(f"/servers/{srv}/tag", headers=ha, json={"text": "CDGS", "icon": "⭐", "color": ""})
            assert (await client.get("/me", headers=hb)).json()["tag"]["text"] == "CDGS"
            await client.delete(f"/servers/{srv}/members/{b}", headers=hb)
            assert (await client.get("/me", headers=hb)).json()["tag"] is None
            # remover a tag do servidor tira de todo mundo
            await client.post(f"/invites/{code}/join", headers=hb)
            await client.put("/users/me/tag", headers=hb, json={"server_id": srv})
            await client.put(f"/servers/{srv}/tag", headers=ha, json={"text": ""})
            assert (await client.get("/me", headers=hb)).json()["tag"] is None

            # cargo com estilo, segunda cor e ícone
            r = await client.post(f"/servers/{srv}/roles", headers=ha, json={"name": "Lenda", "color": "#f0b232", "style": "gradient", "color2": "#E0457B", "icon": "👑"})
            rid = r.json()["id"]
            role = next(x for x in (await client.get(f"/servers/{srv}", headers=ha)).json()["roles"] if x["id"] == rid)
            assert (role["style"], role["color2"], role["icon"]) == ("gradient", "#e0457b", "👑")
            assert (await client.patch(f"/roles/{rid}", headers=ha, json={"style": "arco-iris"})).status_code == 400
            assert (await client.patch(f"/roles/{rid}", headers=ha, json={"style": "holo"})).status_code == 200

            # link personalizado: valida, é único, funciona como convite e não conta uso
            assert (await client.put(f"/servers/{srv}/vanity", headers=ha, json={"code": "-ruim"})).status_code == 400
            assert (await client.put(f"/servers/{srv}/vanity", headers=ha, json={"code": "app"})).status_code == 400
            assert (await client.put(f"/servers/{srv}/vanity", headers=ha, json={"code": code})).status_code == 409
            r = await client.put(f"/servers/{srv}/vanity", headers=ha, json={"code": "Turma-Boa"})
            assert r.status_code == 200 and r.json()["vanity"] == "turma-boa"
            other = (await client.post("/servers", headers=hc, json={"name": "Outra"})).json()["id"]
            assert (await client.put(f"/servers/{other}/vanity", headers=hc, json={"code": "turma-boa"})).status_code == 409
            prev = (await client.get("/invites/turma-boa")).json()
            assert prev["server"]["id"] == srv and prev["inviter"] is None and prev["server"]["background"] is None
            r = await client.post("/invites/turma-boa/join", headers=hc)
            assert r.status_code == 200 and r.json()["id"] == srv
            # pausar convites também pausa o link personalizado
            await client.patch(f"/servers/{srv}/acesso", headers=ha, json={"invites_paused": True})
            assert (await client.get("/invites/turma-boa")).status_code == 404
            await client.put(f"/servers/{srv}/vanity", headers=ha, json={"code": ""})
            await client.patch(f"/servers/{srv}/acesso", headers=ha, json={"invites_paused": False})
            assert (await client.get("/invites/turma-boa")).status_code == 404


def test_more_sticker_slots():
    from app.routes.extras2 import MAX_STICKERS

    assert MAX_STICKERS == 300
