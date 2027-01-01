"""Achar o item: vale só na data, uma vez por ano, libera placa e selo, e conta nos servidores da pessoa."""

from __future__ import annotations

import asyncio
import os
from datetime import date

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_hunt(monkeypatch):
    from app import core
    from app.main import app
    from app.realtime import hub
    from app.routes import cacadas as rc, eventos_servidor as ev

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            h = []
            for n in (1, 2):
                r = await client.post("/auth/register", json={
                    "email": f"caca-{tag}-{n}@example.invalid", "username": f"caca{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                h.append({"Authorization": f"Bearer {r.json()['token']}"})
            servers = [int((await client.post("/servers", headers=h[0], json={"name": f"Turma {i}"})).json()["id"]) for i in (1, 2)]
            outro = int((await client.post("/servers", headers=h[1], json={"name": "Outra"})).json()["id"])
            # no segundo servidor não há canal aberto para todos: ninguém anuncia ali
            await core.pool().execute("UPDATE channels SET view_roles = ARRAY[1]::bigint[] WHERE server_id = $1", servers[1])

            async def jokes(s):
                rows = await core.pool().fetch(
                    "SELECT m.content FROM messages m JOIN channels c ON c.id = m.channel_id WHERE c.server_id = $1 AND m.webhook_id = $2 ORDER BY m.id", s, ev.SYSTEM_BOT_ID)
                return [r["content"] for r in rows]

            async def settle():
                await asyncio.gather(*list(rc._tasks))

            cards = []
            real = hub.send

            async def spy(uids, kind, data):
                if kind == "conquista" and data.get("caca"):
                    cards.append(data)
                return await real(uids, kind, data)

            monkeypatch.setattr(hub, "send", spy)
            monkeypatch.setattr(rc, "today_br", lambda: date(2027, 3, 28))
            monkeypatch.setattr(ev, "today_br", lambda now=None: date(2027, 3, 28))

            assert (await client.get("/me/caca", headers=h[0])).json() == {"hidden": ["pascoa"]}
            assert (await client.post("/me/caca", headers=h[0], json={"id": "natal"})).status_code == 400
            assert (await client.post("/me/caca", headers=h[0], json={"id": "x"})).status_code == 400
            before = (await client.get("/me/conquistas", headers=h[0])).json()
            egg = next(x for x in before["cacadas"] if x["id"] == "pascoa")
            assert len(before["cacadas"]) == 33 and egg == {"id": "pascoa", "date": "Páscoa", "live": True, "unlocked": False}
            assert (await client.patch("/me", headers=h[0], json={"secret_badge": "caca:pascoa"})).status_code == 400

            # dois cliques ao mesmo tempo valem um
            rs = await asyncio.gather(*(client.post("/me/caca", headers=h[0], json={"id": "pascoa"}) for _ in range(2)))
            assert sorted(r.json()["new"] for r in rs) == [False, True]
            await settle()
            assert len(cards) == 1 and cards[0]["code"] == "caca:pascoa" and cards[0]["reward"] == "plate:caca_pascoa"
            assert await jokes(servers[0]) == ["🥚 **Pessoa 1** caiu de boca no ovo.\n🥇 Primeiro lugar nesta caçada!"]
            assert await jokes(servers[1]) == [] and await jokes(outro) == []
            assert (await client.get("/me/caca", headers=h[0])).json() == {"hidden": []}
            assert (await client.get("/me/caca", headers=h[1])).json() == {"hidden": ["pascoa"]}

            # placa e selo passam a valer
            after = (await client.get("/me/conquistas", headers=h[0])).json()
            assert "plate:caca_pascoa" in after["unlocked"] and next(x for x in after["cacadas"] if x["id"] == "pascoa")["card"]["name"] == "Caçador de Ovos"
            me = (await client.patch("/me", headers=h[0], json={"flair": {"plate": "caca_pascoa"}, "secret_badge": "caca:pascoa"})).json()
            assert me["flair"]["plate"] == "caca_pascoa" and me["secret_badge"]["name"] == "Caçador de Ovos"
            assert (await client.patch("/me", headers=h[0], json={"secret_badge": "caca:%"})).status_code == 400

            # quem acha depois também ganha, mas o destaque é só do primeiro
            assert cards[0]["first"] is True
            assert (await client.post("/me/caca", headers=h[1], json={"id": "pascoa"})).json() == {"new": True}
            await settle()
            assert cards[1]["first"] is False and await jokes(outro) == ["🥚 **Pessoa 2** caiu de boca no ovo."]
            show = [{"plate": "caca_pascoa", "mode": "selo"}]
            um, dois = [(await client.patch("/me", headers=x, json={"showcase": show})).json()["showcase"] for x in h]
            assert um[0]["first"] is True and um[0]["at"] and "first" not in dois[0]
            cartas = [next(c for c in (await client.get("/me/conquistas", headers=x)).json()["cacadas"] if c["id"] == "pascoa")["card"]["first"] for x in h]
            assert cartas == [True, False]
            await core.pool().execute("DELETE FROM messages WHERE channel_id IN (SELECT id FROM channels WHERE server_id = $1)", outro)

            # no ano seguinte dá para achar de novo
            monkeypatch.setattr(rc, "today_br", lambda: date(2028, 4, 16))
            assert (await client.post("/me/caca", headers=h[0], json={"id": "pascoa"})).json() == {"new": True}
            await settle()
            assert len(await jokes(servers[0])) == 2

            # invisível acha em silêncio
            await client.patch("/me", headers=h[1], json={"status": "invisible"})
            assert (await client.post("/me/caca", headers=h[1], json={"id": "pascoa"})).json() == {"new": True}
            await settle()
            assert await jokes(outro) == []

            # Noite das Três Portas: a placa e a moldura só vêm com os três itens
            monkeypatch.setattr(rc, "today_br", lambda: date(2027, 12, 11))
            assert (await client.post("/me/caca", headers=h[0], json={"id": "anel"})).json() == {"new": True}
            monkeypatch.setattr(rc, "today_br", lambda: date(2027, 12, 17))
            monkeypatch.setattr(ev, "today_br", lambda now=None: date(2027, 12, 17))
            assert set((await client.get("/me/caca", headers=h[0])).json()["hidden"]) == {"sotao", "caco"}
            assert (await client.post("/me/caca", headers=h[0], json={"id": "portas"})).status_code == 400
            await client.post("/me/caca", headers=h[0], json={"id": "sotao"})
            assert "deco:portas" not in (await client.get("/me/conquistas", headers=h[0])).json()["unlocked"]
            cards.clear()
            await client.post("/me/caca", headers=h[0], json={"id": "caco"})
            assert [c["caca"] for c in cards] == ["caco", "portas"] and [r["reward"] for r in cards[1]["rewards"]] == ["plate:caca_portas", "deco:portas"]
            got = (await client.get("/me/conquistas", headers=h[0])).json()
            assert {"plate:caca_portas", "deco:portas"} <= set(got["unlocked"])
            # evento que acabou e a pessoa não ganhou nem aparece; o que ela ganhou fica
            ids = {c["id"] for c in got["cacadas"]}
            assert "colmeia" not in ids and {"anel", "portas", "natal"} <= ids
            assert (await client.patch("/me", headers=h[0], json={"flair": {"deco": "portas"}})).json()["flair"]["deco"] == "portas"
            assert (await client.patch("/me", headers=h[1], json={"flair": {"deco": "portas"}})).status_code == 400
            await settle()

            # falhou ao gravar o prêmio: o terceiro item também não fica, e clicar de novo entrega os dois
            db = core.pool()
            u2 = int((await client.get("/me", headers=h[1])).json()["id"])

            async def codes():
                return {r["code"].split(":")[1] for r in await db.fetch("SELECT code FROM user_secrets WHERE user_id = $1 AND code LIKE '%-2027'", u2)} & {
                    "anel-2027", "sotao-2027", "caco-2027", "portas-2027"}

            for x in ("anel", "sotao"):
                assert (await client.post("/me/caca", headers=h[1], json={"id": x})).json() == {"new": True}
            await db.execute("""CREATE FUNCTION quebra_portas() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
                IF NEW.code LIKE '%portas-2027' THEN RAISE EXCEPTION 'falha de teste'; END IF; RETURN NEW; END $$""")
            await db.execute("CREATE TRIGGER quebra_portas BEFORE INSERT ON user_secrets FOR EACH ROW EXECUTE FUNCTION quebra_portas()")
            try:
                assert (await client.post("/me/caca", headers=h[1], json={"id": "caco"})).status_code == 500
            finally:
                await db.execute("DROP FUNCTION quebra_portas CASCADE")
            assert await codes() == {"anel-2027", "sotao-2027"}
            assert (await client.get("/me/caca", headers=h[1])).json()["hidden"] == ["caco"]
            assert (await client.post("/me/caca", headers=h[1], json={"id": "caco"})).json() == {"new": True}
            assert "portas-2027" in await codes()

            # os dois últimos itens ao mesmo tempo
            await db.execute("DELETE FROM user_secrets WHERE user_id = $1 AND code <> ALL($2::text[])", u2, ["caca:anel-2027"])
            await asyncio.gather(*(client.post("/me/caca", headers=h[1], json={"id": x}) for x in ("sotao", "caco")))
            assert "portas-2027" in await codes()

            # já tinha os três antes da noite: abrir o app entrega, uma vez só
            await db.execute("DELETE FROM user_secrets WHERE user_id = $1 AND code LIKE '%portas-2027'", u2)
            cards.clear()
            for _ in range(2):
                assert (await client.get("/me/caca", headers=h[1])).json() == {"hidden": []}
            assert "portas-2027" in await codes() and [c["caca"] for c in cards] == ["portas"]
            await settle()
