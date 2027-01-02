"""Tela de consentimento: o aceite fica na conta, e é ele que decide se a risada da pessoa pode virar clipe."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_consent():
    from app import core, minigames, realtime
    from app.main import app
    from app.realtime import hub
    from app.routes.users import PRIVACY_VERSION

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            tag = core.new_id()
            h, ids = [], []
            for n in (1, 2):
                r = (await client.post("/auth/register", json={
                    "email": f"co-{tag}-{n}@example.invalid", "username": f"co{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })).json()
                h.append({"Authorization": f"Bearer {r['token']}"})
                ids.append(int(r["user"]["id"]))
            client.cookies.clear()
            srv = (await client.post("/servers", headers=h[0], json={"name": "Casa"})).json()
            await core.pool().execute("INSERT INTO members (server_id, user_id) VALUES ($1, $2)", int(srv["id"]), ids[1])
            voice = next(c["id"] for c in srv["channels"] if c["type"] == "voice")

            async def accept(n, laugh=True, version=PRIVACY_VERSION):
                return await client.post("/me/privacidade", headers=h[n], json={"version": version, "laugh_ok": laugh})

            async def join(n, laugh=True):
                await realtime.handle(ids[n], None, {"op": "voice", "channel_id": voice, "mic": True, "laugh": laugh})
                return hub.voice[int(voice)][ids[n]]["laugh"]

            # conta nova: não aceitou nada, e o aparelho dizer que sim não basta
            me = (await client.get("/me", headers=h[0])).json()
            assert me["privacy_version"] == 0 and me["laugh_ok"] is False
            assert await join(0) is False
            # outra versão da tela não vale
            assert (await accept(0, version=PRIVACY_VERSION + 1)).status_code == 409
            me = (await accept(0)).json()
            assert me["privacy_version"] == PRIVACY_VERSION and me["laugh_ok"] is True
            assert await core.pool().fetchval("SELECT privacy_at > now() - interval '1 minute' FROM users WHERE id = $1", ids[0])
            # aceitou a tela, mas sem o clipe de risada
            me = (await accept(1, laugh=False)).json()
            assert me["privacy_version"] == PRIVACY_VERSION and me["laugh_ok"] is False

            assert await join(0) is True and await join(1) is False
            assert not minigames.laugh_allowed(int(voice))
            assert (await client.patch("/me", headers=h[1], json={"laugh_ok": True})).json()["laugh_ok"] is True
            assert await join(1) is True and minigames.laugh_allowed(int(voice))
            # desligou em outro aparelho: a call sabe na hora, sem perder o resto do estado
            turn = hub.clip_turn[int(voice)]
            assert (await client.patch("/me", headers=h[1], json={"laugh_ok": False})).status_code == 200
            st = hub.voice[int(voice)][ids[1]]
            assert st["laugh"] is False and st["mic"] is True and hub.clip_turn[int(voice)] > turn
            assert await join(1) is False and not minigames.laugh_allowed(int(voice))
            # os outros não veem o aceite de ninguém no perfil
            assert "privacy_version" not in (await client.get(f"/users/{ids[0]}", headers=h[1])).text
            assert "deixa_clipe_de_risada" in (await client.get("/me/export", headers=h[0])).text
            for u in ids:
                await hub.set_voice(u, None, {})
