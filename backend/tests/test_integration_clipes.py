"""Clipe e anexos: o servidor recusa o clipe se o acordo mudou, e apagar arquivo nunca quebra mensagem nem perde a cota."""

from __future__ import annotations

import asyncio
import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")
ON = {"mic": True, "laugh": True}
OFF = {"mic": True, "laugh": False}


@pytest.mark.asyncio
async def test_clip_and_files(monkeypatch):
    from app import clipes, core, descarte, files, minigames
    from app.main import app
    from app.realtime import hub

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            h, ids = [], []
            for n in (1, 2, 3):
                r = (await client.post("/auth/register", json={
                    "email": f"cl-{tag}-{n}@example.invalid", "username": f"cl{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })).json()
                h.append({"Authorization": f"Bearer {r['token']}"})
                ids.append(int(r["user"]["id"]))
            client.cookies.clear()
            db = core.pool()
            srv = (await client.post("/servers", headers=h[0], json={"name": "Casa"})).json()
            for u in ids[1:]:
                await db.execute("INSERT INTO members (server_id, user_id) VALUES ($1, $2)", int(srv["id"]), u)
            text = next(c["id"] for c in srv["channels"] if c["type"] == "text")
            voice = next(c["id"] for c in srv["channels"] if c["type"] == "voice")
            cid = int(voice)
            for u in ids[:2]:
                await hub.set_voice(u, cid, ON)

            async def ask(n=0):
                return await client.post("/voice/clipe", headers=h[n], json={"channel_id": voice})

            async def up(ticket="", n=0, clip=True):
                f = {"file": ("clipe.mp4", b"video de mentira", "video/mp4")}
                return await client.post("/files", params={"clip": 1, "ticket": ticket} if clip else {}, headers=h[n], files=f)

            async def say(fid, ch=text, n=0):
                return await client.post(f"/channels/{ch}/messages", headers=h[n], json={"content": "clipe", "attachment_ids": [fid]})

            def disk(fid):
                return any((core.settings.upload_dir / "attachment").glob(f"{fid}.*"))

            async def count():
                return await db.fetchval("SELECT count(*) FROM messages WHERE channel_id = $1 AND kind = 'default'", int(text))

            # ---- o caminho feliz, e quem não pode
            assert (await ask(2)).status_code == 403, "fora da call"
            p = (await ask()).json()
            assert p["key"] == ",".join(sorted(f"{u}:1" for u in ids[:2])) + "|", "igual ao clipConsentKey do app"
            assert (await up()).status_code == 409 and (await up(p["ticket"], n=1)).status_code == 409
            f = (await up(p["ticket"])).json()["id"]
            assert (await up(p["ticket"])).status_code == 409, "um passe, um arquivo"
            other = (await client.post("/servers", headers=h[0], json={"name": "Outra"})).json()
            assert (await say(f, next(c["id"] for c in other["channels"] if c["type"] == "text"))).status_code == 403
            assert (await say(f)).status_code == 200 and await db.fetchval("SELECT clip FROM files WHERE id = $1", int(f)) is False

            # ---- o acordo mudou entre subir e publicar: desligar, sair, entrar; e voltar atrás não conserta
            async def toggled():
                await hub.set_voice(ids[1], cid, OFF)
                await hub.set_voice(ids[1], cid, ON)

            async def left():
                await hub.set_voice(ids[1], None, {})

            async def came():
                await hub.set_voice(ids[1], cid, ON)

            async def third():
                await hub.set_voice(ids[2], cid, ON)
                await hub.set_voice(ids[2], None, {})

            for change in (toggled, left, came, third):
                before = await count()
                f = (await up((await ask()).json()["ticket"])).json()["id"]
                await change()
                r = await say(f)
                assert r.status_code == 409 and "descartado" in r.text, change.__name__
                assert await count() == before
                assert (await client.delete(f"/files/{f}", headers=h[0])).status_code == 200 and not disk(f)
            # mexer no microfone não cancela nada
            f = (await up((await ask()).json()["ticket"])).json()["id"]
            await hub.set_voice(ids[1], cid, {**ON, "mic": False})
            assert (await say(f)).status_code == 200

            # ---- a mudança chega com a gravação no meio: ela espera, e vale depois de o clipe já ter saído
            f = (await up((await ask()).json()["ticket"])).json()["id"]
            async with db.acquire() as con:
                tx = con.transaction()
                await tx.start()
                await con.execute("SELECT 1 FROM channels WHERE id = $1 FOR UPDATE", int(text))
                posting = asyncio.create_task(say(f))
                await asyncio.sleep(0.4)
                revoke = asyncio.create_task(hub.set_voice(ids[1], cid, OFF))
                await asyncio.sleep(0.2)
                assert not posting.done() and not revoke.done() and hub.voice[cid][ids[1]]["laugh"] is True
                await tx.rollback()
            assert (await posting).status_code == 200
            await revoke
            assert hub.voice[cid][ids[1]]["laugh"] is False

            # ---- clipe de risada: o passe vem do servidor e exige todo mundo de acordo
            await hub.set_voice(ids[1], cid, ON)
            sent = []
            real = hub.send

            async def spy(uids, kind, data):
                if kind == "risada_clip":
                    sent.append((list(uids), data))
                return await real(uids, kind, data)

            monkeypatch.setattr(hub, "send", spy)
            minigames._last_laugh_clip.clear()
            for n in (0, 1):
                await client.post("/voice/risada", headers=h[n], json={"channel_id": voice, "can_clip": n == 0})
            assert sent and sent[0][0] == [ids[0]] and sent[0][1]["ticket"]
            f = (await up(sent[0][1]["ticket"])).json()["id"]
            hub.voice[cid][ids[1]]["laugh"] = False
            assert (await say(f)).status_code == 409
            hub.voice[cid][ids[1]]["laugh"] = True
            assert (await say(f)).status_code == 200

            # ---- a ponte do Discord usa a mesma trava: quem entra por lá espera a gravação, na ordem em que chegou
            from app.routes import discord as dc

            ponte = dc._Ponte()
            monkeypatch.setattr(dc, "ponte", ponte)
            ponte.vput({"channel_id": cid, "discord_channel_id": "900", "discord_guild_id": "9", "discord_name": "x", "guild_name": "y"})

            def went(uid, ch):
                dc._dispatch("VOICE_STATE_UPDATE", {"guild_id": "9", "user_id": uid, "channel_id": ch, "member": {"user": {"id": uid, "username": uid}}})

            def there():
                return {p["id"] for p in dc.discord_voice_snapshot([cid])[voice]}

            ticket = clipes.issue(hub, ids[0], cid, int(srv["id"]), laugh=True)["ticket"]
            f = (await up(ticket)).json()["id"]
            async with db.acquire() as con:
                tx = con.transaction()
                await tx.start()
                await con.execute("SELECT 1 FROM channels WHERE id = $1 FOR UPDATE", int(text))
                posting = asyncio.create_task(say(f))
                await asyncio.sleep(0.4)
                went("77", "900")
                went("78", "900")
                went("77", None)
                await asyncio.sleep(0.2)
                assert not posting.done() and there() == set() and minigames.laugh_allowed(cid), "espera o clipe sair"
                await tx.rollback()
            assert (await posting).status_code == 200
            await ponte.mover
            assert there() == {"78"} and not ponte.moves and not minigames.laugh_allowed(cid)
            went("78", None)  # sem clipe no meio, vale na hora
            assert there() == set()

            # no COMMIT de verdade: a mudança chega com ele andando e só vale depois
            from asyncpg.transaction import Transaction

            f = (await up(clipes.issue(hub, ids[0], cid, int(srv["id"]), laugh=True)["ticket"])).json()["id"]
            commit, seen = Transaction._Transaction__commit, []

            async def slow_commit(self):
                if hub.clip_busy(cid) and not seen:
                    went("77", "900")
                    await asyncio.sleep(0.1)
                    seen.append(there())
                return await commit(self)

            monkeypatch.setattr(Transaction, "_Transaction__commit", slow_commit)
            assert (await say(f)).status_code == 200 and seen == [set()]
            monkeypatch.setattr(Transaction, "_Transaction__commit", commit)
            await ponte.mover
            assert there() == {"77"}
            went("77", None)
            # e o contrário: entrou e saiu de lá antes de publicar, o clipe não sai
            for laughing in (True, False):
                f = (await up(clipes.issue(hub, ids[0], cid, int(srv["id"]), laugh=laughing)["ticket"])).json()["id"]
                went("77", "900")
                went("77", None)
                assert (await say(f)).status_code == 409

            # reiniciou o servidor: o passe some e o clipe pendente não sai
            f = (await up((await ask()).json()["ticket"])).json()["id"]
            clipes._passes.clear()
            assert (await say(f)).status_code == 409
            # e o clipe esquecido sai sozinho depois de um tempo; o publicado e o recente ficam
            recente = (await up((await ask()).json()["ticket"])).json()["id"]
            await db.execute("UPDATE files SET created_at = now() - interval '2 hours' WHERE id <> $1", int(recente))
            kept = await db.fetchval("SELECT count(*) FROM files WHERE NOT clip")
            await descarte.clean()
            assert not disk(f) and disk(recente) and await db.fetchval("SELECT count(*) FROM files") == kept + 1

            # ---- publicar e apagar o mesmo anexo ao mesmo tempo: nunca os dois dão certo
            wins = set()
            for i in range(24):
                f = (await up(clip=False)).json()["id"]
                a, b = say(f), client.delete(f"/files/{f}", headers=h[0])
                x, y = await asyncio.gather(a, b) if i % 2 else reversed(await asyncio.gather(b, a))
                assert (x.status_code, y.status_code) in {(200, 404), (409, 200)}, (x.text, y.text)
                assert disk(f) is (x.status_code == 200)
                wins.add(x.status_code)
            # as duas ordens, forçadas: quem chega depois espera e vê o que o primeiro fez
            f = (await up(clip=False)).json()["id"]
            async with db.acquire() as con:
                tx = con.transaction()
                await tx.start()
                await con.execute("SELECT 1 FROM channels WHERE id = $1 FOR UPDATE", int(text))
                posting = asyncio.create_task(say(f))
                await asyncio.sleep(0.3)
                deleting = asyncio.create_task(client.delete(f"/files/{f}", headers=h[0]))
                await asyncio.sleep(0.3)
                assert not deleting.done()
                await tx.rollback()
            assert (await posting).status_code == 200 and (await deleting).status_code == 404 and disk(f)
            f = (await up(clip=False)).json()["id"]
            async with db.acquire() as con:
                tx = con.transaction()
                await tx.start()
                await descarte.retire(con, [int(f)])
                posting = asyncio.create_task(say(f))
                await asyncio.sleep(0.3)
                assert not posting.done()
                await tx.commit()
            assert (await posting).status_code == 409

            # ---- o disco não deixou apagar: some para as pessoas, mas continua na cota e a fila tenta de novo
            await descarte.sweep()

            async def quota():
                mine = await db.fetchval("SELECT COALESCE(SUM(stored_size), 0) FROM files WHERE owner_id = $1", ids[0])
                return int(mine) + int(await db.fetchval("SELECT COALESCE(SUM(stored_size), 0) FROM file_removals WHERE owner_id = $1", ids[0]))

            f = (await up(clip=False)).json()["id"]
            full = await quota()
            erase = descarte._erase

            def stuck(_rel):
                raise PermissionError("arquivo preso")

            monkeypatch.setattr(descarte, "_erase", stuck)
            assert (await client.delete(f"/files/{f}", headers=h[0])).status_code == 200
            assert (await client.get(f"/files/{f}", headers=h[0])).status_code == 404 and disk(f)
            assert await quota() == full
            monkeypatch.setattr(core.settings, "upload_user_quota_mb", full / files.MB)
            assert (await up(clip=False)).status_code == 413, "ainda ocupa espaço"
            row = await db.fetchrow("SELECT tries, retry_at > now() AS later FROM file_removals WHERE id = $1", int(f))
            assert row["tries"] == 1 and row["later"]
            monkeypatch.setattr(descarte, "_erase", erase)
            assert await descarte.sweep() == 0, "espera a hora"
            await db.execute("UPDATE file_removals SET retry_at = now()")
            assert await descarte.sweep() == 1 and not disk(f) and await quota() < full
            assert (await up(clip=False)).status_code == 200
            for u in ids:
                await hub.set_voice(u, None, {})
            assert cid not in hub.clip_turn
