"""Aparelhos conectados: listar e encerrar sessões, só as próprias."""

from __future__ import annotations

import os

import httpx
import pytest
from test_integration_revisao_privacidade import _people

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")

PW = "correct horse battery staple"


class Socket:
    closed = None

    async def close(self, code=1000, reason=""):
        self.closed = code


async def _login(client, username: str, agent: str) -> dict:
    r = await client.post("/auth/login", json={"login": username, "password": PW}, headers={"User-Agent": agent})
    return {"Authorization": f"Bearer {r.json()['token']}"}


async def _push(db, uid: str, session: int | None, name: str) -> None:
    await db.execute(
        "INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, session_id) VALUES ($1, $2, 'k', 'a', $3)",
        f"https://example.invalid/{uid}/{name}", int(uid), session,
    )


@pytest.mark.asyncio
async def test_devices_can_be_listed_and_disconnected(monkeypatch):
    from app import core, main
    from app.main import app
    from app.realtime import hub

    monkeypatch.setattr(main.settings, "auth_rate_limit", 1000)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            db = core.pool()
            (here, uid), (stranger, _) = await _people(client, 2)
            username = await db.fetchval("SELECT username FROM users WHERE id = $1", int(uid))
            phone = await _login(client, username, "Celular")
            pc = await _login(client, username, "PC da escola")
            client.cookies.clear()

            got = (await client.get("/auth/sessions", headers=here)).json()
            assert [d["current"] for d in got] == [True, False, False]
            assert {d["user_agent"] for d in got[1:]} == {"Celular", "PC da escola"}
            ids = {d["user_agent"]: d["id"] for d in got}
            assert len((await client.get("/auth/sessions", headers=stranger)).json()) == 1

            # outra pessoa não encerra; o aparelho em uso também não, por aqui
            assert (await client.delete(f"/auth/sessions/{ids['Celular']}", headers=stranger)).status_code == 404
            assert (await client.delete(f"/auth/sessions/{got[0]['id']}", headers=here)).status_code == 400
            assert (await client.get("/auth/sessions", headers=phone)).status_code == 200

            # desconectar fecha a conexão na hora e para os avisos daquele aparelho
            ws = Socket()
            hub.session_of[ws] = int(ids["Celular"])
            hub.sockets.setdefault(int(uid), set()).add(ws)
            await _push(db, uid, int(ids["Celular"]), "celular")
            await _push(db, uid, int(got[0]["id"]), "aqui")
            await _push(db, uid, None, "antigo")
            online = {d["user_agent"]: d["online"] for d in (await client.get("/auth/sessions", headers=here)).json()}
            assert online["Celular"] and not online["PC da escola"]
            assert (await client.delete(f"/auth/sessions/{ids['Celular']}", headers=here)).status_code == 200
            assert ws.closed == 4001 and ws not in hub.sockets[int(uid)]
            assert (await client.get("/auth/sessions", headers=phone)).status_code == 401
            assert (await client.get("/auth/sessions", headers=pc)).status_code == 200
            assert (await client.delete(f"/auth/sessions/{ids['Celular']}", headers=here)).status_code == 404
            left = "SELECT count(*) FROM push_subscriptions WHERE user_id = $1"
            assert await db.fetchval(left, int(uid)) == 2

            # todos os outros
            assert (await client.delete("/auth/sessions", headers=here)).json() == {"ended": 1}
            assert (await client.get("/auth/sessions", headers=pc)).status_code == 401
            assert (await client.get("/auth/sessions", headers=here)).status_code == 200
            assert (await client.get("/auth/sessions", headers=stranger)).status_code == 200
            assert await db.fetchval(left, int(uid)) == 1


@pytest.mark.asyncio
async def test_last_seen_moves_and_old_sessions_leave_the_list(monkeypatch):
    from app import core, main
    from app.main import app

    monkeypatch.setattr(main.settings, "auth_rate_limit", 1000)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            db = core.pool()
            ((h, uid),) = await _people(client, 1)
            username = await db.fetchval("SELECT username FROM users WHERE id = $1", int(uid))
            await db.execute("UPDATE sessions SET last_seen = now() - interval '3 days' WHERE user_id = $1", int(uid))
            await client.get("/auth/sessions", headers=h)
            assert await db.fetchval("SELECT last_seen > now() - interval '1 minute' FROM sessions WHERE user_id = $1", int(uid))
            # uso recente não grava de novo
            await db.execute("UPDATE sessions SET last_seen = now() - interval '2 minutes' WHERE user_id = $1", int(uid))
            await client.get("/auth/sessions", headers=h)
            assert await db.fetchval("SELECT last_seen < now() - interval '1 minute' FROM sessions WHERE user_id = $1", int(uid))

            # login vencido (60 dias) não aparece
            await _login(client, username, "Velho")
            await db.execute("UPDATE sessions SET created_at = now() - interval '61 days' WHERE user_agent = 'Velho' AND user_id = $1", int(uid))
            assert len((await client.get("/auth/sessions", headers=h)).json()) == 1

            # trocar a senha encerra as outras, e a daqui continua
            other = await _login(client, username, "Outro")
            client.cookies.clear()
            assert (await client.post("/auth/password", headers=h, json={"current": PW, "new": "outra senha bem longa"})).status_code == 200
            assert (await client.get("/auth/sessions", headers=other)).status_code == 401
            assert (await client.get("/auth/sessions", headers=h)).status_code == 200
