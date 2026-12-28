"""Achados da auditoria da 3.2.0: perfil recusado não grava nada, aviso só com consentimento da conta e sessão válida."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


async def people(client, tag, how_many):
    out = []
    for n in range(how_many):
        r = await client.post("/auth/register", json={
            "email": f"au-{tag}-{n}@example.invalid", "username": f"au{tag % 10**8}{n}",
            "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
        })
        assert r.status_code == 200, r.text
        out.append(r.json())
    return out, [{"Authorization": f"Bearer {s['token']}"} for s in out], [int(s["user"]["id"]) for s in out]


@pytest.mark.asyncio
async def test_rejected_profile_changes_nothing():
    from app import core
    from app.main import app
    from app.routes import jogos_comum

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            sessions, h, (a, b) = await people(client, core.new_id(), 2)
            db = core.pool()
            await jogos_comum.remember(a, "Portal 2")

            async def state():
                row = await db.fetchrow("SELECT share_games, bio, display_name FROM users WHERE id = $1", a)
                return tuple(row), await db.fetchval("SELECT count(*) FROM played_games WHERE user_id = $1", a)

            before = await state()
            assert before[1] == 1
            off = {"share_games": False, "bio": "não era para gravar"}
            # recusado na validação, e recusado só pelo banco (nome já usado)
            for bad, code in (({"secret_badge": "nao-achei"}, 400), ({"accent": "azul"}, 400), ({"flair": {"name": "rgb"}}, 400),
                              ({"username": sessions[1]["user"]["username"]}, 409)):
                r = await client.patch("/me", headers=h[0], json={**off, **bad})
                assert r.status_code == code, (bad, r.text)
                assert await state() == before, bad

            # o pedido certo grava tudo e apaga a lista
            r = await client.patch("/me", headers=h[0], json={"share_games": False, "bio": "agora sim"})
            assert r.status_code == 200
            (share, bio, _), games = await state()
            assert (share, bio, games) == (False, "agora sim", 0)
            # religar não traz nada de volta, e volta a guardar
            assert (await client.patch("/me", headers=h[0], json={"share_games": True})).status_code == 200
            await jogos_comum.remember(a, "Portal 2")
            assert (await state())[1] == 1


@pytest.mark.asyncio
async def test_push_needs_the_account_consent_and_a_live_session(monkeypatch):
    from cryptography.hazmat.primitives.asymmetric import ec

    from app import core, webpush
    from app.core import SESSION_DAYS
    from app.main import app
    from app.realtime import hub
    from app.routes import avisos_call as av, avisos_mensagem as am

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            tag = core.new_id()
            sessions, h, (a, b, c) = await people(client, tag, 3)
            db = core.pool()
            k = ec.generate_private_key(ec.SECP256R1())
            monkeypatch.setenv("VAPID_PRIVATE_KEY", webpush.b64u(k.private_numbers().private_value.to_bytes(32, "big")))
            pushed: list = []

            async def fake_push(endpoint, p256dh, auth, payload, ttl=600):
                pushed.append(endpoint)
                return 201

            monkeypatch.setattr(webpush, "send", fake_push)
            monkeypatch.setattr(am, "schedule", lambda *_: None)
            key = webpush.b64u(webpush._raw_public(ec.generate_private_key(ec.SECP256R1()).public_key()))
            sub = {"endpoint": f"https://fcm.googleapis.com/fcm/send/{tag}", "p256dh": key, "auth": webpush.b64u(os.urandom(16)), "messages": True}

            async def send(who, **extra):
                r = await client.post("/push/inscrever", headers=who, json={**sub, **extra})
                assert r.status_code == 200, r.text
                return r.json()["linked"]

            async def owner():
                return await db.fetchval("SELECT user_id FROM push_subscriptions WHERE endpoint = $1", sub["endpoint"])

            # abrir o app só atualiza: não inscreve quem nunca ligou
            assert await send(h[0]) is False and await owner() is None
            assert await send(h[0], opt_in=True) is True and await owner() == a
            # outra conta no mesmo navegador: sem ligar, a inscrição não passa para ela
            assert await send(h[1]) is False and await owner() == a
            assert await send(h[1], opt_in=True) is True and await owner() == b
            # e a primeira também não toma de volta sozinha
            assert await send(h[0]) is False and await owner() == b

            dm = int((await client.post("/dms", headers=h[2], json={"user_id": str(b)})).json()["id"])

            async def alerts():
                """Os três caminhos do aviso: mensagem, amigo jogando e call."""
                got = []
                pushed.clear()
                mid = (await client.post(f"/channels/{dm}/messages", headers=h[2], json={"content": "oi"})).json()["id"]
                await am.push_messages(dm, c, [int(mid)])
                got.append(len(pushed))
                pushed.clear()
                av._played.clear()
                monkeypatch.setattr(av, "PLAY_QUIET_START", 0.0)
                monkeypatch.setitem(hub.games, c, {"name": "Portal 2"})
                await av.friend_playing(c, "Portal 2")
                got.append(len(pushed))
                pushed.clear()
                await av._push([b], {"by": {"display_name": "C"}, "kind": "call", "channel_name": "Geral", "server_name": "S", "channel_id": "1", "server_id": "2", "game": ""})
                got.append(len(pushed))
                return got

            await db.execute("INSERT INTO friendships (requester_id, addressee_id, status) VALUES ($1, $2, 'accepted')", b, c)
            assert await alerts() == [1, 1, 1]

            # sessão vencida não recebe nada; a que ainda vale, recebe
            age = "UPDATE sessions SET created_at = now() - make_interval(days => $2, mins => $3) WHERE user_id = $1"
            await db.execute(age, b, SESSION_DAYS, 1)
            assert await alerts() == [0, 0, 0]
            await db.execute(age, b, SESSION_DAYS - 1, 0)
            assert await alerts() == [1, 1, 1]

            # inscrição antiga, sem sessão: não recebe, e abrir o app não basta para renovar
            await db.execute("UPDATE push_subscriptions SET session_id = NULL WHERE endpoint = $1", sub["endpoint"])
            assert await alerts() == [0, 0, 0]
            assert await send(h[1]) is False
            assert await send(h[1], opt_in=True) is True
            assert await alerts() == [1, 1, 1]

            # a mesma conta em sessão nova continua autorizada; sair da conta desfaz o vínculo
            r = await client.post("/auth/login", json={"login": sessions[1]["user"]["username"], "email": f"au-{tag}-1@example.invalid", "password": "correct horse battery staple"})
            assert r.status_code == 200, r.text
            again = {"Authorization": f"Bearer {r.json()['token']}"}
            assert await send(again) is True
            assert (await client.post("/auth/logout", headers=again)).status_code == 200
            assert await owner() is None
            assert await send(h[1]) is False
