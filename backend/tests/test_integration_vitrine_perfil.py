"""Conquistas em destaque no perfil: até 3, só as liberadas, e o selo e a placa de antes continuam até a pessoa escolher."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_showcase():
    from app import conquistas, core
    from app.main import app

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r = await client.post("/auth/register", json={
                "email": "vitrine@example.invalid", "username": "vitrine1", "display_name": "Bia", "password": "correct horse battery staple",
            })
            uid, h = int(r.json()["user"]["id"]), {"Authorization": f"Bearer {r.json()['token']}"}
            srv = await client.post("/servers", headers=h, json={"name": "Turma"})  # placa Fundador
            for code in ("ouvido", "mais99", "ecletico"):
                await conquistas.unlock_secret(uid, code)

            async def show(*items, status=200):
                r = await client.patch("/me", headers=h, json={"showcase": [{"plate": p, "mode": m} for p, m in items]})
                assert r.status_code == status, r.text
                return r.json()

            # antes de escolher: nada na vitrine, e o que já estava no perfil continua
            old = (await client.patch("/me", headers=h, json={"secret_badge": "ouvido", "flair": {"plate": "founder", "name": "neon"}})).json()
            assert old["showcase"] is None and old["secret_badge"]["code"] == "ouvido" and old["flair"]["plate"] == "founder"

            me = await show(("sempiedade", "selo"), ("founder", "placa"), ("ouvido", "selo"))
            assert [(x["plate"], x["mode"]) for x in me["showcase"]] == [("sempiedade", "selo"), ("founder", "placa"), ("ouvido", "selo")]
            assert me["showcase"][0]["at"] and "at" not in me["showcase"][1]
            assert me["secret_badge"] is None and me["flair"] == {"name": "neon"}
            # quem lê uma mensagem dela também recebe
            ch = next(c["id"] for c in srv.json()["channels"] if c["type"] == "text")
            msg = (await client.post(f"/channels/{ch}/messages", headers=h, json={"content": "oi"})).json()
            assert len(msg["author"]["showcase"]) == 3

            # os cinco lugares: a mesma pode ser destaque e selo, mas não duas vezes no mesmo
            me = await show(("ouvido", "destaque"), ("founder", "destaque"), ("ecletico", "destaque"), ("sempiedade", "placa"), ("ouvido", "selo"))
            assert [x["mode"] for x in me["showcase"]] == ["destaque"] * 3 + ["placa", "selo"]
            got = (await client.get("/me/conquistas", headers=h)).json()
            assert set(got["when"]) == {"ouvido", "mais99", "ecletico"} and got["selos"] == []
            await show(("ouvido", "destaque"), ("ouvido", "destaque"), status=400)
            await show(("ouvido", "selo"), ("founder", "selo"), ("sempiedade", "selo"), ("ecletico", "selo"), status=400)
            await show(("coruja", "selo"), status=400)
            await show(("ouvido", "gigante"), status=422)
            assert (await show())["showcase"] == []
            assert await core.pool().fetchval("SELECT showcase FROM users WHERE id = $1", uid) == "[]"
