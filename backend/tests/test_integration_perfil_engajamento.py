"""Perfil do servidor e engajamento: faixa, características, jogos, canal do sistema, avisos de entrada/saída, ausentes e notificação."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_profile_and_engagement_settings():
    from app import core
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"eng-{tag}-{n}@example.invalid", "username": f"eng{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                assert r.status_code == 200, r.text
                sessions.append(r.json())
            a, b, c = (int(s["user"]["id"]) for s in sessions)
            ha, hb, hc = ({"Authorization": f"Bearer {s['token']}"} for s in sessions)
            srv = (await client.post("/servers", headers=ha, json={"name": "Turma"})).json()
            sid_ = srv["id"]
            first = next(ch["id"] for ch in srv["channels"] if ch["type"] == "text")
            sysch = (await client.post(f"/servers/{sid_}/channels", headers=ha, json={"type": "text", "name": "chegadas"})).json()["id"]
            afk = (await client.post(f"/servers/{sid_}/channels", headers=ha, json={"type": "voice", "name": "ausentes"})).json()["id"]

            # perfil: faixa, até 5 características (sem vazias), jogos sem repetir
            r = await client.patch(f"/servers/{sid_}", headers=ha, json={
                "banner_color": "#E0457B",
                "traits": [{"emoji": "🎮", "label": "Jogatina"}, {"emoji": "", "label": "  "}] + [{"emoji": "⭐", "label": f"T{i}"} for i in range(6)],
                "games": ["Valorant", "valorant", " Minecraft ", ""],
            })
            assert r.status_code == 200, r.text
            full = (await client.get(f"/servers/{sid_}", headers=ha)).json()
            assert full["banner_color"] == "#e0457b"
            assert len(full["traits"]) == 5 and full["traits"][0] == {"emoji": "🎮", "label": "Jogatina"}
            assert full["games"] == ["Valorant", "Minecraft"] and full["created_at"]
            assert (await client.patch(f"/servers/{sid_}", headers=ha, json={"banner_color": "rosa"})).status_code == 400

            # engajamento: canal do sistema e ausentes precisam ser do tipo certo e do servidor
            assert (await client.patch(f"/servers/{sid_}", headers=ha, json={"system_channel": afk})).status_code == 400
            assert (await client.patch(f"/servers/{sid_}", headers=ha, json={"afk_channel": sysch})).status_code == 400
            assert (await client.patch(f"/servers/{sid_}", headers=ha, json={"afk_timeout": 7})).status_code == 400
            assert (await client.patch(f"/servers/{sid_}", headers=ha, json={"default_notify": "nada"})).status_code == 400
            r = await client.patch(f"/servers/{sid_}", headers=ha, json={
                "system_channel": sysch, "afk_channel": afk, "afk_timeout": 15, "default_notify": "mentions", "sys_leave": True,
            })
            assert r.status_code == 200
            full = (await client.get(f"/servers/{sid_}", headers=ha)).json()
            assert (full["system_channel"], full["afk_channel"], full["afk_timeout"], full["default_notify"]) == (sysch, afk, 15, "mentions")
            assert full["sys_welcome"] and full["sys_wave"] and full["sys_leave"]
            assert (await client.patch(f"/servers/{sid_}", headers=hb, json={"afk_timeout": 5})).status_code in (403, 404)

            # quem entra: aviso no canal do sistema (não no primeiro); quem sai: aviso de saída
            code = (await client.post(f"/servers/{sid_}/invites", headers=ha, json={})).json()["code"]
            assert (await client.post(f"/invites/{code}/join", headers=hb)).status_code == 200
            kinds = lambda ch: db.fetch("SELECT kind, author_id FROM messages WHERE channel_id = $1 ORDER BY id", int(ch))  # noqa: E731
            assert [(r["kind"], r["author_id"]) for r in await kinds(sysch)] == [("join", b)]
            assert not [r for r in await kinds(first) if r["kind"] == "join"]
            assert (await client.delete(f"/servers/{sid_}/members/{b}", headers=hb)).status_code == 200
            assert [r["kind"] for r in await kinds(sysch)] == ["join", "leave"]

            # boas-vindas desligadas: entra sem aviso; canal do sistema apagado volta para o primeiro canal
            await client.patch(f"/servers/{sid_}", headers=ha, json={"sys_welcome": False})
            assert (await client.post(f"/invites/{code}/join", headers=hc)).status_code == 200
            assert [r["kind"] for r in await kinds(sysch)] == ["join", "leave"]
            await client.patch(f"/servers/{sid_}", headers=ha, json={"sys_welcome": True})
            await client.delete(f"/channels/{sysch}", headers=ha)
            assert (await client.post(f"/invites/{code}/join", headers=hb)).status_code == 200
            assert [r["kind"] for r in await kinds(first)] == ["join"]
