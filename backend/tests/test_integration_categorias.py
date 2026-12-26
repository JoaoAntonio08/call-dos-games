"""Categorias de canais: criar, arrumar a ordem inteira de uma vez, renomear e apagar (os canais ficam)."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_categories_and_layout():
    from app import core
    from app.main import app

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2):
                r = await client.post("/auth/register", json={
                    "email": f"cat-{tag}-{n}@example.invalid", "username": f"cat{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                assert r.status_code == 200, r.text
                sessions.append(r.json())
            ha, hb = ({"Authorization": f"Bearer {s['token']}"} for s in sessions)
            srv = (await client.post("/servers", headers=ha, json={"name": "Turma"})).json()
            s = srv["id"]
            code = (await client.post(f"/servers/{s}/invites", headers=ha, json={})).json()["code"]
            assert (await client.post(f"/invites/{code}/join", headers=hb)).status_code == 200

            # criar: só quem administra; nome vazio não passa
            assert (await client.post(f"/servers/{s}/categories", headers=hb, json={"name": "Conversa"})).status_code == 403
            assert (await client.post(f"/servers/{s}/categories", headers=ha, json={"name": "   "})).status_code == 400
            boas = (await client.post(f"/servers/{s}/categories", headers=ha, json={"name": "Boas-vindas"})).json()["id"]
            conversa = (await client.post(f"/servers/{s}/categories", headers=ha, json={"name": "  Conversa  "})).json()["id"]
            geral = (await client.post(f"/servers/{s}/channels", headers=ha, json={"type": "text", "name": "geral", "category_id": conversa})).json()
            assert geral["category_id"] == conversa
            assert (await client.post(f"/servers/{s}/channels", headers=ha, json={"type": "text", "name": "x", "category_id": "1"})).status_code == 400

            full = (await client.get(f"/servers/{s}", headers=ha)).json()
            assert [c["name"] for c in sorted(full["categories"], key=lambda c: c["position"])] == ["Boas-vindas", "Conversa"]
            ids = [c["id"] for c in full["channels"]]

            # arrumar: Conversa antes de Boas-vindas e todos os canais na Conversa, em ordem invertida
            layout = {"categories": [conversa, boas], "channels": [{"id": i, "category_id": conversa} for i in reversed(ids)]}
            assert (await client.put(f"/servers/{s}/layout", headers=hb, json=layout)).status_code == 403
            r = await client.put(f"/servers/{s}/layout", headers=ha, json=layout)
            assert r.status_code == 200, r.text
            full = (await client.get(f"/servers/{s}", headers=ha)).json()
            assert [c["id"] for c in sorted(full["categories"], key=lambda c: c["position"])] == [conversa, boas]
            assert [c["id"] for c in sorted(full["channels"], key=lambda c: c["position"])] == list(reversed(ids))
            assert {c["category_id"] for c in full["channels"]} == {conversa}

            # lista incompleta ou com coisa de fora: recusa sem mexer em nada
            assert (await client.put(f"/servers/{s}/layout", headers=ha, json={**layout, "channels": layout["channels"][1:]})).status_code == 409
            assert (await client.put(f"/servers/{s}/layout", headers=ha, json={**layout, "categories": [conversa]})).status_code == 409

            # renomear e apagar: os canais da categoria apagada continuam, sem categoria
            assert (await client.patch(f"/categories/{conversa}", headers=hb, json={"name": "Papo"})).status_code == 403
            assert (await client.patch(f"/categories/{conversa}", headers=ha, json={"name": "Papo"})).json()["name"] == "Papo"
            assert (await client.delete(f"/categories/{conversa}", headers=ha)).status_code == 200
            full = (await client.get(f"/servers/{s}", headers=ha)).json()
            assert [c["id"] for c in full["categories"]] == [boas]
            assert len(full["channels"]) == len(ids) and all(c["category_id"] is None for c in full["channels"])


@pytest.mark.asyncio
async def test_top_shortcuts_order_and_hidden():
    from app import core
    from app.main import app

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2):
                r = await client.post("/auth/register", json={
                    "email": f"atalho-{tag}-{n}@example.invalid", "username": f"at{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            ha, hb = ({"Authorization": f"Bearer {s['token']}"} for s in sessions)
            s = (await client.post("/servers", headers=ha, json={"name": "Turma"})).json()["id"]
            code = (await client.post(f"/servers/{s}/invites", headers=ha, json={})).json()["code"]
            await client.post(f"/invites/{code}/join", headers=hb)
            full = (await client.get(f"/servers/{s}", headers=ha)).json()
            assert full["page_order"] == [] and full["pages_hidden"] == []

            body = {"page_order": ["guia", "fantasy", "hall"], "pages_hidden": ["noites", "noites"]}
            assert (await client.patch(f"/servers/{s}", headers=hb, json=body)).status_code == 403
            assert (await client.patch(f"/servers/{s}", headers=ha, json={"pages_hidden": ["cassino"]})).status_code == 400
            assert (await client.patch(f"/servers/{s}", headers=ha, json=body)).status_code == 200
            full = (await client.get(f"/servers/{s}", headers=hb)).json()
            assert full["page_order"] == ["guia", "fantasy", "hall"] and full["pages_hidden"] == ["noites"]
