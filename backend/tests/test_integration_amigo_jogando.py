"""Aviso "Fulano está jogando X": só amigos, uma vez por jogo, respeitando quem não quer avisar nem receber."""

from __future__ import annotations

import json
import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_friend_playing(monkeypatch):
    from cryptography.hazmat.primitives.asymmetric import ec

    from app import core, webpush
    from app.main import app
    from app.realtime import hub
    from app.routes import avisos_call as av

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"jogo-{tag}-{n}@example.invalid", "username": f"jg{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            a, b, c = (int(s["user"]["id"]) for s in sessions)
            # a e b são amigos; c pediu amizade e ainda não foi aceito
            await core.pool().execute(
                "INSERT INTO friendships (requester_id, addressee_id, status) VALUES ($1, $2, 'accepted'), ($3, $1, 'pending')", b, a, c
            )
            sent: list = []
            pushed: list = []

            async def fake_send(uids, kind, data):
                if kind == "friend_playing" and list(uids):
                    sent.append((set(uids), data["game"]))

            async def fake_push(endpoint, p256dh, auth, payload, ttl=600):
                pushed.append((endpoint, json.loads(payload)["title"]))
                return 201

            started: list = []
            monkeypatch.setattr(hub, "send", fake_send)
            monkeypatch.setattr(hub, "online", lambda uid: True)
            monkeypatch.setattr(webpush, "send", fake_push)
            monkeypatch.setattr(hub, "on_game_start", lambda uid, game: started.append((uid, game)))
            monkeypatch.setattr(av, "_started", -1e9)
            k = ec.generate_private_key(ec.SECP256R1())
            monkeypatch.setenv("VAPID_PRIVATE_KEY", webpush.b64u(k.private_numbers().private_value.to_bytes(32, "big")))
            ua = ec.generate_private_key(ec.SECP256R1())
            sub = {"endpoint": f"https://fcm.googleapis.com/fcm/send/{tag}", "p256dh": webpush.b64u(webpush._raw_public(ua.public_key())), "auth": webpush.b64u(os.urandom(16)), "opt_in": True}
            assert (await client.post("/push/inscrever", headers=h[1], json=sub)).status_code == 200

            async def play(name):
                assert (await client.put("/me/game", headers=h[0], json={"name": name})).status_code == 200
                return await av.friend_playing(a, name)

            # o começo dispara uma vez; repetir o mesmo jogo não dispara de novo
            assert await play("Counter-Strike 2") == 1
            await client.put("/me/game", headers=h[0], json={"name": "Counter-Strike 2"})
            assert started == [(a, "Counter-Strike 2")]
            assert sent == [({b}, "Counter-Strike 2")]
            # b está com o PC aberto, e o celular (outra sessão, fechado) recebe também
            assert pushed == [(sub["endpoint"], "🎮 Pessoa 1 está jogando Counter-Strike 2")]

            # caiu e voltou no mesmo jogo: 3 horas de descanso; outro jogo avisa
            assert await av.friend_playing(a, "Counter-Strike 2") == 0
            assert await play("Hades") == 1
            # fechou antes de avisar
            await client.put("/me/game", headers=h[0], json={"name": None})
            assert await av.friend_playing(a, "Celeste") == 0

            # aparelho com o app aberto recebe pelo WebSocket, não em dobro
            pushed.clear()
            sess = await core.pool().fetchval("SELECT session_id FROM push_subscriptions WHERE endpoint = $1", sub["endpoint"])
            monkeypatch.setattr(hub, "session_of", {object(): sess})
            assert await play("Portal") == 1 and pushed == []
            monkeypatch.setattr(hub, "session_of", {})

            # o aparelho desligou esse aviso
            await client.post("/push/inscrever", headers=h[1], json={**sub, "friends": False})
            assert await play("Terraria") == 1 and pushed == []

            # invisível não avisa; quem escolheu não avisar também não
            await client.patch("/me", headers=h[0], json={"status": "invisible"})
            assert await play("Stardew") == 0
            await client.patch("/me", headers=h[0], json={"status": "online"})
            r = await client.patch("/me", headers=h[0], json={"share_playing": False})
            assert r.json()["share_playing"] is False
            assert (await client.get("/me", headers=h[1])).json()["share_playing"] is True
            assert await play("Factorio") == 0

            # logo que a API reinicia, os apps recontam o que já estava aberto: silêncio
            await client.patch("/me", headers=h[0], json={"share_playing": True})
            monkeypatch.setattr(av, "_started", av.time.monotonic())
            assert await play("Balatro") == 0
