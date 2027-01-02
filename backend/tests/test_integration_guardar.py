"""Salvar e encaminhar: quem pode, o que some e o que não vaza."""

from __future__ import annotations

import json
import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_save_and_forward(monkeypatch):
    from app import core
    from app.main import app
    from app.routes import guardar

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"gd-{tag}-{n}@example.invalid", "username": f"gd{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            client.cookies.clear()
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            a, b, c = (int(s["user"]["id"]) for s in sessions)
            db = core.pool()
            srv = (await client.post("/servers", headers=h[0], json={"name": "Casa"})).json()
            server = int(srv["id"])
            await db.execute("INSERT INTO members (server_id, user_id) VALUES ($1, $2)", server, b)
            text = next(x["id"] for x in srv["channels"] if x["type"] == "text")
            other = (await client.post(f"/servers/{server}/channels", headers=h[0], json={"name": "outro", "type": "text"})).json()["id"]
            secret = (await client.post(f"/servers/{server}/channels", headers=h[0], json={"name": "diretoria", "type": "text"})).json()["id"]
            role = core.new_id()
            await db.execute("INSERT INTO roles (id, server_id, name) VALUES ($1, $2, 'vip')", role, server)
            await db.execute("UPDATE channels SET view_roles = $2 WHERE id = $1", int(secret), [role])
            dm = (await client.post("/dms", headers=h[1], json={"user_id": str(c)})).json()["id"]

            async def say(n, cid, content, **extra):
                r = await client.post(f"/channels/{cid}/messages", headers=h[n], json={"content": content, **extra})
                assert r.status_code == 200, r.text
                return r.json()["id"]

            async def saved(n):
                r = (await client.get("/me/salvas", headers=h[n])).json()
                assert r["total"] == len(r["items"]) == len((await client.get("/me/salvas/ids", headers=h[n])).json())
                return [m["content"] for m in r["items"]]

            async def forward(n, mid, to, comment=""):
                return await client.post(f"/messages/{mid}/encaminhar", headers=h[n], json={"channel_id": to, "comment": comment})

            # ---- salvar: particular, sem repetir, na ordem em que salvou
            m1, m2 = await say(0, text, "um"), await say(0, text, "dois")
            for m in (m2, m1, m1):
                assert (await client.put(f"/messages/{m}/salvar", headers=h[1])).status_code == 200
            assert await saved(1) == ["um", "dois"] and await saved(0) == []
            assert (await client.put(f"/messages/{m1}/salvar", headers=h[2])).status_code == 404  # fora do servidor
            await client.delete(f"/messages/{m1}/salvar", headers=h[1])
            assert await saved(1) == ["dois"]
            await client.delete(f"/messages/{m2}", headers=h[0])
            assert await saved(1) == []
            # comando que só a pessoa vê não dá para salvar nem encaminhar
            hidden = await say(1, text, "/fila")
            assert (await client.put(f"/messages/{hidden}/salvar", headers=h[1])).status_code == 404
            assert (await forward(1, hidden, dm)).status_code == 404

            # perdeu o acesso ao canal: some da lista (e volta com o acesso); tirar da lista funciona mesmo assim
            s1 = await say(0, secret, "plano secreto")
            assert (await client.put(f"/messages/{s1}/salvar", headers=h[1])).status_code == 404
            await db.execute("INSERT INTO member_roles (server_id, user_id, role_id) VALUES ($1, $2, $3)", server, b, role)
            assert (await client.put(f"/messages/{s1}/salvar", headers=h[1])).status_code == 200
            assert await saved(1) == ["plano secreto"]
            await db.execute("DELETE FROM member_roles WHERE user_id = $1", b)
            assert await saved(1) == []
            assert (await forward(1, s1, dm)).status_code == 404
            await db.execute("INSERT INTO member_roles (server_id, user_id, role_id) VALUES ($1, $2, $3)", server, b, role)

            # ---- encaminhar: canal restrito não sai dele, nem pela mão do dono
            for n, to in ((1, dm), (1, text), (0, text)):
                r = await forward(n, s1, to)
                assert r.status_code == 403 and "sai daqui" in r.text
            assert (await forward(1, s1, secret)).status_code == 200

            m3 = await say(0, text, "@todos olha o **link**")
            r = await forward(1, m3, other, "vejam")
            assert r.status_code == 200
            got = r.json()
            assert got["content"] == "vejam" and got["author"]["id"] == str(b)
            assert got["forward"] == {"text": "@todos olha o **link**", "channel_id": text, "channel_name": srv["channels"][0]["name"] if srv["channels"][0]["id"] == text else got["forward"]["channel_name"]}
            # para fora do servidor, não diz de onde veio
            r = (await forward(1, m3, dm)).json()
            assert r["content"] == "" and r["forward"] == {"text": "@todos olha o **link**", "channel_id": None, "channel_name": None}
            # o canal virou restrito depois: o nome dele some das cópias
            await db.execute("UPDATE channels SET view_roles = $2 WHERE id = $1", int(text), [role])
            msgs = (await client.get(f"/channels/{other}/messages", headers=h[1])).json()
            assert msgs[-1]["forward"]["channel_name"] is None
            await db.execute("UPDATE channels SET view_roles = '{}' WHERE id = $1", int(text))
            # encaminhar a encaminhada leva o original, não o comentário
            r = (await forward(1, got["id"], dm, "de novo")).json()
            assert r["content"] == "de novo" and r["forward"]["text"] == "@todos olha o **link**"
            # quem não está no destino não manda para lá; canal em que só cargo escreve também não
            assert (await forward(0, m3, dm)).status_code == 404
            await db.execute("UPDATE channels SET send_roles = $2 WHERE id = $1", int(other), [core.new_id()])
            assert (await forward(1, m3, other)).status_code == 403
            await db.execute("UPDATE channels SET send_roles = '{}' WHERE id = $1", int(other))

            # castigo e AutoMod do destino valem para o que vem junto, e não só para o comentário
            await db.execute("UPDATE servers SET automod = $2::jsonb WHERE id = $1", server, json.dumps({"words": {"on": True, "list": ["pamonha"]}}))
            d1 = await say(1, dm, "pamonha fresquinha")
            assert (await forward(1, d1, other)).status_code == 403
            await db.execute("UPDATE servers SET automod = '{}'::jsonb WHERE id = $1", server)
            assert (await forward(1, d1, other)).status_code == 200
            await db.execute("UPDATE members SET timeout_until = now() + interval '1 hour' WHERE server_id = $1 AND user_id = $2", server, b)
            assert (await forward(1, d1, other)).status_code == 403
            await db.execute("UPDATE members SET timeout_until = NULL WHERE server_id = $1", server)

            # anexo: quem recebe a encaminhada passa a ver o arquivo; quem não recebeu continua sem ver
            up = (await client.post("/files", headers=h[1], files={"file": ("nota.txt", b"oi", "text/plain")})).json()
            d2 = await say(1, dm, "", attachment_ids=[up["id"]])
            assert (await client.get(f"/files/{up['id']}", headers=h[0])).status_code in (401, 403, 404)
            assert (await forward(1, d2, other)).status_code == 200
            assert (await client.get(f"/files/{up['id']}", headers=h[0])).status_code == 200

            # desistir do anexo: só o dono, e só enquanto nenhuma mensagem usa
            assert (await client.delete(f"/files/{up['id']}", headers=h[1])).status_code == 404, "já está numa mensagem"
            solto = (await client.post("/files", headers=h[1], files={"file": ("solta.txt", b"oi", "text/plain")})).json()["id"]
            rel = await db.fetchval("SELECT path FROM files WHERE id = $1", int(solto))
            assert (core.settings.upload_dir / rel).exists()
            assert (await client.delete(f"/files/{solto}", headers=h[0])).status_code == 404
            assert (await client.delete(f"/files/{solto}", headers=h[1])).status_code == 200
            assert not (core.settings.upload_dir / rel).exists()
            assert (await client.get(f"/files/{solto}", headers=h[1])).status_code == 404

            # entradas e votação não se encaminham; busca acha o texto encaminhado
            poll = (await client.post(f"/channels/{text}/messages", headers=h[0], json={"content": "/votar a? | b | c"})).json()["id"]
            assert (await forward(0, poll, other)).status_code == 400
            assert (await client.put(f"/messages/{poll}/salvar", headers=h[0])).status_code == 200
            found = (await client.get(f"/channels/{other}/search?q=pamonha", headers=h[0])).json()
            assert len(found) == 1

            # limite da lista
            monkeypatch.setattr(guardar, "MAX_SAVED", 1)
            assert (await client.put(f"/messages/{m3}/salvar", headers=h[0])).status_code == 400
            assert (await client.put(f"/messages/{poll}/salvar", headers=h[0])).status_code == 200
            assert a
