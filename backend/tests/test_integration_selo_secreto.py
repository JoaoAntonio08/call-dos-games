"""Selo da secreta ao lado do nome (só a que a pessoa achou) e as secretas difíceis: Eclético e Notívago."""

from __future__ import annotations

import os
import time

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_secret_badge_and_hard_secrets(monkeypatch):
    from app import conquistas, core
    from app.main import app

    sent: list[tuple[list[int], str, dict]] = []

    async def fake_send(ids, kind, data):
        sent.append((list(ids), kind, data))

    monkeypatch.setattr(conquistas.hub, "send", fake_send)
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            r = await client.post("/auth/register", json={
                "email": f"selo-{tag}@example.invalid", "username": f"selo{tag % 10**8}",
                "display_name": "Pessoa", "password": "correct horse battery staple",
            })
            h = {"Authorization": f"Bearer {r.json()['token']}"}
            uid = int(r.json()["user"]["id"])

            # não dá para mostrar secreta que não achou (nem inventar uma)
            assert (await client.patch("/me", headers=h, json={"secret_badge": "coruja"})).status_code == 400
            assert (await client.patch("/me", headers=h, json={"secret_badge": "qualquer"})).status_code == 400

            # Eclético: vitória em 8 jogos diferentes (7 não bastam)
            for g in ("forca", "quina", "musica", "mundo", "stop", "truco", "poker"):
                await conquistas.record_win(None, uid, g)
            assert "ecletico" not in await conquistas.secrets_of(uid)
            await conquistas.record_win(None, uid, "rabisco")
            assert "ecletico" in await conquistas.secrets_of(uid)
            card = next(d for _, k, d in sent if k == "conquista" and d.get("code") == "ecletico")
            assert card["secret"] is True and card["name"] == "Eclético"

            # Notívago: 5 madrugadas em dias diferentes; a mesma noite repetida não conta
            day = 86400
            base = time.mktime((2026, 3, 1, 9, 0, 0, 0, 0, 0))
            for _ in range(3):
                await conquistas.count_night(uid, base)
            assert "notivago" not in await conquistas.secrets_of(uid)
            for i in range(1, 5):
                await conquistas.count_night(uid, base + i * day)
            assert "notivago" in await conquistas.secrets_of(uid)

            # agora o selo vai: nome e data aparecem para todo mundo, o "como" não
            me = (await client.patch("/me", headers=h, json={"secret_badge": "ecletico"})).json()
            badge = me["secret_badge"]
            assert badge["code"] == "ecletico" and badge["name"] == "Eclético" and badge["at"]
            assert "how" not in badge
            me = (await client.patch("/me", headers=h, json={"secret_badge": ""})).json()
            assert me["secret_badge"] is None
