"""Minhas mais ouvidas: só conta para quem ligou, só a pessoa vê, e desligar apaga."""

from __future__ import annotations

import asyncio
import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_musicas_ouvidas():
    from app import core
    from app.main import app
    from app.realtime import hub
    from app.retro import log_play

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"mo-{tag}-{n}@example.invalid", "username": f"mo{tag % 10**8}{n}",
                    "display_name": f"Ouvinte {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            client.cookies.clear()
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            ids = [int(s["user"]["id"]) for s in sessions]
            db = core.pool()
            srv = int((await client.post("/servers", headers=h[0], json={"name": "Som"})).json()["id"])
            for u in ids[1:]:
                await db.execute("INSERT INTO members (server_id, user_id) VALUES ($1, $2)", srv, u)
            voice = await db.fetchval("SELECT id FROM channels WHERE server_id = $1 AND type = 'voice' LIMIT 1", srv)

            assert (await client.get("/me", headers=h[0])).json()["count_songs"] is False
            for n in (0, 2):
                r = await client.patch("/me", headers=h[n], json={"count_songs": True})
                assert r.status_code == 200 and r.json()["count_songs"] is True, r.text

            # 1 ligou, 2 não ligou, 3 ligou mas está com o som cortado
            hub.voice[voice] = {ids[0]: {}, ids[1]: {}, ids[2]: {"deaf": True}}
            try:
                for vid, title in (("aaaaaaaaaaa", "Uma"), ("aaaaaaaaaaa", "Uma"), ("bbbbbbbbbbb", "Outra")):
                    await log_play(srv, voice, vid, title, "Banda", ids[1], False)
            finally:
                hub.voice.pop(voice, None)

            async def mine(n):
                return (await client.get(f"/servers/{srv}/retrospectiva", headers=h[n])).json()

            a, b, c = [await mine(n) for n in range(3)]
            assert [(s["title"], s["value"]) for s in a["me"]["songs"]] == [("Uma", 2), ("Outra", 1)]
            assert a["me"]["count_songs"] and not b["me"]["count_songs"]
            assert b["me"]["songs"] == [] and c["me"]["songs"] == []
            assert [s["value"] for s in b["songs"]] == [2, 1], "a lista da casa continua para todos"

            r = await client.patch("/me", headers=h[0], json={"count_songs": False})
            assert r.status_code == 200
            assert await db.fetchval("SELECT count(*) FROM music_heard WHERE user_id = $1", ids[0]) == 0

            # a pessoa desliga enquanto a música está sendo contada: o "desligar" já mexeu na linha dela, mas ainda não terminou
            await client.patch("/me", headers=h[0], json={"count_songs": True})
            hub.voice[voice] = {ids[0]: {}}
            try:
                async with db.acquire() as con:
                    tx = con.transaction()
                    await tx.start()
                    await con.execute("UPDATE users SET count_songs = false WHERE id = $1", ids[0])
                    await con.execute("DELETE FROM music_heard WHERE user_id = $1", ids[0])
                    counting = asyncio.create_task(log_play(srv, voice, "ccccccccccc", "Atrasada", "Banda", ids[1], False))
                    await asyncio.sleep(0.4)
                    assert not counting.done(), "a conta espera o desligar terminar"
                    await tx.commit()
                await counting
                assert await db.fetchval("SELECT count(*) FROM music_heard WHERE user_id = $1", ids[0]) == 0

                # muitas vezes seguidas, as duas coisas juntas: nunca sobra nada
                for _ in range(10):
                    await client.patch("/me", headers=h[0], json={"count_songs": True})
                    await asyncio.gather(
                        *(log_play(srv, voice, "ddddddddddd", "Junto", "Banda", ids[1], False) for _ in range(3)),
                        client.patch("/me", headers=h[0], json={"count_songs": False}),
                    )
                    assert await db.fetchval("SELECT count(*) FROM music_heard WHERE user_id = $1", ids[0]) == 0
            finally:
                hub.voice.pop(voice, None)

            # e, desligado, nem uma linha que sobrasse apareceria
            await db.execute("INSERT INTO music_heard (user_id, server_id, month, video_id, title) VALUES ($1, $2, $3, 'eeeeeeeeeee', 'Resto')", ids[0], srv, a["month"])
            assert (await mine(0))["me"]["songs"] == []
