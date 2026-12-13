"""Moderação de ponta a ponta: banir, castigo, AutoMod com alerta e o registro de auditoria."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_ban_timeout_automod_and_audit():
    from app import core, moderacao
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"mod-{tag}-{n}@example.invalid", "username": f"mod{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                assert r.status_code == 200, r.text
                sessions.append(r.json())
            a, b, c = (int(s["user"]["id"]) for s in sessions)
            ha, hb, hc = ({"Authorization": f"Bearer {s['token']}"} for s in sessions)
            srv, ch, alert = core.new_id(), core.new_id(), core.new_id()
            await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Turma', $2)", srv, a)
            await db.execute(
                "INSERT INTO members (server_id, user_id, role, joined_at) VALUES ($1, $2, 'owner', now()), ($1, $3, 'member', now() - interval '1 day'), ($1, $4, 'member', now())",
                srv, a, b, c,
            )
            await db.execute("INSERT INTO channels (id, server_id, type, name) VALUES ($1, $2, 'text', 'geral'), ($3, $2, 'text', 'mods')", ch, srv, alert)

            # membro comum não mexe na moderação
            assert (await client.get(f"/servers/{srv}/moderacao", headers=hb)).status_code == 403
            # nível médio: quem entrou agora (c) espera; quem está há um dia (b) fala
            r = await client.patch(f"/servers/{srv}/moderacao", headers=ha, json={"verification": "medio"})
            assert r.status_code == 200 and r.json()["verification"] == "medio"
            r = await client.post(f"/channels/{ch}/messages", headers=hc, json={"content": "oi"})
            assert r.status_code == 403 and "acabou de entrar" in r.json()["error"]
            assert (await client.post(f"/channels/{ch}/messages", headers=hb, json={"content": "oi"})).status_code == 200

            # AutoMod: palavra bloqueada com alerta no canal dos mods e castigo de 10 min; o dono passa livre
            automod = {"words": {"on": True, "list": ["spoiler"], "alert": True, "timeout": True}, "alert_channel": str(alert), "timeout_minutes": 10}
            r = await client.patch(f"/servers/{srv}/moderacao", headers=ha, json={"automod": automod})
            assert r.json()["automod"]["words"]["list"] == ["spoiler"] and r.json()["automod"]["alert_channel"] == str(alert)
            assert (await client.post(f"/channels/{ch}/messages", headers=ha, json={"content": "spoiler do dono"})).status_code == 200
            r = await client.post(f"/channels/{ch}/messages", headers=hb, json={"content": "SPOILER: ele morre"})
            assert r.status_code == 403 and "AutoMod" in r.json()["error"]
            assert not await db.fetchval("SELECT 1 FROM messages WHERE channel_id = $1 AND content LIKE 'SPOILER%'", ch), "não gravou"
            assert "Bloqueei" in await db.fetchval("SELECT content FROM messages WHERE channel_id = $1 ORDER BY id DESC LIMIT 1", alert)
            r = await client.post(f"/channels/{ch}/messages", headers=hb, json={"content": "agora falo normal"})
            assert r.status_code == 403 and "castigo" in r.json()["error"]
            # tirar do castigo
            assert (await client.post(f"/servers/{srv}/members/{b}/castigo", headers=ha, json={"minutes": 0})).status_code == 200
            assert (await client.post(f"/channels/{ch}/messages", headers=hb, json={"content": "voltei"})).status_code == 200
            assert (await client.post(f"/servers/{srv}/members/{b}/castigo", headers=ha, json={"minutes": 7})).status_code == 400
            assert (await client.post(f"/servers/{srv}/members/{a}/castigo", headers=hb, json={"minutes": 5})).status_code == 403

            # banir: sai do servidor, não volta por convite, aparece na lista; revogar libera
            r = await client.post(f"/servers/{srv}/bans/{c}", headers=ha, json={"reason": "spam"})
            assert r.status_code == 200
            assert not await db.fetchval("SELECT 1 FROM members WHERE server_id = $1 AND user_id = $2", srv, c)
            bans = (await client.get(f"/servers/{srv}/bans", headers=ha)).json()
            assert [x["user_id"] for x in bans] == [str(c)] and bans[0]["reason"] == "spam"
            code = (await client.post(f"/servers/{srv}/invites", headers=ha, json={})).json()["code"]
            r = await client.post(f"/invites/{code}/join", headers=hc)
            assert r.status_code == 403 and "banido" in r.json()["error"]
            assert (await client.delete(f"/servers/{srv}/bans/{c}", headers=ha)).status_code == 200
            assert (await client.post(f"/invites/{code}/join", headers=hc)).status_code == 200
            assert (await client.post(f"/servers/{srv}/bans/{a}", headers=hb, json={})).status_code == 403, "membro não bane"

            # registro de auditoria: tudo que aconteceu, filtrável por ação e por quem fez
            log = (await client.get(f"/servers/{srv}/auditoria", headers=ha)).json()
            actions = [e["action"] for e in log["entries"]]
            for want in ("moderation_update", "automod_block", "member_timeout", "member_untimeout", "member_ban", "member_unban", "invite_create"):
                assert want in actions, want
            auto = [e for e in log["entries"] if e["action"] == "automod_block"]
            assert auto[0]["actor"] is None and "spoiler" in auto[0]["detail"]
            only = (await client.get(f"/servers/{srv}/auditoria?action=member_ban", headers=ha)).json()["entries"]
            assert [e["action"] for e in only] == ["member_ban"] and only[0]["target"] == "Pessoa 3"
            mine = (await client.get(f"/servers/{srv}/auditoria?actor={a}", headers=ha)).json()["entries"]
            assert all(e["actor"] and e["actor"]["id"] == str(a) for e in mine)
            assert (await client.get(f"/servers/{srv}/auditoria", headers=hb)).status_code == 403
    moderacao.spam.recent.clear()
