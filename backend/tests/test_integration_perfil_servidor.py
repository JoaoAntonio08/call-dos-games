"""Perfil por servidor: bio/plaquinha só ali, só a própria pessoa troca, selos e linha do tempo da turma."""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_server_profile_badges_and_timeline():
    from app import core
    from app.main import app

    async with app.router.lifespan_context(app):
        db = core.pool()
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"perfil-{tag}-{n}@example.invalid", "username": f"perf{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                assert r.status_code == 200, r.text
                sessions.append(r.json())
            a, b, c = (int(s["user"]["id"]) for s in sessions)
            ha, hb, hc = ({"Authorization": f"Bearer {s['token']}"} for s in sessions)
            srv = core.new_id()
            old = datetime.now(timezone.utc) - timedelta(days=400)
            await db.execute("INSERT INTO servers (id, name, owner_id, created_at) VALUES ($1, 'Turma', $2, $3)", srv, a, old)
            await db.execute(
                "INSERT INTO members (server_id, user_id, role, joined_at) VALUES ($1, $2, 'owner', $4), ($1, $3, 'member', now())",
                srv, a, b, old,
            )

            # bio só neste servidor; ninguém mexe no perfil dos outros
            r = await client.patch(f"/servers/{srv}/members/{a}", headers=ha, json={"bio": "  Aqui eu sou o goleiro  "})
            assert r.status_code == 200, r.text
            assert (await client.patch(f"/servers/{srv}/members/{a}", headers=hb, json={"bio": "hackeado"})).status_code == 403
            assert (await client.patch(f"/servers/{srv}/members/{a}", headers=ha, json={"flair": {"nameplate": "brasa"}})).status_code == 400
            r = await client.get(f"/servers/{srv}", headers=hb)
            members = {m["user"]["id"]: m for m in r.json()["members"]}
            assert members[str(a)]["profile"]["bio"] == "Aqui eu sou o goleiro"
            assert members[str(b)]["profile"] is None, "quem não trocou nada usa o perfil de sempre"
            me = (await client.get("/me", headers=ha)).json()
            assert me["bio"] == "", "o perfil de fora não muda"

            # selos e linha do tempo: 60 h de call em meses passados, 30 vitórias, 3 no Hall, um título
            await db.execute(
                "INSERT INTO stats_monthly (server_id, user_id, month, call_seconds, games_won) VALUES ($1, $2, '2025-03', 216000, 30), ($1, $3, '2025-03', 3600, 0)",
                srv, a, b,
            )
            ch = core.new_id()
            await db.execute("INSERT INTO channels (id, server_id, type, name) VALUES ($1, $2, 'text', 'geral')", ch, srv)
            for _ in range(3):
                mid = core.new_id()
                await db.execute("INSERT INTO messages (id, channel_id, author_id, content) VALUES ($1, $2, $3, 'kkk')", mid, ch, a)
                await db.execute("INSERT INTO hall_entries (message_id, server_id) VALUES ($1, $2)", mid, srv)
            await db.execute("INSERT INTO fantasy_champions (server_id, comp, season, user_id, points) VALUES ($1, 'BSA', 2025, $2, 812)", srv, a)

            r = await client.get(f"/servers/{srv}/members/{a}/perfil", headers=hb)
            assert r.status_code == 200, r.text
            got = r.json()
            ids = [s["id"] for s in got["selos"]]
            assert ids == ["fundador", "veterano", "maratona", "presenca", "minijogos", "hall", "campeao"]
            textos = " | ".join(x["text"] for x in got["linha"])
            assert "Chegou no servidor" in textos and "Campeão do Fantasy 2025/26" in textos
            assert "Mais presente na call em março de 2025 (60 h)" in textos and "Passou de 50 horas" in textos
            assert got["linha"] == sorted(got["linha"], key=lambda x: x["at"], reverse=True)

            r = await client.get(f"/servers/{srv}/members/{b}/perfil", headers=ha)
            assert r.json()["selos"] == [], "acabou de chegar e passou pouco tempo em call"
            # quem não é do servidor não vê
            assert (await client.get(f"/servers/{srv}/members/{a}/perfil", headers=hc)).status_code in (403, 404)
