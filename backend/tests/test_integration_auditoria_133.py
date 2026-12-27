"""Auditoria do PR 133: audiência individual, alertas, consentimento e falhas no meio do caminho."""

from __future__ import annotations

import asyncio
import json
import os
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from test_integration_revisao_privacidade import _people, _server

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


def _spy(monkeypatch) -> list[tuple[set[int], str, dict]]:
    from app.realtime import hub

    sent: list[tuple[set[int], str, dict]] = []

    async def send(users, event, data):
        sent.append(({int(u) for u in users}, event, data))

    monkeypatch.setattr(hub, "send", send)
    return sent


@pytest.mark.asyncio
async def test_ephemeral_messages_and_champion_stay_with_their_audience(monkeypatch):
    from app import core
    from app.fantasy import social
    from app.main import app
    from app.routes.messages import post_webhook_message

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            db = core.pool()
            people = await _people(client, 3)
            (ho, owner), (hv, vip), (hx, _) = people
            s = await _server(client, people)
            c = (await client.post(f"/servers/{s}/channels", headers=ho, json={"name": "papo"})).json()["id"]
            await db.execute("UPDATE servers SET hall_threshold = 1 WHERE id = $1", int(s))
            sent = _spy(monkeypatch)

            # resposta de bot que só uma pessoa vê: a reação dela não leva para o Hall nem avisa os outros
            secret = (await post_webhook_message(int(c), 0, "Bot", "só para você", visible_to=int(vip)))["id"]
            assert (await client.put(f"/messages/{secret}/reactions/x", headers=hv)).status_code == 200
            assert not await db.fetchval("SELECT 1 FROM hall_entries WHERE message_id = $1", int(secret))
            about = [u for u, _, d in sent if secret in json.dumps(d)]
            assert about and all(u <= {int(vip)} for u in about)
            # entrada antiga, gravada antes da correção, também não aparece
            await db.execute("INSERT INTO hall_entries (message_id, server_id) VALUES ($1, $2)", int(secret), int(s))
            for h in (ho, hv, hx):
                assert (await client.get(f"/servers/{s}/hall", headers=h)).json() == []
            # responder a ela não cita o texto para o canal
            await client.post(f"/channels/{c}/messages", headers=hv, json={"content": "olha", "reply_to": secret})
            assert "só para você" not in (await client.get(f"/channels/{c}/messages", headers=hx)).text

            # campeão do Fantasy numa liga de canal restrito
            role = (await client.post(f"/servers/{s}/roles", headers=ho, json={"name": "VIP"})).json()["id"]
            await client.put(f"/servers/{s}/members/{vip}/roles", headers=ho, json={"roles": [role]})
            private = (await client.post(f"/servers/{s}/channels", headers=ho, json={"name": "liga"})).json()["id"]
            await client.patch(f"/channels/{private}", headers=ho, json={"view_roles": [role]})
            await db.execute("INSERT INTO fantasy_leagues (server_id, channel_id) VALUES ($1, $2)", int(s), int(private))
            sent.clear()
            await social.crown(db, int(s), "BSA", 2026, {int(vip): 100.0}, {int(vip): "Pessoa"})
            to = set().union(*[u for u, e, _ in sent if e == "hall_add"])
            assert to == {int(owner), int(vip)}

            # a linha do tempo do perfil não aponta para canal que quem olha não vê
            mid = (await client.post(f"/channels/{private}/messages", headers=hv, json={"content": "gol"})).json()["id"]
            await client.put(f"/messages/{mid}/reactions/x", headers=ho)
            assert mid in (await client.get(f"/servers/{s}/members/{vip}/perfil", headers=ho)).text
            assert mid not in (await client.get(f"/servers/{s}/members/{vip}/perfil", headers=hx)).text


@pytest.mark.asyncio
async def test_automod_alert_only_quotes_for_who_can_see_the_source():
    from app import core
    from app.main import app
    from app.moderacao import clean_automod

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            db = core.pool()
            people = await _people(client, 3)
            (ho, _), (hm, uid), (_, ub) = people
            s = await _server(client, people)
            roles = [(await client.post(f"/servers/{s}/roles", headers=ho, json={"name": n})).json()["id"] for n in ("A", "B")]
            await client.put(f"/servers/{s}/members/{uid}/roles", headers=ho, json={"roles": roles})
            # a terceira pessoa só tem B: lê os alertas em "b" e "ab", mas não vê "a"
            await client.put(f"/servers/{s}/members/{ub}/roles", headers=ho, json={"roles": roles[1:]})
            ids = {}
            for name, view in {"aberto": [], "a": roles[:1], "b": roles[1:], "ab": roles}.items():
                ids[name] = (await client.post(f"/servers/{s}/channels", headers=ho, json={"name": name})).json()["id"]
                await client.patch(f"/channels/{ids[name]}", headers=ho, json={"view_roles": view})

            async def alert(source: str, target: str) -> str:
                cfg = clean_automod({})
                cfg["words"].update(on=True, list=["proibida"], timeout=False, alert=True)
                cfg["alert_channel"] = ids[target]
                await db.execute("UPDATE servers SET automod = $2 WHERE id = $1", int(s), json.dumps(cfg))
                r = await client.post(f"/channels/{ids[source]}/messages", headers=hm, json={"content": "plano proibida xyz"})
                assert r.status_code == 403
                return await db.fetchval("SELECT content FROM messages WHERE channel_id = $1 ORDER BY id DESC LIMIT 1", int(ids[target]))

            for source, target in (("aberto", "aberto"), ("aberto", "a"), ("a", "a"), ("ab", "a")):
                assert "plano" in await alert(source, target), (source, target)
            for source, target in (("a", "aberto"), ("a", "b"), ("a", "ab")):
                text = await alert(source, target)
                assert "plano" not in text and "proibida" not in text and ids[source] not in text, (source, target)
                assert "canal restrito" in text


@pytest.mark.asyncio
async def test_birthday_answer_matches_the_database_under_concurrency():
    from app import core
    from app.main import app

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            people = await _people(client, 1)
            ((h, uid),) = people
            s = await _server(client, people)
            url, body = f"/servers/{s}/aniversario", {"day": 3, "month": 5, "share": True}
            assert (await client.put(url, headers=h, json=body)).json()["share"] is True
            # outra aba está tirando o consentimento; esta pede para manter
            async with core.pool().acquire() as con:
                tx = con.transaction()
                await tx.start()
                await con.execute("UPDATE users SET birthday = birthday WHERE id = $1", int(uid))
                await con.execute("DELETE FROM birthday_share WHERE user_id = $1", int(uid))
                task = asyncio.create_task(client.put(url, headers=h, json=body))
                await asyncio.sleep(0.5)
                await tx.commit()
            answer = (await task).json()
            assert answer == (await client.get(url, headers=h)).json() == {"birthday": "05-03", "share": True}


@pytest.mark.asyncio
async def test_rejected_channel_update_saves_nothing():
    from app.main import app

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            people = await _people(client, 1)
            ((h, _),) = people
            s = await _server(client, people)
            role = (await client.post(f"/servers/{s}/roles", headers=h, json={"name": "R"})).json()["id"]
            c = (await client.post(f"/servers/{s}/channels", headers=h, json={"name": "antes"})).json()["id"]
            r = await client.patch(f"/channels/{c}", headers=h, json={"name": "depois", "topic": "t", "view_roles": [role], "send_roles": ["999"]})
            assert r.status_code == 400
            ch = (await client.patch(f"/channels/{c}", headers=h, json={})).json()
            assert ch["name"] == "antes" and ch["topic"] == "" and ch["view_roles"] == []
            r = await client.patch(f"/channels/{c}", headers=h, json={"name": "depois", "topic": "t", "view_roles": [role], "send_roles": [role]})
            assert r.status_code == 200 and r.json()["name"] == "depois" and r.json()["view_roles"] == r.json()["send_roles"] == [role]


@pytest.mark.asyncio
async def test_scheduled_message_survives_a_transient_failure(monkeypatch):
    from app import core
    from app.main import app
    from app.routes import chat_extra

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            db = core.pool()
            people = await _people(client, 1)
            ((h, _),) = people
            s = await _server(client, people)
            c = (await client.post(f"/servers/{s}/channels", headers=h, json={"name": "papo"})).json()["id"]
            later = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
            sched = int((await client.post(f"/channels/{c}/scheduled", headers=h, json={"content": "não me perca", "send_at": later})).json()["id"])

            async def count() -> tuple[int, int]:
                return (
                    await db.fetchval("SELECT count(*) FROM scheduled_messages WHERE id = $1", sched),
                    await db.fetchval("SELECT count(*) FROM messages WHERE channel_id = $1", int(c)),
                )

            async def down(*_a, **_k):
                raise OSError("banco fora do ar")

            await db.execute("UPDATE scheduled_messages SET send_at = now() - interval '1 second' WHERE id = $1", sched)
            with monkeypatch.context() as m:
                m.setattr(chat_extra, "check_text", down)  # antes de gravar
                assert await chat_extra.send_due() == 0
            assert await count() == (1, 0)
            assert await chat_extra.send_due() == 0, "espera antes de tentar de novo"

            real = chat_extra.persist_message

            async def half(*a, **k):
                await real(*a, **k)
                raise OSError("caiu antes do commit")

            await db.execute("UPDATE scheduled_messages SET retry_at = NULL WHERE id = $1", sched)
            with monkeypatch.context() as m:
                m.setattr(chat_extra, "persist_message", half)  # no meio da transação
                assert await chat_extra.send_due() == 0
            assert await count() == (1, 0)

            await db.execute("UPDATE scheduled_messages SET retry_at = NULL WHERE id = $1", sched)
            with monkeypatch.context() as m:
                m.setattr(chat_extra, "emit", down)  # depois de gravar: não repete
                assert await chat_extra.send_due() == 1
            assert await count() == (0, 1)
            assert await chat_extra.send_due() == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("where", ["hello", "banco", "limpeza"])
async def test_gateway_cleans_up_when_the_handshake_dies(monkeypatch, where):
    from app import realtime
    from app.main import app
    from app.realtime import gateway, hub

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            ((h, uid),) = await _people(client, 1)
            token, user = h["Authorization"][7:], int(uid)

            class Ws:
                headers = {"origin": None}

                async def accept(self):
                    pass

                async def close(self, code=1000, reason=""):
                    pass

                async def receive_text(self):
                    return json.dumps({"op": "auth", "token": token, "client": "desktop"})

                async def send_text(self, _):
                    raise RuntimeError("caiu no hello")

            async def broken(*_a, **_k):
                raise OSError("banco fora do ar")

            if where == "banco":
                monkeypatch.setattr(hub, "visible_games", broken)
            if where == "limpeza":
                monkeypatch.setattr(hub, "broadcast_presence", broken)
                hub.app_games[user] = "Jogo"
            monkeypatch.setattr(realtime, "websocket_origin_allowed", lambda _o: True)
            ws = Ws()
            try:
                await gateway(ws)
            except (OSError, RuntimeError):
                pass
            assert not hub.online(user) and user not in hub.sockets
            assert ws not in hub.clients and ws not in hub.session_of
            assert user not in hub.app_games
