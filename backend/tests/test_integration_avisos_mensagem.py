"""Mensagem no celular com o app fechado: quem recebe, quem não recebe e o que aparece."""

from __future__ import annotations

import json
import os
import time

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_message_push(monkeypatch):
    from cryptography.hazmat.primitives.asymmetric import ec

    from app import core, webpush
    from app.main import app
    from app.realtime import hub
    from app.routes import avisos_mensagem as am

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"msg-{tag}-{n}@example.invalid", "username": f"mp{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            a, b, c = (int(s["user"]["id"]) for s in sessions)
            names = [s["user"]["username"] for s in sessions]
            k = ec.generate_private_key(ec.SECP256R1())
            monkeypatch.setenv("VAPID_PRIVATE_KEY", webpush.b64u(k.private_numbers().private_value.to_bytes(32, "big")))
            pushed: list = []

            async def fake_push(endpoint, p256dh, auth, payload, ttl=600):
                pushed.append((endpoint, json.loads(payload)))
                return 201

            waiting: list = []
            monkeypatch.setattr(webpush, "send", fake_push)
            monkeypatch.setattr(am, "schedule", lambda cid, uid, mid: waiting.append((cid, uid, mid)))

            def sub(n, **extra):
                ua = ec.generate_private_key(ec.SECP256R1())
                return {"endpoint": f"https://fcm.googleapis.com/fcm/send/{tag}-{n}", "p256dh": webpush.b64u(webpush._raw_public(ua.public_key())),
                        "auth": webpush.b64u(os.urandom(16)), "opt_in": True, "messages": True, "mentions": True, **extra}

            async def flush():
                """O que o aviso faria depois de esperar."""
                pushed.clear()
                items = waiting[:]
                waiting.clear()
                for key in dict.fromkeys((cid, uid) for cid, uid, _ in items):
                    await am.push_messages(*key, [m for cid, uid, m in items if (cid, uid) == key])
                return [(e.rsplit("-", 1)[1], p["title"], p["body"]) for e, p in pushed]

            async def say(n, cid, text):
                r = await client.post(f"/channels/{cid}/messages", headers=h[n], json={"content": text})
                assert r.status_code == 200, r.text
                return r.json()["id"]

            sb, sc = sub("b"), sub("c")
            assert (await client.post("/push/inscrever", headers=h[1], json=sb)).status_code == 200
            assert (await client.post("/push/inscrever", headers=h[2], json=sc)).status_code == 200
            dm = (await client.post("/dms", headers=h[0], json={"user_id": str(b)})).json()["id"]

            # conversa direta: várias seguidas viram um aviso só, e só para quem está nela
            await say(0, dm, "oi")
            await say(0, dm, "bora jogar?")
            assert await flush() == [("b", "Pessoa 1", "bora jogar?")]
            assert pushed[0][1]["url"] == f"/app/dm/{dm}"

            # já leu em outro aparelho: o celular não toca
            mid = await say(0, dm, "li no PC")
            await client.post(f"/channels/{dm}/read", headers=h[1], json={"message_id": mid})
            assert await flush() == []

            # apagou antes de o aviso sair: não vai
            mid = await say(0, dm, "ops")
            await client.delete(f"/messages/{mid}", headers=h[0])
            assert await flush() == []

            # texto escondido nem sai do servidor
            await client.post("/push/inscrever", headers=h[1], json={**sb, "hide_text": True})
            await say(0, dm, "segredo")
            assert await flush() == [("b", "Pessoa 1", "Mensagem nova")]

            # silêncio com hora: vale até ela; vencido, volta a avisar. Sem hora, fica
            now = int(time.time() * 1000)
            for until, count in (({dm: now + 60_000}, 0), ({dm: now - 1}, 1), ({}, 0)):
                await client.post("/push/inscrever", headers=h[1], json={**sb, "muted_channels": [dm], "mute_until": until})
                await say(0, dm, "psiu")
                assert len(await flush()) == count, until
            await client.post("/push/inscrever", headers=h[1], json={**sb, "messages": False})
            await say(0, dm, "desligado")
            assert await flush() == []
            await client.post("/push/inscrever", headers=h[1], json=sb)

            # não perturbe, escolhido ou automático
            await client.patch("/me", headers=h[1], json={"status": "dnd"})
            await say(0, dm, "ocupado")
            assert await flush() == []
            await client.patch("/me", headers=h[1], json={"status": "online"})
            monkeypatch.setitem(hub.auto_status, b, "dnd")
            await say(0, dm, "tela cheia")
            assert await flush() == []
            hub.auto_status.pop(b)

            # servidor: só quem foi citado e vê o canal
            srv = (await client.post("/servers", headers=h[0], json={"name": "Casa"})).json()
            sid_ = int(srv["id"])
            for u in (b, c):
                await core.pool().execute("INSERT INTO members (server_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", sid_, u)
            text = next(x["id"] for x in srv["channels"] if x["type"] == "text")
            waiting.clear()
            await say(0, text, "conversa normal")
            assert await flush() == []
            await say(0, text, f"@{names[1]} olha isso")
            await say(0, text, "e mais isto")
            got = await flush()
            assert [x[0] for x in got] == ["b"] and got[0][1].startswith("Pessoa 1 em #") and "olha isso" in got[0][2]
            await say(0, text, "@todos bora")
            assert sorted(x[0] for x in await flush()) == ["b", "c"]
            # quem está fora do servidor não recebe nem citado; canal com cargo não vaza para quem não vê
            role = core.new_id()
            await core.pool().execute("INSERT INTO roles (id, server_id, name) VALUES ($1, $2, 'vip')", role, sid_)
            await core.pool().execute("INSERT INTO member_roles (server_id, user_id, role_id) VALUES ($1, $2, $3)", sid_, c, role)
            await core.pool().execute("UPDATE channels SET view_roles = $2 WHERE id = $1", int(text), [role])
            await say(0, text, f"@todos e @{names[1]}")
            assert [x[0] for x in await flush()] == ["c"]
            # silenciou o servidor
            await client.post("/push/inscrever", headers=h[2], json={**sc, "muted_servers": [str(sid_)], "mute_until": {str(sid_): now + 60_000}})
            await say(0, text, "@todos de novo")
            assert await flush() == []

            # a cara do aviso: quem mandou e o botão de silenciar
            await say(0, dm, "com foto")
            assert await flush() == [("b", "Pessoa 1", "com foto")]
            assert pushed[0][1]["from"]["name"] == "Pessoa 1" and pushed[0][1]["mute"] == {"id": dm, "what": "conversa", "api": core.settings.public_url}

            # botão Silenciar, sem login: só com o segredo do aparelho, e só naquele aparelho
            quiet = {"endpoint": sb["endpoint"], "auth": sb["auth"], "channel_id": dm}
            assert (await client.post("/push/silenciar", json={**quiet, "auth": sc["auth"]})).status_code == 404
            assert (await client.post("/push/silenciar", json={**quiet, "endpoint": sb["endpoint"] + "x"})).status_code == 404
            await say(0, dm, "ainda chega")
            assert len(await flush()) == 1
            r = await client.post("/push/silenciar", json=quiet)
            assert r.status_code == 200 and 7 * 3600_000 < r.json()["until"] - now < 9 * 3600_000
            await say(0, dm, "não chega")
            assert await flush() == []
            # silêncio sem hora para acabar não vira 8 horas
            await client.post("/push/inscrever", headers=h[1], json={**sb, "muted_channels": [dm]})
            assert (await client.post("/push/silenciar", json=quiet)).json()["until"] is None
            assert await core.pool().fetchval("SELECT mute_until->>$2 FROM push_subscriptions WHERE endpoint = $1", sb["endpoint"], dm) is None
            await client.post("/push/inscrever", headers=h[1], json=sb)

            # comando que só a pessoa vê não avisa ninguém
            await say(0, dm, "/fila")
            assert await flush() == []
            assert a
