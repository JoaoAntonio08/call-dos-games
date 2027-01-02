"""Modo lento: quem espera, quem não espera e os atalhos que não valem."""

from __future__ import annotations

import asyncio
import os
from datetime import datetime, timedelta, timezone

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

            # comando privado recusado na hora de gravar não devolve a vez da mensagem de antes; a recusada de verdade devolve a dela
            from fastapi import HTTPException

            from app.routes import messages

            sent = messages.post_message

            async def refuse(*_a, **_k):
                raise HTTPException(409, "sumiu")

            messages.post_message = refuse
            try:
                private = await client.post(f"/channels/{text}/messages", headers=h[1], json={"content": "/ajuda"})
                assert private.status_code == 409 and (await say(1)).status_code == 429
                moderacao._slow_until.clear()
                assert (await say(1)).status_code == 409 and not moderacao._slow_until
            finally:
                messages.post_message = sent

            # agendadas: agendar não gasta a vez, mas na hora de sair o intervalo vale igual
            from app.routes import chat_extra

            await slow(0, 60)
            moderacao._slow_until.clear()
            when = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
            for c in ("primeira", "segunda"):
                assert (await client.post(f"/channels/{text}/scheduled", headers=h[1], json={"content": c, "send_at": when})).status_code == 200

            async def out():
                rows = await db.fetch("SELECT content FROM messages WHERE channel_id = $1 AND content IN ('primeira', 'segunda') ORDER BY id", int(text))
                return [r["content"] for r in rows]

            await db.execute("UPDATE scheduled_messages SET send_at = now() - interval '1 second' WHERE author_id = $1", b)
            assert await chat_extra.send_due() == 1 and len(await out()) == 1
            left = await db.fetchrow("SELECT tries, EXTRACT(EPOCH FROM retry_at - now())::float AS secs FROM scheduled_messages WHERE author_id = $1", b)
            assert left["tries"] == 0 and 50 < left["secs"] <= 61, "volta para a fila pelo tempo que falta"
            assert (await say(1)).status_code == 429, "a agendada que saiu também gasta a vez"
            assert await chat_extra.send_due() == 0

            # a gravação falhou: a vez volta, e a mensagem continua na fila
            moderacao._slow_until.clear()
            await db.execute("UPDATE scheduled_messages SET retry_at = NULL WHERE author_id = $1", b)
            real = chat_extra.persist_message

            async def boom(*_a, **_k):
                raise RuntimeError("banco caiu")

            chat_extra.persist_message = boom
            try:
                assert await chat_extra.send_due() == 0
            finally:
                chat_extra.persist_message = real
            assert not moderacao._slow_until and len(await out()) == 1
            await db.execute("UPDATE scheduled_messages SET retry_at = NULL WHERE author_id = $1", b)
            assert await chat_extra.send_due() == 1 and sorted(await out()) == ["primeira", "segunda"]

            await slow(0, 0)
            assert [(await say(1)).status_code for _ in range(2)] == [200] * 2
