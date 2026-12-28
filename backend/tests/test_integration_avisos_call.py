"""Avisos de call: quem recebe (não quem já está, nem quem não vê o canal) e a inscrição do aparelho."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_call_alert_recipients_and_subscription(monkeypatch):
    from cryptography.hazmat.primitives.asymmetric import ec

    from app import core, webpush
    from app.main import app
    from app.realtime import hub
    from app.routes import avisos_call

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3, 4):
                r = await client.post("/auth/register", json={
                    "email": f"aviso-{tag}-{n}@example.invalid", "username": f"av{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            ids = [int(s["user"]["id"]) for s in sessions]
            s = (await client.post("/servers", headers=h[0], json={"name": "Turma"})).json()["id"]
            code = (await client.post(f"/servers/{s}/invites", headers=h[0], json={})).json()["code"]
            for x in h[1:]:
                await client.post(f"/invites/{code}/join", headers=x)
            call = (await client.post(f"/servers/{s}/channels", headers=h[0], json={"type": "voice", "name": "Jogando"})).json()["id"]
            secret = (await client.post(f"/servers/{s}/channels", headers=h[0], json={"type": "voice", "name": "Secreta"})).json()["id"]
            role = (await client.post(f"/servers/{s}/roles", headers=h[0], json={"name": "VIP"})).json()["id"]
            await client.patch(f"/channels/{secret}", headers=h[0], json={"view_roles": [role]})

            # pessoa 2 já está na call: não recebe
            hub.voice.setdefault(int(call), {})[ids[1]] = {}
            try:
                _ch, got = await avisos_call.recipients(int(call), ids[0])
                assert set(got) == {ids[2], ids[3]}
                _ch, got = await avisos_call.recipients(int(secret), ids[2])
                assert set(got) == {ids[0]}  # só o dono (admin) vê o canal restrito
            finally:
                hub.voice.pop(int(call), None)

            sent = []

            async def fake_send(uids, kind, data):
                sent.append((set(uids), kind, data))

            monkeypatch.setattr(hub, "send", fake_send)
            monkeypatch.setattr(hub, "online", lambda uid: True)
            avisos_call._last.clear()
            assert await avisos_call.notify("game", int(call), ids[0], "Stop") == 3
            assert await avisos_call.notify("game", int(call), ids[0], "Stop") == 0  # limite de 10 minutos
            assert sent[0][1] == "call_alert" and sent[0][2]["game"] == "Stop" and sent[0][2]["channel_name"] == "Jogando"

            # inscrição: sem chave, recusa; com chave, só serviço conhecido e chaves válidas
            ua = ec.generate_private_key(ec.SECP256R1())
            sub = {"endpoint": "https://fcm.googleapis.com/fcm/send/teste", "p256dh": webpush.b64u(webpush._raw_public(ua.public_key())), "auth": webpush.b64u(os.urandom(16)), "muted_servers": [s], "opt_in": True}
            monkeypatch.delenv("VAPID_PRIVATE_KEY", raising=False)
            assert (await client.post("/push/inscrever", headers=h[2], json=sub)).status_code == 503
            k = ec.generate_private_key(ec.SECP256R1())
            monkeypatch.setenv("VAPID_PRIVATE_KEY", webpush.b64u(k.private_numbers().private_value.to_bytes(32, "big")))
            assert (await client.get("/push/chave")).json()["key"]
            assert (await client.post("/push/inscrever", headers=h[2], json={**sub, "endpoint": "https://169.254.169.254/x"})).status_code == 400
            assert (await client.post("/push/inscrever", headers=h[2], json={**sub, "auth": "curto"})).status_code == 400
            assert (await client.post("/push/inscrever", headers=h[2], json=sub)).status_code == 200

            # app fechado: quem silenciou o servidor não recebe o push
            pushed = []

            async def fake_push(endpoint, p256dh, auth, payload, ttl=600):
                pushed.append(endpoint)
                return 201

            monkeypatch.setattr(webpush, "send", fake_push)
            monkeypatch.setattr(hub, "online", lambda uid: False)
            avisos_call._last.clear()
            await avisos_call.notify("call", int(call), ids[0])
            assert pushed == []
            await client.post("/push/inscrever", headers=h[2], json={**sub, "muted_servers": []})
            avisos_call._last.clear()
            await avisos_call.notify("call", int(call), ids[0])
            assert pushed == [sub["endpoint"]]
            assert (await client.post("/push/cancelar", headers=h[2], json={"endpoint": sub["endpoint"]})).status_code == 200
