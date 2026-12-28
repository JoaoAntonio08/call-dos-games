"""Prévia de link na mensagem: chega depois, some ao trocar o link, e a do Discord entra na mensagem certa."""

from __future__ import annotations

import asyncio
import io
import json
import os
import time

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
            began = time.time() - 1

            async def read(url):
                await gate.wait()
                if "fora" in url:
                    return None, None
                return {"title": f"Título de {url}", "description": "d", "provider": "Site", "author": "", "color": None, "large": False}, picture()

            monkeypatch.setattr(previa, "_read", read)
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
            stored = "SELECT count(*) FROM files WHERE owner_id = $1"
            assert await db.fetchval(stored, a) == 1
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

            # e não sobra imagem guardada nem contada na cota: nem a do pedido descartado, nem a dos links trocados
            assert await db.fetchval(stored, a) == 0
            assert not [p for p in (core.settings.upload_dir / "attachment").glob("*.webp") if p.stat().st_mtime > began]

            # trocou bem na hora de guardar: a imagem recém-guardada também sai
            keep = previa._keep

            async def keep_then_edit(pic, owner):
                got = await keep(pic, owner)
                await db.execute("UPDATE messages SET content = 'troquei' WHERE id = $1", int(m["id"]))
                return got

            monkeypatch.setattr(previa, "_keep", keep_then_edit)
            m = await say("https://a.exemplo/4")
            await settle()
            assert await embeds(m["id"]) == [] and await db.fetchval(stored, a) == 0
            monkeypatch.setattr(previa, "_keep", keep)

            # a prévia entra no meio de uma edição: a imagem dela não pode ficar sem dono
            gate.clear()
            m = await say("https://a.exemplo/meio")
            async with db.acquire() as con:
                tx = con.transaction()
                await tx.start()
                await con.execute("SELECT 1 FROM messages WHERE id = $1 FOR UPDATE", int(m["id"]))
                edit = asyncio.create_task(client.patch(f"/messages/{m['id']}", headers=h[0], json={"content": "sem link"}))
                await asyncio.sleep(0.2)  # a edição já leu o que ia ler e espera a vez de gravar
                await con.execute("UPDATE messages SET embeds = $1 WHERE id = $2", json.dumps([{"thumbnail": await previa._keep(picture(), a)}]), int(m["id"]))
                await tx.commit()
            assert (await edit).status_code == 200
            await settle()
            assert await embeds(m["id"]) == [] and await db.fetchval(stored, a) == 0

            # muitas edições e buscas ao mesmo tempo, indo e voltando de link
            m = await say("https://a.exemplo/r0")
            for turn in range(6):
                texts = [f"https://a.exemplo/r{(turn + n) % 3}" for n in range(6)]
                await asyncio.gather(*(client.patch(f"/messages/{m['id']}", headers=h[0], json={"content": t}) for t in texts))
                previa._cache.clear()  # sem o atalho, cada busca guarda a própria imagem
            await settle()
            assert len(await embeds(m["id"])) == 1 and await db.fetchval(stored, a) == 1
            await client.delete(f"/messages/{m['id']}", headers=h[0])
            assert await db.fetchval(stored, a) == 0

            # duas mensagens com o mesmo link dividem a imagem; ela só sai com a última
            one, two = await say("https://a.exemplo/5"), await say("de novo https://a.exemplo/5")
            await settle()
            first_card, second_card = await embeds(one["id"]), await embeds(two["id"])
            assert first_card == second_card != [] and await db.fetchval(stored, a) == 1
            await client.delete(f"/messages/{one['id']}", headers=h[0])
            assert await db.fetchval(stored, a) == 1
            await client.delete(f"/messages/{two['id']}", headers=h[0])
            assert await db.fetchval(stored, a) == 0
            again = await say("https://a.exemplo/5")
            await settle()
            assert await embeds(again["id"]), "o que foi apagado é buscado de novo"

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
            async def late(d):
                dc._hold_embeds(d)
                await asyncio.gather(*dc.ponte.late_tasks.values())

            events.clear()
            # a atualização chega com a mensagem ainda na fila, antes de alguém começar a trazer
            dc._expect("555")
            dc._hold_embeds({**full, "embeds": [{"title": "velha"}]})
            dc._hold_embeds(full)
            await asyncio.sleep(0.02)
            await dc._on_discord_message(base)
            await asyncio.gather(*dc.ponte.late_tasks.values())
            await late(full)  # o Discord repete: não muda de novo
            assert [e for e, _ in events] == ["message_create", "message_update"]
            assert events[0][1]["embeds"] == [] and events[1][1]["embeds"][0]["title"] == "I Use Arch Btw"
            assert events[0][1]["id"] == events[1][1]["id"]
            await late({**full, "id": "556"})  # mensagem que não veio para cá
            assert len(events) == 2 and not dc.ponte.late and not dc.ponte.late_tasks

            # o despacho de verdade, com a fila de trabalhos cheia: a prévia não depende dela
            dc._expect("557").set_result(int(events[0][1]["id"]))
            monkeypatch.setattr(dc.ponte, "submit", lambda *_: False)
            dc._dispatch("MESSAGE_UPDATE", {**full, "id": "557", "embeds": [*full["embeds"], {"title": "segunda"}]})
            await asyncio.gather(*dc.ponte.late_tasks.values())
            assert [c["title"] for c in events[-1][1]["embeds"]] == ["I Use Arch Btw", "segunda"]
            # mensagem descartada pela fila cheia não deixa prévia esperando para sempre
            dc._dispatch("MESSAGE_CREATE", {**base, "id": "558"})
            assert dc.ponte.recent["558"].result() is None
