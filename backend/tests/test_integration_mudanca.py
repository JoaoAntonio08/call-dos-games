"""Noite da Mudança: acontece uma vez, e quem ficou na call ganha o selo de Fundador do servidor."""

from __future__ import annotations

import asyncio
import os
from datetime import datetime, timedelta, timezone

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_noite_da_mudanca():
    from app import core
    from app.main import app
    from app.routes import noites

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2):
                r = await client.post("/auth/register", json={
                    "email": f"mu-{tag}-{n}@example.invalid", "username": f"mu{tag % 10**8}{n}",
                    "display_name": f"Mudou {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            client.cookies.clear()
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            ids = [int(s["user"]["id"]) for s in sessions]
            db = core.pool()
            s = (await client.post("/servers", headers=h[0], json={"name": "Nova"})).json()
            srv = int(s["id"])
            await db.execute("INSERT INTO members (server_id, user_id) VALUES ($1, $2)", srv, ids[1])
            voice = next(c["id"] for c in s["channels"] if c["type"] == "voice")
            body = {"title": "Noite da Mudança", "starts_at": (datetime.now(timezone.utc) + timedelta(days=1)).isoformat(),
                    "weekly": True, "voice_channel_id": voice, "activity": "mudanca"}
            # dois cliques juntos (ou a internet repetindo o pedido) criam uma noite só, e os dois recebem a mesma
            rs = await asyncio.gather(*(client.post(f"/servers/{srv}/noites", headers=h[0], json=body) for _ in range(4)))
            assert [r.status_code for r in rs] == [200] * 4, [r.text for r in rs]
            assert len({r.json()["id"] for r in rs}) == 1
            assert await db.fetchval("SELECT count(*) FROM server_events WHERE server_id = $1", srv) == 1
            ev = rs[0].json()
            assert ev["weekly"] is False, "a mudança não se repete"
            assert (await client.post(f"/servers/{srv}/noites", headers=h[0], json={**body, "title": "Outra"})).status_code == 409
            # o gêmeo gravou logo depois da primeira conferência: ainda recebe a mesma noite
            from app.routes import noites

            same, calls = noites._same_move, []

            async def late(*a):
                calls.append(1)
                return None if len(calls) == 1 else await same(*a)

            noites._same_move = late
            try:
                r = await client.post(f"/servers/{srv}/noites", headers=h[0], json=body)
            finally:
                noites._same_move = same
            assert r.status_code == 200 and r.json()["id"] == ev["id"] and len(calls) == 2
            # duas diferentes ao mesmo tempo, e uma noite comum virando mudança: também só cabe uma
            s2 = (await client.post("/servers", headers=h[0], json={"name": "Nova 2"})).json()
            two = {**body, "voice_channel_id": next(c["id"] for c in s2["channels"] if c["type"] == "voice")}
            s2 = s2["id"]
            rs = await asyncio.gather(*(client.post(f"/servers/{s2}/noites", headers=h[0], json={**two, "title": t}) for t in ("Uma", "Duas", "Três")))
            assert sorted(r.status_code for r in rs) == [200, 409, 409]
            comum = (await client.post(f"/servers/{s2}/noites", headers=h[0], json={**two, "activity": ""})).json()["id"]
            assert (await client.patch(f"/noites/{comum}", headers=h[0], json=two)).status_code == 409
            assert (await client.patch(f"/noites/{ev['id']}", headers=h[0], json={**body, "title": "Mudança"})).status_code == 200

            # a noite passou: o 1 ficou, o 2 só deu uma olhada
            night = datetime.now(timezone.utc) - timedelta(hours=4)
            await db.execute("UPDATE server_events SET starts_at = $2, started_for = $2, duration_min = 60 WHERE id = $1", int(ev["id"]), night)
            for uid, secs in ((ids[0], noites.MIN_PRESENCE + 5), (ids[1], noites.MIN_PRESENCE - 1)):
                await db.execute("INSERT INTO event_attendance (server_id, night, user_id, event_id, title, seconds) VALUES ($1,$2,$3,$4,'Mudança',$5)", srv, night, uid, int(ev["id"]), secs)
            await noites.tick()

            async def selos(uid):
                r = await client.get(f"/servers/{srv}/members/{uid}/perfil", headers=h[1])
                return [x["id"] for x in r.json()["selos"]]

            assert "mudanca" in await selos(ids[0])
            assert "mudanca" not in await selos(ids[1])
            r = await client.post(f"/servers/{srv}/noites", headers=h[0], json=body)
            assert r.status_code == 409, "a casa só muda uma vez"
