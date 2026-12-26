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
