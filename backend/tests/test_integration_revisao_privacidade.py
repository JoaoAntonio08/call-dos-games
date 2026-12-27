"""Revisão de segurança: canal restrito não vaza e nenhum caminho de texto escapa da moderação."""

from __future__ import annotations

import os
from datetime import date, datetime, timedelta, timezone

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


async def _people(client, n: int) -> list[tuple[dict, str]]:
    from app import core

    tag, out = core.new_id(), []
    for i in range(n):
        r = await client.post("/auth/register", json={
            "email": f"rev-{tag}-{i}@example.invalid", "username": f"rev{tag % 10**8}{i}",
            "display_name": f"Pessoa {i}", "password": "correct horse battery staple",
        })
        d = r.json()
        out.append(({"Authorization": f"Bearer {d['token']}"}, d["user"]["id"]))
    return out


async def _server(client, people) -> str:
    s = (await client.post("/servers", headers=people[0][0], json={"name": "Turma"})).json()["id"]
    code = (await client.post(f"/servers/{s}/invites", headers=people[0][0], json={})).json()["code"]
    for h, _ in people[1:]:
        assert (await client.post(f"/invites/{code}/join", headers=h)).status_code == 200
    return s


@pytest.mark.asyncio
async def test_restricted_channels_do_not_leak(monkeypatch):
    from app import core
    from app.main import app
    from app.realtime import hub

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            people = await _people(client, 3)
            (ho, _), (hv, vip), (hx, out) = people
            s = await _server(client, people)
            role = (await client.post(f"/servers/{s}/roles", headers=ho, json={"name": "VIP"})).json()["id"]
            await client.put(f"/servers/{s}/members/{vip}/roles", headers=ho, json={"roles": [role]})
            text = (await client.post(f"/servers/{s}/channels", headers=ho, json={"name": "segredo"})).json()["id"]
            call = (await client.post(f"/servers/{s}/channels", headers=ho, json={"name": "Sala VIP", "type": "voice"})).json()["id"]
            for c in (text, call):
                assert (await client.patch(f"/channels/{c}", headers=ho, json={"view_roles": [role]})).status_code == 200
            await core.pool().execute("UPDATE servers SET hall_threshold = 1 WHERE id = $1", int(s))

            sent: list[tuple[set[int], str]] = []

            async def spy(users, event, data):
                sent.append(({int(u) for u in users}, event))

            monkeypatch.setattr(hub, "send", spy)

            # Hall da Fama: nem ao vivo nem na lista para quem não vê o canal
            mid = (await client.post(f"/channels/{text}/messages", headers=ho, json={"content": "plano secreto"})).json()["id"]
            assert (await client.put(f"/messages/{mid}/reactions/x", headers=hv)).status_code == 200
            to = set().union(*[u for u, e in sent if e == "hall_add"])
            assert int(vip) in to and int(out) not in to
            assert len((await client.get(f"/servers/{s}/hall", headers=hv)).json()) == 1
            assert len((await client.get(f"/servers/{s}/hall", headers=ho)).json()) == 1
            assert (await client.get(f"/servers/{s}/hall", headers=hx)).json() == []
            assert (await client.get(f"/servers/{s}/hall?before={mid}", headers=hx)).json() == []

            # hype de call restrita: só quem pode entrar, e nada no chat aberto
            await core.pool().execute("UPDATE servers SET hype_cooldown = 1 WHERE id = $1", int(s))
            before = await core.pool().fetchval("SELECT count(*) FROM messages WHERE kind = 'hype'")
            assert (await client.post(f"/channels/{call}/hype", headers=ho)).json()["notified"] == 1
            to = set().union(*[u for u, e in sent if e == "hype"])
            assert to == {int(vip)}
            assert await core.pool().fetchval("SELECT count(*) FROM messages WHERE kind = 'hype'") == before

            # apagar o único cargo do canal não o abre para todo mundo
            assert (await client.delete(f"/roles/{role}", headers=ho)).status_code == 200
            for h in (hv, hx):
                assert (await client.get(f"/channels/{text}/messages", headers=h)).status_code == 404
            assert (await client.get(f"/channels/{text}/messages", headers=ho)).status_code == 200
            # o editor manda de volta o cargo antigo junto com o novo: fica só o novo
            novo = (await client.post(f"/servers/{s}/roles", headers=ho, json={"name": "Novo"})).json()["id"]
            r = await client.patch(f"/channels/{text}", headers=ho, json={"view_roles": [role, novo]})
            assert r.status_code == 200 and r.json()["view_roles"] == [novo]
            assert (await client.patch(f"/channels/{text}", headers=ho, json={"view_roles": ["999"]})).status_code == 400
            assert (await client.patch(f"/channels/{text}", headers=ho, json={"view_roles": []})).status_code == 200
            assert (await client.get(f"/channels/{text}/messages", headers=hx)).status_code == 200


@pytest.mark.asyncio
async def test_no_text_path_skips_moderation():
    import json

    from app import core
    from app.main import app
    from app.moderacao import clean_automod
    from app.routes.chat_extra import send_due

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            people = await _people(client, 2)
            (ho, _), (hm, uid) = people
            s = await _server(client, people)
            c = (await client.post(f"/servers/{s}/channels", headers=ho, json={"name": "papo"})).json()["id"]
            mid = (await client.post(f"/channels/{c}/messages", headers=hm, json={"content": "oi"})).json()["id"]
            cfg = clean_automod({})
            cfg["words"].update(on=True, list=["proibida"], timeout=False, alert=False)
            await core.pool().execute("UPDATE servers SET automod = $2 WHERE id = $1", int(s), json.dumps(cfg))
            later = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()

            async def attempts(text: str) -> list[int]:
                return [r.status_code for r in (
                    await client.patch(f"/messages/{mid}", headers=hm, json={"content": text}),
                    await client.post(f"/channels/{c}/messages", headers=hm, json={"content": f"/votar {text} | a | b"}),
                    await client.post(f"/channels/{c}/polls", headers=hm, json={"question": "q", "options": ["a", text]}),
                    await client.post(f"/channels/{c}/scheduled", headers=hm, json={"content": text, "send_at": later}),
                )]

            assert await attempts("palavra proibida") == [403] * 4
            assert await attempts("tudo certo") == [200] * 4

            # de castigo: nada passa, nem reação, e a agendada que venceu é descartada
            await core.pool().execute("UPDATE members SET timeout_until = now() + interval '1 hour' WHERE server_id = $1 AND user_id = $2", int(s), int(uid))
            assert await attempts("tudo certo") == [403] * 4
            assert (await client.put(f"/messages/{mid}/reactions/x", headers=hm)).status_code == 403
            await core.pool().execute("UPDATE scheduled_messages SET send_at = now() WHERE author_id = $1", int(uid))
            n = await core.pool().fetchval("SELECT count(*) FROM messages WHERE channel_id = $1", int(c))
            await send_due()
            assert await core.pool().fetchval("SELECT count(*) FROM messages WHERE channel_id = $1", int(c)) == n

            # teto de reações diferentes
            for i in range(20):
                assert (await client.put(f"/messages/{mid}/reactions/e{i}", headers=ho)).status_code == 200
            assert (await client.put(f"/messages/{mid}/reactions/e20", headers=ho)).status_code == 400
            assert (await client.put(f"/messages/{mid}/reactions/e3", headers=ho)).status_code == 200


@pytest.mark.asyncio
async def test_revoked_session_spotify_and_birthday_day(monkeypatch):
    from app import core
    from app.main import app
    from app.realtime import hub
    from app.routes import eventos_servidor as ev, ouvindo

    class FakeWs:
        closed = 0

        async def close(self, code: int, reason: str = "") -> None:
            self.closed = code

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            people = await _people(client, 2)
            (ha, ua), (hb, ub) = people
            # quem só escuta também cai quando a sessão acaba
            sa = (await core.user_from_token(ha["Authorization"][7:]))[1]
            sb = (await core.user_from_token(hb["Authorization"][7:]))[1]
            gone, alive = FakeWs(), FakeWs()
            hub.session_of.update({gone: sa, alive: sb})
            try:
                await core.pool().execute("DELETE FROM sessions WHERE id = $1", sa)
                assert await hub.drop_revoked_sessions() == 1
                assert gone.closed == 4001 and alive.closed == 0
            finally:
                hub.session_of.pop(gone, None)
                hub.session_of.pop(alive, None)

            # Spotify: link feito por A, aberto no navegador de B
            called = []

            class NoNet:
                def __init__(self, *a, **k):
                    called.append(1)
                    raise RuntimeError("sem rede no teste")

            monkeypatch.setattr(ouvindo.httpx, "AsyncClient", NoNet)
            state = ouvindo._state_for(int(ua))
            await ouvindo.spotify_callback(code="x", state=state, cdg_session=hb["Authorization"][7:])
            assert called == []
            await ouvindo.spotify_callback(code="x", state=ouvindo._state_for(int(ub)), cdg_session=hb["Authorization"][7:])
            assert called == [1]

            # virou o dia: os servidores com aniversariante de ontem ou de hoje são reenviados
            s = (await client.post("/servers", headers=hb, json={"name": "Niver"})).json()["id"]
            await client.put(f"/servers/{s}/aniversario", headers=hb, json={"day": 3, "month": 5, "share": True})
            announced = []

            async def fake(server_id):
                announced.append(server_id)

            monkeypatch.setattr(ev, "announce_server", fake)
            await ev.refresh_birthday_day(date(2027, 5, 4), date(2027, 5, 3))
            assert int(s) in announced
            announced.clear()
            await ev.refresh_birthday_day(date(2027, 5, 6), date(2027, 5, 5))
            assert int(s) not in announced
            # repetir o mesmo aniversário não reenvia o servidor
            await client.put(f"/servers/{s}/aniversario", headers=hb, json={"day": 3, "month": 5, "share": True})
            assert announced == []
