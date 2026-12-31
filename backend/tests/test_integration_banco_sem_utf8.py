"""Banco criado sem UTF-8 (SQL_ASCII): tag, enquete e cargos com emoji e acento têm que gravar. E erro 500 sai com CORS."""

from __future__ import annotations

import os
from urllib.parse import urlsplit, urlunsplit

import asyncpg
import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_emoji_and_accents_on_sql_ascii(monkeypatch):
    from app import core
    from app.main import app
    from app.routes import vantagens

    base = core.settings.database_url
    name = f"cdg_ascii_{os.getpid()}"
    con = await asyncpg.connect(base)
    await con.execute(f"CREATE DATABASE {name} TEMPLATE template0 ENCODING 'SQL_ASCII' LC_COLLATE 'C' LC_CTYPE 'C'")
    monkeypatch.setattr(core.settings, "database_url", urlunsplit(urlsplit(base)._replace(path=f"/{name}")))
    try:
        async with app.router.lifespan_context(app):
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                r = await client.post("/auth/register", json={
                    "email": "ascii@example.invalid", "username": "ascii1", "display_name": "João", "password": "correct horse battery staple",
                })
                h = {"Authorization": f"Bearer {r.json()['token']}"}
                srv = (await client.post("/servers", headers=h, json={"name": "Turma"})).json()["id"]

                r = await client.put(f"/servers/{srv}/tag", headers=h, json={"text": "CDG", "icon": "🛡️", "color": "#e0457b"})
                assert r.status_code == 200 and r.json()["tag"]["icon"] == "🛡️"
                me = (await client.put("/users/me/tag", headers=h, json={"server_id": srv})).json()
                assert me["tag"]["icon"] == "🛡️"
                r = await client.patch(f"/servers/{srv}", headers=h, json={"traits": [{"emoji": "🍕", "label": "Não dorme"}]})
                assert r.status_code == 200 and r.json()["traits"] == [{"emoji": "🍕", "label": "Não dorme"}]

                # erro inesperado: 500 com mensagem e com o cabeçalho do CORS
                async def boom(*_a, **_k):
                    raise RuntimeError("quebrou")

                monkeypatch.setattr(vantagens, "require_admin", boom)
                origin = core.settings.cors_origins[0]
                r = await client.put(f"/servers/{srv}/tag", headers={**h, "Origin": origin}, json={"text": "CDG"})
                assert r.status_code == 500 and r.headers["access-control-allow-origin"] == origin
                assert r.json()["error"].startswith("Deu erro no servidor") and "quebrou" not in r.text
    finally:
        await con.execute(f"DROP DATABASE {name} WITH (FORCE)")
        await con.close()
