"""Palpitão: fichas, fechamento, resultado, segredo do voto e a ajuda da casa."""

from __future__ import annotations

import asyncio
import os
from datetime import datetime, timedelta, timezone

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_palpitao():
    from app import core
    from app.main import app

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3, 4):
                r = await client.post("/auth/register", json={
                    "email": f"pp-{tag}-{n}@example.invalid", "username": f"pp{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            client.cookies.clear()
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            ids = [int(s["user"]["id"]) for s in sessions]
            db = core.pool()
            srv = (await client.post("/servers", headers=h[0], json={"name": "Casa"})).json()["id"]
            for u in ids[1:3]:
                await db.execute("INSERT INTO members (server_id, user_id) VALUES ($1, $2)", int(srv), u)
            soon = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()

            async def new(n, q="Quem ganha?", options=("Azul", "Verde", "azul "), **extra):
                return await client.post(f"/servers/{srv}/palpitao", headers=h[n], json={"items": [{"question": q, "options": list(options)}], "closes_at": soon, **extra})

            async def see(n):
                return (await client.get(f"/servers/{srv}/palpitao", headers=h[n])).json()

            async def bet(n, pid, option, fichas):
                return await client.put(f"/palpites/{pid}/aposta", headers=h[n], json={"option": option, "fichas": fichas})

            async def close(pid):
                await db.execute("UPDATE palpites SET closes_at = now() - interval '1 minute' WHERE id = $1", int(pid))

            async def result(n, pid, winner):
                return await client.post(f"/palpites/{pid}/resultado", headers=h[n], json={"winner": winner})

            # quem é de fora não vê nem palpita; pergunta torta não entra
            assert (await client.get(f"/servers/{srv}/palpitao", headers=h[3])).status_code in (403, 404)
            assert (await new(1, options=("só uma",))).status_code == 400
            assert (await new(1, pack="dinheiro")).status_code == 400
            assert (await new(1)).status_code == 200
            p = (await see(1))["items"][0]
            assert [o["text"] for o in p["options"]] == ["Azul", "Verde"] and p["status"] == "open"
            pid = p["id"]
            assert (await bet(3, pid, 0, 10)).status_code in (403, 404)

            # palpitar, trocar de ideia e não gastar o que não tem
            assert (await bet(1, pid, 0, 400)).json()["fichas"] == 600
            assert (await bet(1, pid, 1, 100)).json()["fichas"] == 900
            assert (await bet(1, pid, 0, 1001)).status_code == 400
            assert (await bet(1, pid, 0, -5)).status_code == 400 and (await bet(1, pid, 7, 50)).status_code == 400
            assert (await bet(2, pid, 0, 300)).status_code == 200
            # várias ao mesmo tempo: as fichas nunca ficam negativas nem se multiplicam
            await asyncio.gather(*(bet(0, pid, 0, n) for n in (900, 800, 700)))
            mine = next(i for i in (await see(0))["items"])["me"]["fichas"]
            assert (await see(0))["fichas"] + mine == 1000
            assert (await bet(0, pid, 1, 100)).status_code == 200

            # aberto: dá para ver quanto tem em cada resposta, não quem foi em quê
            p = (await see(2))["items"][0]
            assert [o["fichas"] for o in p["options"]] == [300, 200] and p["options"][0]["people"] == []
            assert (await result(1, pid, 1)).status_code == 400  # ainda aberto
            await close(pid)
            assert (await bet(2, pid, 1, 10)).status_code == 409
            assert (await see(2))["items"][0]["options"][0]["people"] == [str(ids[2])]
            assert (await result(2, pid, 0)).status_code == 403  # nem criou, nem administra
            got = await asyncio.gather(result(1, pid, 1), result(0, pid, 1))  # o resultado vale uma vez só
            assert sorted(r.status_code for r in got) == [200, 409]
            # bolo de 500 para dois que puseram 100 cada
            assert [(await see(n))["fichas"] for n in range(3)] == [1150, 1150, 700]
            rank = (await see(0))["ranking"]
            assert [(r["hits"], r["total"]) for r in rank] == [(1, 1), (1, 1), (0, 1)]

            # cancelar devolve; esquecido por um mês também
            await new(0, "Chove?", ("Sim", "Não"))
            pid = next(i["id"] for i in (await see(0))["items"] if i["status"] == "open")
            await bet(2, pid, 0, 700)
            assert (await see(2))["fichas"] == 0 and (await see(2))["help"] is True
            helped = await client.post(f"/servers/{srv}/palpitao/ajuda", headers=h[2])
            assert helped.json()["fichas"] == 200
            assert (await client.post(f"/servers/{srv}/palpitao/ajuda", headers=h[2])).status_code == 400
            await db.execute("UPDATE palpites SET closes_at = now() - interval '31 days' WHERE id = $1", int(pid))
            assert (await see(2))["fichas"] == 900
            assert next(i for i in (await see(2))["items"] if i["id"] == pid)["status"] == "void"

            # pacote da premiação: várias perguntas e placar próprio
            pack = {"items": [{"question": f"Categoria {n}", "options": ["A", "B"]} for n in range(3)], "closes_at": soon, "pack": "premiacao:2027"}
            assert (await client.post(f"/servers/{srv}/palpitao", headers=h[1], json={**pack, "pack": ""})).status_code == 400
            assert (await client.post(f"/servers/{srv}/palpitao", headers=h[1], json=pack)).status_code == 200
            for i in [i for i in (await see(1))["items"] if i["pack"]]:
                await bet(1, i["id"], 0, 10)
                await close(i["id"])
                await result(1, i["id"], 0)
            assert (await see(0))["packs"] == [{"pack": "premiacao:2027", "user_id": str(ids[1]), "hits": 3, "total": 3}]
            got = (await client.get("/me/export", headers=h[1])).json()
            assert got["seus_palpites"][0]["palpite"] == "Verde" and got["fichas_de_brincadeira"][0]["servidor"] == "Casa"
