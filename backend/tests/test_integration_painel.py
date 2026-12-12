"""Painel do servidor: só admin vê; soma das calls por hora, pico, canais mais usados e calls por dia."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_painel_admin_only_and_numbers():
    from app import conquistas, core
    from app.main import app
    from app.realtime import hub

    async with app.router.lifespan_context(app):
        db = core.pool()
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2):
                r = await client.post("/auth/register", json={
                    "email": f"painel-{tag}-{n}@example.invalid", "username": f"pn{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                assert r.status_code == 200, r.text
                sessions.append(r.json())
            a, b = (int(s["user"]["id"]) for s in sessions)
            ha, hb = ({"Authorization": f"Bearer {s['token']}"} for s in sessions)
            srv, voz, txt = core.new_id(), core.new_id(), core.new_id()
            await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Turma', $2)", srv, a)
            await db.execute("INSERT INTO members (server_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'member')", srv, a, b)
            await db.execute(
                "INSERT INTO channels (id, server_id, type, name, view_roles) VALUES ($1, $3, 'voice', 'Sala secreta', ARRAY[1]::bigint[]), ($2, $3, 'text', 'geral', '{}')",
                voz, txt, srv,
            )
            for i in range(3):
                await db.execute("INSERT INTO messages (id, channel_id, author_id, content) VALUES ($1, $2, $3, $4)", core.new_id(), txt, a, f"oi {i}")

            # uma call privada com 3 pessoas por 2 minutos entra no painel; call com 1 pessoa não conta
            sozinho = core.new_id()
            hub.voice[voz] = {a: {}, b: {}, 999: {}}
            hub.voice[sozinho] = {a: {}}
            try:
                await conquistas.add_hours(60)
                await conquistas.add_hours(60)
            finally:
                hub.voice.pop(voz, None)
                hub.voice.pop(sozinho, None)

            assert (await client.get(f"/servers/{srv}/painel", headers=hb)).status_code == 403
            r = await client.get(f"/servers/{srv}/painel", headers=ha)
            assert r.status_code == 200, r.text
            p = r.json()
            assert p["call_hours_7d"] == round(120 / 3600, 1)
            assert p["most_people_7d"] == 3
            assert p["top_voice"]["name"] == "Sala secreta"
            assert p["top_text"] == {"id": str(txt), "name": "geral", "messages": 3}
            assert p["messages_7d"] == 3
            assert len(p["days"]) == 14 and len(p["by_hour"]) == 24
            assert p["peak_hour"] is not None and 0 <= p["peak_hour"] < 24
