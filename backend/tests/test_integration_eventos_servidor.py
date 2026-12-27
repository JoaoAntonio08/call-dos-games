"""Eventos do servidor (só admin, valores conferidos), aniversário com consentimento por servidor e o parabéns do sistema."""

from __future__ import annotations

import os
from datetime import datetime, timezone

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_server_events_and_birthdays():
    from app import core
    from app.main import app
    from app.routes import eventos_servidor as ev

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sess = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"niver-{tag}-{n}@example.invalid", "username": f"niver{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sess.append(r.json())
            ha, hb, hc = ({"Authorization": f"Bearer {s['token']}"} for s in sess)
            s = (await client.post("/servers", headers=ha, json={"name": "Turma"})).json()["id"]
            code = (await client.post(f"/servers/{s}/invites", headers=ha, json={})).json()["code"]
            await client.post(f"/invites/{code}/join", headers=hb)
            await client.post(f"/invites/{code}/join", headers=hc)

            # eventos: só admin; datas, cores e efeitos conferidos
            good = {"name": "Noite do terror", "tagline": "luz apagada", "start": "2027-10-30", "end": "2027-10-31",
                    "accent": "#F97316", "tint": "#7c3aed", "effects": ["cores", "nevoa", "faixa"]}
            body = {"events": [good], "birthdays_on": True, "anniversary_on": True}
            assert (await client.put(f"/servers/{s}/eventos", headers=hb, json=body)).status_code == 403
            for bad in ({"end": "2027-10-01"}, {"end": "2027-12-31"}, {"accent": "laranja"}, {"effects": ["explosao"]}, {"name": "x"}):
                r = await client.put(f"/servers/{s}/eventos", headers=ha, json={**body, "events": [{**good, **bad}]})
                assert r.status_code == 400, bad
            assert (await client.put(f"/servers/{s}/eventos", headers=ha, json={**body, "events": [good] * 7})).status_code == 400
            saved = (await client.put(f"/servers/{s}/eventos", headers=ha, json=body)).json()["events"]
            assert saved[0]["accent"] == "#f97316" and saved[0]["id"]
            full = (await client.get(f"/servers/{s}", headers=hb)).json()
            assert full["theme_events"][0]["name"] == "Noite do terror" and full["birthdays_on"] is True

            # aniversário: data inválida recusa; sem consentimento o servidor não sabe
            assert (await client.put(f"/servers/{s}/aniversario", headers=hb, json={"day": 31, "month": 2, "share": True})).status_code == 400
            today = ev.today_br()
            mine = {"day": today.day, "month": today.month}
            await client.put(f"/servers/{s}/aniversario", headers=hb, json={**mine, "share": True})
            await client.put(f"/servers/{s}/aniversario", headers=hc, json={**mine, "share": False})
            assert (await client.get(f"/servers/{s}/aniversario", headers=hc)).json() == {"birthday": today.strftime("%m-%d"), "share": False}
            names = [p["display_name"] for p in (await client.get(f"/servers/{s}", headers=ha)).json()["birthdays_today"]]
            assert names == ["Pessoa 2"]

            # parabéns do sistema: nada antes das 9h; depois, uma vez só (rodar de novo não repete)
            early = datetime(today.year, today.month, today.day, 9, 0, tzinfo=timezone.utc)  # 6h em Brasília
            assert await ev.post_birthdays(early) == 0
            late = datetime(today.year, today.month, today.day, 15, 0, tzinfo=timezone.utc)
            assert await ev.post_birthdays(late) >= 1
            assert await ev.post_birthdays(late) == 0
            cid = await ev._open_text_channel(int(s))
            msgs = (await client.get(f"/channels/{cid}/messages", headers=hb)).json()
            texts = [m["content"] for m in (msgs if isinstance(msgs, list) else msgs.get("messages", []))]
            assert sum("aniversário de **Pessoa 2**" in t for t in texts) == 1
            assert not any("Pessoa 3" in t for t in texts)

            # com o aniversário desligado no servidor, some da tela
            await client.put(f"/servers/{s}/eventos", headers=ha, json={**body, "birthdays_on": False})
            assert (await client.get(f"/servers/{s}", headers=ha)).json()["birthdays_today"] == []


@pytest.mark.asyncio
async def test_birthday_retry_after_missing_channel_and_failed_commit(monkeypatch):
    import asyncio

    from app import core
    from app.main import app
    from app.routes import eventos_servidor as ev, messages

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            tag = core.new_id()
            session = (await client.post("/auth/register", json={
                "email": f"retry-{tag}@example.invalid", "username": f"bday{tag % 10**8}",
                "display_name": "Pessoa do retry", "password": "correct horse battery staple",
            })).json()
            headers = {"Authorization": f"Bearer {session['token']}"}
            sid = (await client.post("/servers", headers=headers, json={"name": "Turma retry"})).json()["id"]
            s = int(sid)
            when = datetime(2032, 2, 29, 15, tzinfo=timezone.utc)
            await client.put(f"/servers/{sid}/aniversario", headers=headers, json={"day": 29, "month": 2, "share": True})

            db = core.pool()
            cid = await ev._open_text_channel(s)
            assert cid is not None
            await db.execute("UPDATE channels SET view_roles = ARRAY[1]::bigint[] WHERE server_id = $1", s)
            assert await ev.post_birthdays(when) == 0
            assert await db.fetchval("SELECT count(*) FROM birthday_posts WHERE server_id = $1", s) == 0
            await db.execute("UPDATE channels SET view_roles = '{}' WHERE id = $1", cid)

            persist = messages.persist_webhook_message

            async def fail_after_insert(*args, **kwargs):
                await persist(*args, **kwargs)
                raise RuntimeError("falha transitória antes do commit")

            async def publication_count():
                return await db.fetchval(
                    "SELECT count(*) FROM messages WHERE channel_id = $1 AND content LIKE '%Pessoa do retry%'", cid
                )

            with monkeypatch.context() as patch:
                patch.setattr(messages, "persist_webhook_message", fail_after_insert)
                assert await ev.post_birthdays(when) == 0
            assert await publication_count() == 0
            assert await db.fetchval("SELECT count(*) FROM birthday_posts WHERE server_id = $1", s) == 0

            results = await asyncio.gather(ev.post_birthdays(when), ev.post_birthdays(when))
            assert sorted(results) == [0, 1]
            assert await ev.post_birthdays(when) == 0
            assert await publication_count() == 1
            assert await db.fetchval("SELECT count(*) FROM birthday_posts WHERE server_id = $1", s) == 1


async def wait_for_birthday_lock(db, query: str) -> None:
    import asyncio

    async with asyncio.timeout(5):
        while not await db.fetchval(
            """SELECT EXISTS (
                   SELECT 1 FROM pg_stat_activity
                   WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE $1
               )""",
            query,
        ):
            await asyncio.sleep(0.01)


@pytest.mark.asyncio
@pytest.mark.parametrize("revoke_first", [True, False], ids=["revocation-first", "publication-first"])
async def test_birthday_publication_and_revocation_serialize(revoke_first, monkeypatch, caplog):
    import asyncio

    from app import core
    from app.routes import eventos_servidor as ev, messages

    await core.connect_db()
    tasks = []
    try:
        db = core.pool()
        uid, sid, cid = [core.new_id() for _ in range(3)]
        # Datas distintas mantêm cada rodada isolada dos dados deixados pelos outros testes.
        day = 25 if revoke_first else 26
        when = datetime(2050, 6, day, 16, tzinfo=timezone.utc)
        await db.execute(
            "INSERT INTO users(id,username,display_name,birthday) VALUES($1,$2,'Pessoa sintética',$3)",
            uid, f"consent{uid}", f"06-{day}",
        )
        await db.execute("INSERT INTO servers(id,name,owner_id) VALUES($1,'Turma',$2)", sid, uid)
        await db.execute("INSERT INTO members(server_id,user_id,role) VALUES($1,$2,'owner')", sid, uid)
        await db.execute("INSERT INTO birthday_share(server_id,user_id) VALUES($1,$2)", sid, uid)
        await db.execute("INSERT INTO channels(id,server_id,type,name) VALUES($1,$2,'text','geral')", cid, sid)

        def revoke():
            task = asyncio.create_task(ev.set_birthday(
                str(sid), ev.BirthdayIn(day=day, month=6, share=False), core.Auth(uid, 1)
            ))
            tasks.append(task)
            return task

        def publish():
            task = asyncio.create_task(ev.post_birthdays(when))
            tasks.append(task)
            return task

        if revoke_first:
            # Segura o compartilhamento até a edição travar a conta e chegar ao DELETE real.
            async with db.acquire() as gate, gate.transaction():
                await gate.fetchval("SELECT user_id FROM birthday_share WHERE server_id=$1 AND user_id=$2 FOR UPDATE", sid, uid)
                editing = revoke()
                await wait_for_birthday_lock(db, "DELETE FROM birthday_share%")
                publishing = publish()
                await wait_for_birthday_lock(db, "SELECT id FROM users%FOR SHARE")
        else:
            committing, release = asyncio.Event(), asyncio.Event()
            persist = messages.persist_webhook_message

            async def pause_before_commit(*args, **kwargs):
                created = await persist(*args, **kwargs)
                committing.set()
                await release.wait()
                return created

            monkeypatch.setattr(messages, "persist_webhook_message", pause_before_commit)
            publishing = publish()
            await asyncio.wait_for(committing.wait(), 5)
            editing = revoke()
            await wait_for_birthday_lock(db, "SELECT birthday FROM users%FOR UPDATE")
            assert not editing.done()
            release.set()

        result, sent = await asyncio.wait_for(asyncio.gather(editing, publishing), 5)
        expected = 0 if revoke_first else 1
        assert result["share"] is False and sent == expected
        assert await ev.post_birthdays(when) == 0
        assert "DeadlockDetectedError" not in caplog.text
        assert await db.fetchval("SELECT count(*) FROM birthday_share WHERE server_id=$1", sid) == 0
        assert await db.fetchval("SELECT count(*) FROM birthday_posts WHERE server_id=$1", sid) == expected
        assert await db.fetchval("SELECT count(*) FROM messages WHERE channel_id=$1", cid) == expected
    finally:
        for task in tasks:
            if not task.done():
                task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        await core.close_db()
