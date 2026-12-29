"""Ponte: quem está no canal sabe que ele vai para o Discord, e apagar aqui apaga lá. E a exportação completa."""

from __future__ import annotations

import asyncio
import os
from datetime import datetime, timezone

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_badge_delete_and_export(monkeypatch):
    from app import core
    from app.main import app
    from app.routes import discord as dc

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            s = []
            for n in (1, 2):
                s.append((await client.post("/auth/register", json={
                    "email": f"pa-{tag}-{n}@example.invalid", "username": f"pa{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })).json())
            h = [{"Authorization": f"Bearer {x['token']}"} for x in s]
            a, b = (int(x["user"]["id"]) for x in s)
            db = core.pool()
            srv = (await client.post("/servers", headers=h[0], json={"name": "Casa"})).json()
            server = int(srv["id"])
            ch = next(c for c in srv["channels"] if c["type"] == "text")
            cid = int(ch["id"])
            assert ch["discord"] is None
            await db.execute("INSERT INTO members (server_id, user_id) VALUES ($1, $2)", server, b)

            calls: list[tuple[str, str]] = []
            gate = asyncio.Event()
            gate.set()

            async def rest(method, path, **kw):
                calls.append((method, path))
                if method == "POST":
                    await gate.wait()
                    return httpx.Response(200, json={"id": str(900 + len(calls))})
                return httpx.Response(204)

            jobs: list[asyncio.Future] = []
            monkeypatch.setattr(dc, "_rest", rest)
            monkeypatch.setattr(dc, "TOKEN", "x")
            monkeypatch.setattr(dc.ponte, "submit", lambda f, *args: jobs.append(asyncio.ensure_future(f(*args))))
            dc.ponte.put({
                "channel_id": cid, "discord_channel_id": "77", "discord_name": "geral-dc", "guild_name": "G",
                "webhook_id": "5", "webhook_token": "tok-secreto", "created_by": a, "created_at": datetime.now(timezone.utc),
            })
            try:
                # qualquer membro vê que o canal é ligado, sem ver o segredo do webhook
                from app.routes.servers import server_out

                seen = await server_out(server, b)
                assert next(c for c in seen["channels"] if c["id"] == ch["id"])["discord"] == "geral-dc"
                assert "tok-secreto" not in str(seen)

                async def say(t):
                    r = await client.post(f"/channels/{cid}/messages", headers=h[0], json={"content": t})
                    assert r.status_code == 200, r.text
                    return r.json()["id"]

                # apagou aqui: a cópia de lá também vai
                mid = await say("oi")
                await asyncio.gather(*jobs)
                copy = await db.fetchval("SELECT discord_id FROM discord_sent WHERE message_id = $1", int(mid))
                assert copy and calls[-1] == ("POST", "/webhooks/5/tok-secreto?wait=true")
                assert (await client.delete(f"/messages/{mid}", headers=h[0])).status_code == 200
                await asyncio.gather(*jobs)
                assert calls[-1] == ("DELETE", f"/webhooks/5/tok-secreto/messages/{copy}")

                # apagou enquanto ainda estava indo: a que chegar lá é apagada em seguida
                gate.clear()
                mid = await say("rapidinho")
                await asyncio.sleep(0.05)
                assert (await client.delete(f"/messages/{mid}", headers=h[0])).status_code == 200
                assert calls[-1][0] == "POST"
                gate.set()
                await asyncio.gather(*jobs)
                assert calls[-1][0] == "DELETE"

                # ponte refeita com outro webhook: não tenta apagar com o errado
                mid = await say("antiga")
                await asyncio.gather(*jobs)
                dc.ponte.by_channel[cid]["webhook_id"] = "6"
                n = len(calls)
                assert (await client.delete(f"/messages/{mid}", headers=h[0])).status_code == 200
                await asyncio.gather(*jobs)
                assert len(calls) == n
            finally:
                dc.ponte.drop(cid)

            # ---- exportação completa, só do que é da pessoa
            other = (await client.post(f"/channels/{cid}/messages", headers=h[1], json={"content": "da outra pessoa"})).json()["id"]
            await db.execute("INSERT INTO reactions (message_id, user_id, emoji) VALUES ($1, $2, 'x'), ($1, $3, 'y')", int(other), a, b)
            await db.execute("UPDATE users SET birthday = '05-20', steam_id = '7656' WHERE id = $1", a)
            await db.execute("INSERT INTO spotify_links (user_id, refresh_token) VALUES ($1, 'segredo-do-spotify')", a)
            await db.execute("INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES ('https://push.invalid/1', $1, 'chavepub', 'chavepriv')", a)
            await db.execute("INSERT INTO server_bans (server_id, user_id, reason) VALUES ($1, $2, 'motivo-interno')", server, a)
            for who, title in ((a, "Minha"), (b, "Alheia")):
                await db.execute("INSERT INTO music_log (server_id, channel_id, video_id, title, played_by) VALUES ($1, $2, 'v', $3, $4)", server, cid, title, who)
            await db.execute("INSERT INTO event_attendance (server_id, night, user_id, event_id, title) VALUES ($1, now(), $2, 1, 'Noite')", server, a)
            await db.execute("INSERT INTO stats_monthly (server_id, user_id, month, call_seconds) VALUES ($1, $2, '2026-12', 60)", server, a)
            r = await client.get("/me/export", headers=h[0])
            assert r.status_code == 200, r.text
            d = r.json()
            assert d["mais_do_perfil"]["aniversario"] == "05-20" and d["mais_do_perfil"]["spotify_ligado_em"]
            assert d["reacoes"] == [{"mensagem": other, "emoji": "x"}]
            assert [m["musica"] for m in d["musicas_que_voce_tocou"]] == ["Minha"]
            assert d["presenca_em_eventos"][0]["evento"] == "Noite" and d["uso_por_mes"][0]["segundos_em_call"] == 60
            assert len(d["avisos_com_app_fechado"]) == 1 and d["banido_de"][0]["servidor"] == "Casa"
            for secret in ("segredo-do-spotify", "chavepub", "chavepriv", "push.invalid", "motivo-interno", "da outra pessoa", "Alheia"):
                assert secret not in r.text
