"""Guia do servidor: modelo pronto, respostas que dão e tiram cargos, cargos com poder barrados e categorias escondidas."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_guide_flow():
    from app import core
    from app.main import app

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2):
                r = await client.post("/auth/register", json={
                    "email": f"guia-{tag}-{n}@example.invalid", "username": f"guia{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            ha, hb = ({"Authorization": f"Bearer {s['token']}"} for s in sessions)
            bid = sessions[1]["user"]["id"]
            s = (await client.post("/servers", headers=ha, json={"name": "Turma"})).json()["id"]
            code = (await client.post(f"/servers/{s}/invites", headers=ha, json={})).json()["code"]
            await client.post(f"/invites/{code}/join", headers=hb)

            # modelo pronto: só quem administra; cria os cargos e fica escondido para editar
            assert (await client.post(f"/servers/{s}/guia/modelo", headers=hb)).status_code == 403
            guide = (await client.post(f"/servers/{s}/guia/modelo", headers=ha)).json()
            assert guide["enabled"] is False and len(guide["questions"]) == 5
            again = (await client.post(f"/servers/{s}/guia/modelo", headers=ha)).json()  # reaproveita os cargos pelo nome
            roles = (await client.get(f"/servers/{s}", headers=ha)).json()["roles"]
            assert len(roles) == 20 and len({r["name"] for r in roles}) == 20
            assert again["questions"][0]["options"][0]["role_ids"] == guide["questions"][0]["options"][0]["role_ids"]

            # publica com a primeira pergunta obrigatória
            body = {**guide, "enabled": True}
            body["questions"][0]["required"] = True
            assert (await client.put(f"/servers/{s}/guia", headers=hb, json=body)).status_code == 403
            guide = (await client.put(f"/servers/{s}/guia", headers=ha, json=body)).json()
            full = (await client.get(f"/servers/{s}", headers=hb)).json()
            assert full["guide"]["enabled"] and full["guide"]["questions"][0]["required"]

            cor, avisos, _idade, _regiao, rotina = guide["questions"]
            red, blue = cor["options"][0], cor["options"][3]
            both = rotina["options"][2]

            def mine():
                return client.get(f"/servers/{s}", headers=ha)

            async def roles_of_b():
                members = (await mine()).json()["members"]
                return set(next(m for m in members if m["user"]["id"] == bid)["roles"])

            # obrigatória e uma resposta só
            assert (await client.post(f"/servers/{s}/guia/respostas", headers=hb, json={"picks": []})).status_code == 400
            assert (await client.post(f"/servers/{s}/guia/respostas", headers=hb, json={"picks": [red["id"], blue["id"]]})).status_code == 400

            picks = [red["id"], avisos["options"][0]["id"], avisos["options"][1]["id"], both["id"]]
            got = (await client.post(f"/servers/{s}/guia/respostas", headers=hb, json={"picks": picks})).json()
            assert got["done"] and set(got["picks"]) == set(picks)
            expected = set(red["role_ids"]) | set(avisos["options"][0]["role_ids"]) | set(avisos["options"][1]["role_ids"]) | set(both["role_ids"])
            assert await roles_of_b() == expected and len(both["role_ids"]) == 2

            # um cargo dado à mão (fora do guia) fica; trocar a resposta tira o cargo antigo
            extra = (await client.post(f"/servers/{s}/roles", headers=ha, json={"name": "Veterano"})).json()["id"]
            await client.put(f"/servers/{s}/members/{bid}/roles", headers=ha, json={"roles": [*expected, extra]})
            await client.post(f"/servers/{s}/guia/respostas", headers=hb, json={"picks": [blue["id"]]})
            assert await roles_of_b() == set(blue["role_ids"]) | {extra}

            # cargo com poder de moderação não pode ir para o guia
            mod = (await client.post(f"/servers/{s}/roles", headers=ha, json={"name": "Mod", "perms": ["moderar_voz"]})).json()["id"]
            body["questions"][0]["options"][0]["role_ids"] = [mod]
            assert (await client.put(f"/servers/{s}/guia", headers=ha, json=body)).status_code == 400

            # conferir canais: esconder só para si, e só categoria do próprio servidor
            cat = (await client.post(f"/servers/{s}/categories", headers=ha, json={"name": "Fantasy"})).json()["id"]
            assert (await client.put(f"/servers/{s}/guia/canais", headers=hb, json={"hidden_categories": ["123"]})).status_code == 400
            assert (await client.put(f"/servers/{s}/guia/canais", headers=hb, json={"hidden_categories": [cat]})).json()["hidden_categories"] == [cat]
            assert (await client.get(f"/servers/{s}/guia", headers=hb)).json()["mine"]["hidden_categories"] == [cat]
            assert (await client.get(f"/servers/{s}/guia", headers=ha)).json()["mine"]["hidden_categories"] == []

            # A edição administrativa não pode transformar um cargo vinculado em moderador.
            rid = red["role_ids"][0]
            change = {"name": "Nome não aplicado", "perms": ["moderar_voz"]}
            assert (await client.patch(f"/roles/{rid}", headers=ha, json=change)).status_code == 400
            roles = (await mine()).json()["roles"]
            assert next(r for r in roles if r["id"] == rid)["name"] == "Vermelho"

            # Um guia legado pode já conter um cargo cuja permissão mudou.
            picks_before = (await client.get(f"/servers/{s}/guia", headers=hb)).json()["mine"]
            roles_before = await roles_of_b()
            await core.pool().execute("UPDATE roles SET perms = $1 WHERE id = $2", ["moderar_voz"], int(rid))
            response = await client.post(f"/servers/{s}/guia/respostas", headers=hb, json={"picks": [red["id"]]})
            assert response.status_code == 400
            assert await roles_of_b() == roles_before
            assert (await client.get(f"/servers/{s}/guia", headers=hb)).json()["mine"] == picks_before

            assert (await client.patch(f"/roles/{rid}", headers=ha, json={"perms": ["musica"]})).status_code == 200
            response = await client.post(f"/servers/{s}/guia/respostas", headers=hb, json={"picks": [red["id"]]})
            assert response.status_code == 200
            assert await roles_of_b() == {rid, extra}
