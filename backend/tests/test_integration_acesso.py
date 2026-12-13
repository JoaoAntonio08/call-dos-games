"""Convites e acesso: cargos pelo convite, pausar convites, regras na entrada e entrada mediante pedido."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_invites_pause_rules_and_requests():
    from app import core
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3, 4):
                r = await client.post("/auth/register", json={
                    "email": f"acs-{tag}-{n}@example.invalid", "username": f"acs{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                assert r.status_code == 200, r.text
                sessions.append(r.json())
            a, b, c, d = (int(s["user"]["id"]) for s in sessions)
            ha, hb, hc, hd = ({"Authorization": f"Bearer {s['token']}"} for s in sessions)
            srv = (await client.post("/servers", headers=ha, json={"name": "Turma"})).json()["id"]
            role = (await client.post(f"/servers/{srv}/roles", headers=ha, json={"name": "Novato"})).json()["id"]

            # convite que dá cargo: aparece na lista com o cargo, e quem entra já ganha
            code = (await client.post(f"/servers/{srv}/invites", headers=ha, json={"roles": [role], "max_uses": 5})).json()["code"]
            lst = (await client.get(f"/servers/{srv}/invites", headers=ha)).json()
            assert lst[0]["roles"] == [role] and lst[0]["max_uses"] == 5 and lst[0]["creator_id"] == str(a)
            r = await client.post(f"/invites/{code}/join", headers=hb)
            assert r.status_code == 200, r.text
            assert await db.fetchval("SELECT 1 FROM member_roles WHERE server_id = $1 AND user_id = $2 AND role_id = $3", int(srv), b, int(role))
            # membro comum não consegue dar cargo pelo convite
            mcode = (await client.post(f"/servers/{srv}/invites", headers=hb, json={"roles": [role]})).json()["code"]
            assert await db.fetchval("SELECT roles FROM invites WHERE code = $1", mcode) == []
            assert (await client.get(f"/servers/{srv}/acesso", headers=hb)).status_code == 403

            # pausar convites: link não abre, e não dá para criar
            assert (await client.patch(f"/servers/{srv}/acesso", headers=ha, json={"invites_paused": True})).json()["invites_paused"]
            r = await client.get(f"/invites/{code}")
            assert r.status_code == 404 and "pausados" in r.json()["error"]
            assert (await client.post(f"/servers/{srv}/invites", headers=hb, json={})).status_code == 403
            await client.patch(f"/servers/{srv}/acesso", headers=ha, json={"invites_paused": False})

            # regras: aparecem na prévia e precisam ser aceitas
            r = await client.patch(f"/servers/{srv}/acesso", headers=ha, json={"rules": ["Sem spoiler", "  ", "Respeito"]})
            assert r.json()["rules"] == ["Sem spoiler", "Respeito"]
            prev = (await client.get(f"/invites/{code}")).json()
            assert prev["rules"] == ["Sem spoiler", "Respeito"] and prev["join_mode"] == "convite"
            r = await client.post(f"/invites/{code}/join", headers=hc)
            assert r.status_code == 400 and "regras" in r.json()["error"]
            assert (await client.post(f"/invites/{code}/join", headers=hc, json={"accept_rules": True})).status_code == 200

            # mediante pedido: vira pedido, admin aprova (com o cargo do convite) ou recusa
            await client.patch(f"/servers/{srv}/acesso", headers=ha, json={"join_mode": "pedido", "rules": []})
            r = await client.post(f"/invites/{code}/join", headers=hd, json={"message": "sou amigo do Pessoa 2"})
            assert r.json()["pending"] is True
            assert not await db.fetchval("SELECT 1 FROM members WHERE server_id = $1 AND user_id = $2", int(srv), d)
            acc = (await client.get(f"/servers/{srv}/acesso", headers=ha)).json()
            assert [q["user_id"] for q in acc["requests"]] == [str(d)] and acc["requests"][0]["message"] == "sou amigo do Pessoa 2"
            r = await client.post(f"/servers/{srv}/pedidos/{d}?approve=true", headers=ha)
            assert r.status_code == 200 and r.json()["requests"] == []
            assert await db.fetchval("SELECT 1 FROM member_roles WHERE server_id = $1 AND user_id = $2 AND role_id = $3", int(srv), d, int(role))
            assert await db.fetchval("SELECT uses FROM invites WHERE code = $1", code) == 3
            # recusar: sai da fila e não entra
            await client.delete(f"/servers/{srv}/members/{d}", headers=ha)
            await client.post(f"/invites/{code}/join", headers=hd, json={})
            await client.post(f"/servers/{srv}/pedidos/{d}?approve=false", headers=ha)
            assert not await db.fetchval("SELECT 1 FROM members WHERE server_id = $1 AND user_id = $2", int(srv), d)
            assert (await client.post(f"/servers/{srv}/pedidos/{d}?approve=true", headers=ha)).status_code == 404

            actions = [e["action"] for e in (await client.get(f"/servers/{srv}/auditoria", headers=ha)).json()["entries"]]
            assert "request_approve" in actions and "request_deny" in actions and "access_update" in actions
