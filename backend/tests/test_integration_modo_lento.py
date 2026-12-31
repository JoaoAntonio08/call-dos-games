"""Modo lento: quem espera, quem não espera e os atalhos que não valem."""

from __future__ import annotations

import asyncio
import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_slow_mode():
    from app import core, moderacao
    from app.main import app

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2):
                r = await client.post("/auth/register", json={
                    "email": f"ml-{tag}-{n}@example.invalid", "username": f"ml{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            client.cookies.clear()
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            b = int(sessions[1]["user"]["id"])
            db = core.pool()
            srv = (await client.post("/servers", headers=h[0], json={"name": "Casa"})).json()
            server = int(srv["id"])
            await db.execute("INSERT INTO members (server_id, user_id) VALUES ($1, $2)", server, b)
            text = next(x["id"] for x in srv["channels"] if x["type"] == "text")

            async def say(n, content="oi"):
                return await client.post(f"/channels/{text}/messages", headers=h[n], json={"content": content})

            async def slow(n, seconds):
                return await client.patch(f"/channels/{text}", headers=h[n], json={"slow_seconds": seconds})

            assert (await slow(1, 30)).status_code == 403
            assert (await slow(0, 7)).status_code == 400
            assert (await slow(0, 30)).json()["slow_seconds"] == 30

            # membro: uma passa, a outra espera; mesmo mandando juntas
            got = sorted(r.status_code for r in await asyncio.gather(say(1), say(1), say(1)))
            assert got == [200, 429, 429]
            r = await say(1)
            assert "Modo lento: espere " in r.text
            # atalhos: votação, encaminhar e agendar contam igual
            mid = (await say(0)).json()["id"]
            assert (await client.post(f"/messages/{mid}/encaminhar", headers=h[1], json={"channel_id": text, "comment": ""})).status_code == 429
            assert (await client.post(f"/channels/{text}/polls", headers=h[1], json={"question": "?", "options": ["a", "b"]})).status_code == 429
            assert (await say(1, "/votar qual? | a | b")).status_code == 429
            # mensagem recusada por outro motivo não gasta a vez; dono não espera
            assert [(await say(0)).status_code for _ in range(3)] == [200] * 3

            # quem modera também não espera
            role = core.new_id()
            await db.execute("INSERT INTO roles (id, server_id, name, perms) VALUES ($1, $2, 'mod', '{fixar}')", role, server)
            await db.execute("INSERT INTO member_roles (server_id, user_id, role_id) VALUES ($1, $2, $3)", server, b, role)
            assert [(await say(1)).status_code for _ in range(2)] == [200] * 2
            await db.execute("DELETE FROM member_roles WHERE user_id = $1", b)

            # passou o tempo, volta a poder; desligou, acabou
            moderacao._slow_until.clear()
            assert (await say(1)).status_code == 200
            assert (await say(1)).status_code == 429
            await slow(0, 0)
            assert [(await say(1)).status_code for _ in range(2)] == [200] * 2
