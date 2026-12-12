"""Chat: votação ao vivo, mural de fixadas (só quem pode), busca com filtros e mensagem agendada."""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_polls_pins_search_and_scheduled():
    from app import core
    from app.main import app
    from app.routes import chat_extra

    async with app.router.lifespan_context(app):
        db = core.pool()
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"chat-{tag}-{n}@example.invalid", "username": f"chat{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                assert r.status_code == 200, r.text
                sessions.append(r.json())
            a, b, c = (int(s["user"]["id"]) for s in sessions)
            ha, hb, hc = ({"Authorization": f"Bearer {s['token']}"} for s in sessions)
            srv, ch = core.new_id(), core.new_id()
            await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Turma', $2)", srv, a)
            await db.execute("INSERT INTO members (server_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'member')", srv, a, b)
            await db.execute("INSERT INTO channels (id, server_id, type, name) VALUES ($1, $2, 'text', 'geral')", ch, srv)

            # /votar vira votação de verdade; voto único troca, votação encerrada não aceita voto
            r = await client.post(f"/channels/{ch}/messages", headers=hb, json={"content": "/votar Pizza ou hambúrguer? | Pizza | Hambúrguer | pizza"})
            assert r.status_code == 200, r.text
            poll = r.json()
            assert poll["kind"] == "poll" and [o["text"] for o in poll["poll"]["options"]] == ["Pizza", "Hambúrguer"]
            pid = poll["id"]
            assert (await client.put(f"/messages/{pid}/vote", headers=ha, json={"options": [0, 1]})).status_code == 400
            r = await client.put(f"/messages/{pid}/vote", headers=ha, json={"options": [1]})
            assert r.json()["poll"]["options"][1]["voters"] == [str(a)]
            r = await client.put(f"/messages/{pid}/vote", headers=ha, json={"options": [0]})
            assert r.json()["poll"]["options"][0]["voters"] == [str(a)] and r.json()["poll"]["options"][1]["voters"] == []
            assert (await client.put(f"/messages/{pid}/vote", headers=hc, json={"options": [0]})).status_code in (403, 404), "quem não é do servidor não vota"
            assert (await client.post(f"/messages/{pid}/poll/close", headers=hb)).status_code == 200
            assert (await client.put(f"/messages/{pid}/vote", headers=ha, json={"options": [1]})).status_code == 400
            r = await client.post(f"/channels/{ch}/polls", headers=ha, json={"question": "Dia?", "options": ["Sáb", "Dom", "Seg"], "multi": True, "minutes": 60})
            assert r.status_code == 200 and r.json()["poll"]["multi"] and r.json()["poll"]["closes_at"]

            # fixar: membro comum não fixa; dono fixa; o mural lista
            r = await client.post(f"/channels/{ch}/messages", headers=hb, json={"content": "o link do jogo: https://example.com/jogo"})
            link_id = r.json()["id"]
            assert (await client.put(f"/messages/{link_id}/pin", headers=hb)).status_code == 403
            r = await client.put(f"/messages/{link_id}/pin", headers=ha)
            assert r.status_code == 200 and r.json()["pinned"] is True
            pins = (await client.get(f"/channels/{ch}/pins", headers=hb)).json()
            assert [m["id"] for m in pins] == [link_id]
            assert (await client.get(f"/channels/{ch}/pins", headers=hc)).status_code in (403, 404)
            await client.delete(f"/messages/{link_id}/pin", headers=ha)
            assert (await client.get(f"/channels/{ch}/pins", headers=ha)).json() == []

            # busca: texto, pessoa, link e data
            await client.post(f"/channels/{ch}/messages", headers=ha, json={"content": "bora jogar hoje à noite"})
            found = (await client.get(f"/channels/{ch}/search", headers=hb, params={"q": "JOGAR noite"})).json()
            assert [m["content"] for m in found] == ["bora jogar hoje à noite"]
            assert [m["id"] for m in (await client.get(f"/channels/{ch}/search", headers=hb, params={"has": "link"})).json()] == [link_id]
            by_b = (await client.get(f"/channels/{ch}/search", headers=ha, params={"author": str(b)})).json()
            assert {m["id"] for m in by_b} >= {link_id, pid}
            future = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%d")
            assert (await client.get(f"/channels/{ch}/search", headers=ha, params={"q": "bora", "after": future})).json() == []
            assert (await client.get(f"/channels/{ch}/search", headers=ha, params={"q": "100%"})).json() == []
            assert (await client.get(f"/channels/{ch}/search", headers=ha)).json() == []

            # agendada: precisa ser no futuro, sai na hora e só aparece para quem agendou até lá
            soon = datetime.now(timezone.utc) + timedelta(minutes=5)
            assert (await client.post(f"/channels/{ch}/scheduled", headers=hb, json={"content": "cedo", "send_at": datetime.now(timezone.utc).isoformat()})).status_code == 400
            assert (await client.post(f"/channels/{ch}/scheduled", headers=hb, json={"content": "/dado", "send_at": soon.isoformat()})).status_code == 400
            r = await client.post(f"/channels/{ch}/scheduled", headers=hb, json={"content": "lembra do jogo!", "send_at": soon.isoformat()})
            assert r.status_code == 200, r.text
            sched = r.json()["id"]
            assert [s["id"] for s in (await client.get(f"/channels/{ch}/scheduled", headers=hb)).json()] == [sched]
            assert (await client.get(f"/channels/{ch}/scheduled", headers=ha)).json() == []
            assert (await client.delete(f"/scheduled/{sched}", headers=ha)).status_code == 404, "só quem agendou cancela"
            await db.execute("UPDATE scheduled_messages SET send_at = now() - interval '1 second' WHERE id = $1", int(sched))
            assert await chat_extra.send_due() == 1
            last = (await client.get(f"/channels/{ch}/messages", headers=ha, params={"limit": 1})).json()[0]
            assert last["content"] == "lembra do jogo!" and last["author"]["id"] == str(b)
            assert (await client.get(f"/channels/{ch}/scheduled", headers=hb)).json() == []
