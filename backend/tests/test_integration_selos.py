"""Selo de participação: 10 minutos acompanhado, só na data, um por ano."""

from __future__ import annotations

import os
import re
from datetime import date
from pathlib import Path

import httpx
import pytest

from app import cacadas, selos

integration = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")
NATAL = date(2026, 12, 24)


def test_dates_and_company():
    assert selos.dates_on(date(2027, 1, 1)) == {"virada": 2026}
    assert selos.dates_on(date(2027, 3, 8)) == {"mulher": 2027}
    assert selos.dates_on(date(2027, 11, 20)) == {"consciencia-negra": 2027}
    assert selos.dates_on(date(2027, 1, 2)) == {}
    assert selos.dates_on(date(2027, 12, 17)) == {"portas": 2027}
    assert selos.together({1: {5: {}}, 2: {7: {}, 6: {}}, 3: {}}) == [6, 7]
    # toda data do calendário do site tem selo
    cal = (Path(__file__).resolve().parents[2] / "lib" / "eventos-app.ts").read_text(encoding="utf-8")
    assert set(re.findall(r'\{ id: "([a-z-]+)", art:', cal)) == set(cacadas.HUNTS) | set(selos._PLAIN)


@integration
@pytest.mark.asyncio
async def test_badge(monkeypatch):
    from app import core
    from app.main import app
    from app.realtime import hub

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"selo-{tag}-{n}@example.invalid", "username": f"selo{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            a, b, c = (int(s["user"]["id"]) for s in sessions)
            sent: list = []

            async def fake_send(uids, kind, data):
                sent.append((list(uids), kind, data))

            monkeypatch.setattr(hub, "send", fake_send)
            # c está sozinho; 999 não existe mais no banco e não pode derrubar a conta dos outros
            monkeypatch.setattr(hub, "voice", {1: {a: {}, b: {}, 999: {}}, 2: {c: {}}})

            async def badges(uid):
                return (await client.get(f"/users/{uid}", headers=h[0])).json()["event_badges"]

            # quem ficou pouco num evento que acabou não deixa nada no banco; o selo ganho fica
            for _ in range(10):
                await selos.tick(60, date(2027, 1, 15))
            monkeypatch.setattr(hub, "voice", {1: {a: {}, c: {}}})
            await selos.tick(60, date(2027, 2, 6))
            assert await core.pool().fetchval("SELECT count(*) FROM event_badges") == 6  # dia do eclipse também é Carnaval
            await selos.tick(60, date(2027, 3, 15))
            assert [tuple(r) for r in await core.pool().fetch("SELECT event, user_id FROM event_badges ORDER BY user_id")] == [("colmeia", a), ("colmeia", b)]
            await core.pool().execute("DELETE FROM event_badges")
            sent.clear()
            monkeypatch.setattr(hub, "voice", {1: {a: {}, b: {}, 999: {}}, 2: {c: {}}})

            await selos.tick(60, date(2026, 12, 19))  # dia sem data nenhuma
            assert await core.pool().fetchval("SELECT count(*) FROM event_badges") == 0
            for _ in range(9):
                await selos.tick(60, NATAL)
            assert sent == [] and await badges(a) == []
            await selos.tick(60, NATAL)
            assert sorted(u[0] for u, _, _ in sent) == sorted([a, b])
            assert all(k == "selo" and d == {"event": "natal", "year": 2026} for _, k, d in sent)
            assert await badges(a) == [{"event": "natal", "year": 2026}] and await badges(c) == []
            sent.clear()
            for _ in range(12):
                await selos.tick(60, NATAL)
            assert sent == []  # um por ano
            for _ in range(5):
                await selos.tick(120, date(2027, 12, 24))
            assert len(sent) == 2 and len(await badges(b)) == 2
            got = (await client.get("/me/export", headers=h[0])).json()["selos_de_eventos"]
            assert [(x["evento"], x["ano"]) for x in got] == [("natal", 2026), ("natal", 2027)]
