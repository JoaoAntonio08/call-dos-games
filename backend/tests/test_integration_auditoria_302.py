"""Achados da auditoria pré-release 3.0.2: gravações atômicas na personalização, na aprovação de entrada,
nos convites e nos contadores de vitória."""

from __future__ import annotations

import asyncio
import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


async def _people(client, n: int):
    from app import core

    tag = core.new_id()
    out = []
    for i in range(n):
        r = await client.post("/auth/register", json={
            "email": f"aud-{tag}-{i}@example.invalid", "username": f"aud{tag % 10**8}{i}",
            "display_name": f"Pessoa {i}", "password": "correct horse battery staple",
        })
        assert r.status_code == 200, r.text
        s = r.json()
        out.append((int(s["user"]["id"]), {"Authorization": f"Bearer {s['token']}"}))
    return out


@pytest.mark.asyncio
async def test_customization_is_all_or_nothing():
    from app.main import app

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            (_, ha), = await _people(client, 1)
            srv = (await client.post("/servers", headers=ha, json={"name": "Antes"})).json()["id"]
            # nome válido + cor inválida: nada é salvo
            r = await client.patch(f"/servers/{srv}", headers=ha, json={"name": "Depois", "banner_color": "rosa"})
            assert r.status_code == 400
            assert (await client.get(f"/servers/{srv}", headers=ha)).json()["name"] == "Antes"

            rid = (await client.post(f"/servers/{srv}/roles", headers=ha, json={"name": "Lenda"})).json()["id"]
            r = await client.patch(f"/roles/{rid}", headers=ha, json={"name": "Mito", "style": "gradient", "color2": "azul"})
            assert r.status_code == 400
            role = next(x for x in (await client.get(f"/servers/{srv}", headers=ha)).json()["roles"] if x["id"] == rid)
            assert (role["name"], role["style"]) == ("Lenda", "solid")
            # criar cargo com estilo inválido não deixa um cargo pela metade
            before = len((await client.get(f"/servers/{srv}", headers=ha)).json()["roles"])
            assert (await client.post(f"/servers/{srv}/roles", headers=ha, json={"name": "Meio", "color2": "x"})).status_code == 400
            assert len((await client.get(f"/servers/{srv}", headers=ha)).json()["roles"]) == before


@pytest.mark.asyncio
async def test_join_request_approval_is_atomic_and_rechecks_the_invite():
    from app.core import pool
    from app.main import app

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            (a, ha), (b, hb), (c, hc) = await _people(client, 3)
            srv = (await client.post("/servers", headers=ha, json={"name": "Fila"})).json()["id"]
            rid = (await client.post(f"/servers/{srv}/roles", headers=ha, json={"name": "Novato"})).json()["id"]
            code = (await client.post(f"/servers/{srv}/invites", headers=ha, json={"roles": [rid], "max_uses": 1})).json()["code"]
            await client.patch(f"/servers/{srv}/acesso", headers=ha, json={"join_mode": "pedido"})
            assert (await client.post(f"/invites/{code}/join", headers=hb, json={})).json()["pending"]
            assert (await client.post(f"/invites/{code}/join", headers=hc, json={})).json()["pending"]

            # banida: a aprovação falha e o pedido continua na fila (não some antes da entrada)
            await client.post(f"/servers/{srv}/bans/{c}", headers=ha, json={})
            assert (await client.post(f"/servers/{srv}/pedidos/{c}?approve=true", headers=ha)).status_code == 403
            assert any(r["user_id"] == str(c) for r in (await client.get(f"/servers/{srv}/acesso", headers=ha)).json()["requests"])

            # o convite lotou enquanto o pedido esperava: entra, mas sem o cargo do convite
            await pool().execute("UPDATE invites SET uses = max_uses WHERE code = $1", code)
            r = await client.post(f"/servers/{srv}/pedidos/{b}?approve=true", headers=ha)
            assert r.status_code == 200 and not any(x["user_id"] == str(b) for x in r.json()["requests"])
            me = next(m for m in (await client.get(f"/servers/{srv}", headers=ha)).json()["members"] if m["user"]["id"] == str(b))
            assert rid not in me["roles"]
            assert await pool().fetchval("SELECT uses FROM invites WHERE code = $1", code) == 1, "convite lotado não conta mais uso"


@pytest.mark.asyncio
async def test_last_invite_use_goes_to_one_person_only():
    from app.main import app

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            (_, ha), (b, hb), (c, hc) = await _people(client, 3)
            srv = (await client.post("/servers", headers=ha, json={"name": "Vaga"})).json()["id"]
            code = (await client.post(f"/servers/{srv}/invites", headers=ha, json={"max_uses": 1})).json()["code"]
            rb, rc = await asyncio.gather(client.post(f"/invites/{code}/join", headers=hb), client.post(f"/invites/{code}/join", headers=hc))
            assert sorted([rb.status_code, rc.status_code]) == [200, 404]
            members = (await client.get(f"/servers/{srv}", headers=ha)).json()["members"]
            assert len(members) == 2


@pytest.mark.asyncio
async def test_one_join_spends_one_invite_use():
    from app.core import pool
    from app.main import app

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            (_, ha), (_, hb) = await _people(client, 2)
            srv = (await client.post("/servers", headers=ha, json={"name": "Uso"})).json()["id"]
            code = (await client.post(f"/servers/{srv}/invites", headers=ha, json={"max_uses": 5})).json()["code"]
            # a mesma pessoa clicando duas vezes ao mesmo tempo: entra uma vez e gasta um uso só
            r1, r2 = await asyncio.gather(client.post(f"/invites/{code}/join", headers=hb), client.post(f"/invites/{code}/join", headers=hb))
            assert r1.status_code == 200 and r2.status_code == 200
            assert await pool().fetchval("SELECT uses FROM invites WHERE code = $1", code) == 1


@pytest.mark.asyncio
async def test_invite_and_vanity_never_share_a_code(monkeypatch):
    from app.core import new_id
    from app.main import app
    from app.routes import servers as srv_mod

    n = new_id() % 10**6  # códigos únicos por rodada (o banco de teste guarda as anteriores)
    taken, fresh, same = f"van{n}", f"inv{n}", f"mesmo-{n}"

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            (_, ha), (_, hc) = await _people(client, 2)
            s1 = (await client.post("/servers", headers=ha, json={"name": "Um"})).json()["id"]
            s2 = (await client.post("/servers", headers=hc, json={"name": "Dois"})).json()["id"]
            # o sorteio cai num código que já é link personalizado: o convite pega outro
            assert (await client.put(f"/servers/{s1}/vanity", headers=ha, json={"code": taken})).status_code == 200
            picks = iter([taken, fresh])
            monkeypatch.setattr(srv_mod, "new_code", lambda: next(picks))
            assert (await client.post(f"/servers/{s2}/invites", headers=hc, json={})).json()["code"] == fresh
            # dois servidores pedindo o mesmo link ao mesmo tempo: só um leva
            r1, r2 = await asyncio.gather(
                client.put(f"/servers/{s1}/vanity", headers=ha, json={"code": same}),
                client.put(f"/servers/{s2}/vanity", headers=hc, json={"code": same}),
            )
            assert sorted([r1.status_code, r2.status_code]) == [200, 409]


@pytest.mark.asyncio
async def test_a_win_updates_every_counter_together():
    from app import conquistas
    from app.core import pool
    from app.main import app

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            (a, ha), = await _people(client, 1)
            srv = int((await client.post("/servers", headers=ha, json={"name": "Arena"})).json()["id"])
            await asyncio.gather(*(conquistas.record_win(srv, a, "truco") for _ in range(5)))
            got = {r["key"]: r["n"] for r in await pool().fetch("SELECT key, n FROM user_counters WHERE user_id = $1", a)}
            assert got == {"wins": 5, "win:truco": 5}
            assert await pool().fetchval("SELECT games_won FROM stats_monthly WHERE server_id = $1 AND user_id = $2", srv, a) == 5
