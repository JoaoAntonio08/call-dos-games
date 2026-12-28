"""Conversa fixada e anotação: são de cada um, e a outra pessoa não fica sabendo."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_pin_and_note(monkeypatch):
    from app import core
    from app.main import app
    from app.realtime import hub
    from app.routes import pessoal

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"ps-{tag}-{n}@example.invalid", "username": f"ps{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            a, b, c = (s["user"]["id"] for s in sessions)
            sent: list = []

            async def fake_send(uids, kind, data):
                sent.append((list(uids), kind, data))

            ab = (await client.post("/dms", headers=h[0], json={"user_id": b})).json()["id"]
            ac = (await client.post("/dms", headers=h[0], json={"user_id": c})).json()["id"]
            srv = (await client.post("/servers", headers=h[0], json={"name": "Casa"})).json()
            monkeypatch.setattr(hub, "send", fake_send)

            async def pinned(n):
                return {d["id"] for d in (await client.get("/dms", headers=h[n])).json() if d["pinned"]}

            # ---- fixar: só para quem fixou, e só o próprio aparelho fica sabendo
            assert (await client.put(f"/dms/{ab}/fixar", headers=h[0])).json() == {"pinned": True}
            assert sent == [([int(a)], "dm_pin", {"id": ab, "pinned": True})]
            assert await pinned(0) == {ab} and await pinned(1) == set()
            assert (await client.put(f"/dms/{ab}/fixar", headers=h[2])).status_code == 404
            # canal de servidor não é conversa
            assert (await client.put(f"/dms/{srv['channels'][0]['id']}/fixar", headers=h[0])).status_code == 404
            monkeypatch.setattr(pessoal, "MAX_PINNED", 1)
            assert (await client.put(f"/dms/{ac}/fixar", headers=h[0])).status_code == 400
            assert (await client.put(f"/dms/{ab}/fixar", headers=h[0])).status_code == 200
            assert (await client.delete(f"/dms/{ab}/fixar", headers=h[0])).status_code == 200
            assert (await client.put(f"/dms/{ac}/fixar", headers=h[0])).status_code == 200
            assert await pinned(0) == {ac}

            # ---- anotação: só quem escreveu lê
            sent.clear()

            async def note(n, who):
                return (await client.get(f"/users/{who}", headers=h[n])).json()["note"]

            r = await client.put(f"/users/{b}/nota", headers=h[0], json={"text": "  joga de suporte  "})
            assert r.json() == {"note": "joga de suporte"}
            assert await note(0, b) == "joga de suporte"
            assert await note(1, b) == "" and await note(2, b) == "" and await note(1, a) == ""
            assert sent == []  # ninguém é avisado, nem a pessoa anotada
            export = (await client.get("/me/export", headers=h[0])).json()
            assert [x["texto"] for x in export["anotacoes"]] == ["joga de suporte"]
            assert (await client.get("/me/export", headers=h[1])).json()["anotacoes"] == []
            assert (await client.put(f"/users/{b}/nota", headers=h[0], json={"text": "x" * 501})).status_code == 400
            assert (await client.put(f"/users/{a}/nota", headers=h[0], json={"text": "eu"})).status_code == 404
            assert (await client.put("/users/1/nota", headers=h[0], json={"text": "ninguém"})).status_code == 404
            await client.put(f"/users/{b}/nota", headers=h[0], json={"text": " "})
            assert await note(0, b) == ""
