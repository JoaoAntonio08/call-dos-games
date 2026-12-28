"""Prévia de link na mensagem: chega depois, some ao trocar o link, e a do Discord entra na mensagem certa."""

from __future__ import annotations

import asyncio
import io
import os

import httpx
import pytest
from PIL import Image

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


def picture():
    out = io.BytesIO()
    Image.new("RGB", (40, 20), "red").save(out, "WEBP")
    return out.getvalue(), "webp", 40, 20


@pytest.mark.asyncio
async def test_link_preview(monkeypatch):
    from app import core, previa
    from app.main import app
    from app.realtime import hub
    from app.routes import discord as dc, messages

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={"email": f"pv-{tag}-{n}@example.invalid", "username": f"pv{tag % 10**8}{n}",
                                                              "display_name": f"Pessoa {n}", "password": "correct horse battery staple"})
                sessions.append(r.json())
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            a, b, _ = (int(s["user"]["id"]) for s in sessions)
            db = core.pool()
            gate = asyncio.Event()

            async def read(func, url):
                await gate.wait()
                if "fora" in url:
                    raise OSError("fora do ar")
                return {"title": f"Título de {url}", "description": "d", "provider": "Site", "author": "", "color": None, "large": False}, picture()

            monkeypatch.setattr(previa.asyncio, "to_thread", read)
            monkeypatch.setattr(previa, "ENABLED", True)
            events: list = []
            to_channel = hub.to_channel

            async def spy(cid, event, data, *args, **kw):
                events.append((event, data))
                return await to_channel(cid, event, data, *args, **kw)

            monkeypatch.setattr(hub, "to_channel", spy)
            dm = (await client.post("/dms", headers=h[0], json={"user_id": str(b)})).json()["id"]

            async def settle():
                gate.set()
                await asyncio.gather(*previa._tasks)

            async def embeds(mid):
                return next(m for m in (await client.get(f"/channels/{dm}/messages", headers=h[1])).json() if m["id"] == mid)["embeds"]

            async def say(text):
                r = await client.post(f"/channels/{dm}/messages", headers=h[0], json={"content": text})
                assert r.status_code == 200, r.text
                return r.json()

            # a mensagem sai na hora; a prévia entra depois, para todo mundo
            m = await say("olha https://a.exemplo/1 e https://fora.exemplo/x")
            assert m["embeds"] == []
            await settle()
            cards = await embeds(m["id"])
            assert [c["title"] for c in cards] == ["Título de https://a.exemplo/1"], "o que não respondeu fica só como link"
            assert events[-1][0] == "message_update" and events[-1][1]["embeds"] == cards
            # a imagem guardada só abre para quem vê a conversa
            path = "/files/" + cards[0]["thumbnail"]["file_id"]
            assert [(await client.get(path, headers=x)).status_code for x in h] == [200, 200, 404]

            # editar sem mexer no link mantém; trocar o link troca; tirar o link tira
            await client.patch(f"/messages/{m['id']}", headers=h[0], json={"content": "veja https://a.exemplo/1 e https://fora.exemplo/x"})
            await settle()
            assert await embeds(m["id"]) == cards
            r = await client.patch(f"/messages/{m['id']}", headers=h[0], json={"content": "https://a.exemplo/2"})
            await settle()
            assert r.json()["embeds"] == [] and [c["url"] for c in await embeds(m["id"])] == ["https://a.exemplo/2"]
            await client.patch(f"/messages/{m['id']}", headers=h[0], json={"content": "nada"})
            assert await embeds(m["id"]) == []

            # editou enquanto buscava: a prévia velha não entra
            gate.clear()
            m = await say("https://a.exemplo/3")
            await client.patch(f"/messages/{m['id']}", headers=h[0], json={"content": "desisti"})
            await settle()
            assert await embeds(m["id"]) == []

            # ---- ponte: a prévia do Discord chega numa atualização, às vezes antes de a mensagem terminar de entrar
            link = {"channel_id": int(dm), "discord_channel_id": "777", "webhook_id": "1", "created_by": a}
            monkeypatch.setitem(dc.ponte.links, "777", link)
            base = {"id": "555", "guild_id": "900", "channel_id": "777", "author": {"id": "11", "username": "alt"}, "member": {}, "mentions": [], "content": "https://klipy.exemplo/g"}
            full = {**base, "embeds": [{"title": "I Use Arch Btw", "url": "https://klipy.exemplo/g", "provider": {"name": "Klipy"}}]}
            post = messages.post_webhook_message

            async def slow(*args, **kw):
                await asyncio.sleep(0.1)
                return await post(*args, **kw)

            monkeypatch.setattr(messages, "post_webhook_message", slow)
            events.clear()
            first = asyncio.create_task(dc._on_discord_message(base))
            await asyncio.sleep(0.02)
            await asyncio.gather(first, dc._late_embeds(full))
            await dc._late_embeds(full)  # o Discord repete: não muda de novo
            assert [e for e, _ in events] == ["message_create", "message_update"]
            assert events[0][1]["embeds"] == [] and events[1][1]["embeds"][0]["title"] == "I Use Arch Btw"
            assert events[0][1]["id"] == events[1][1]["id"]
            await dc._late_embeds({**full, "id": "556"})  # mensagem que não veio para cá
            assert len(events) == 2
