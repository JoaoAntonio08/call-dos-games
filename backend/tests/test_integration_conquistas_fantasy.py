"""Secretas do Fantasy tiradas das rodadas: mito 3 vezes e campeão de uma temporada (Postgres de verdade)."""

from __future__ import annotations

import os

import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_sync_fantasy_unlocks_mito_and_champion(monkeypatch):
    from app import conquistas as cq
    from app import core
    from app.main import app

    cards: list[tuple[int, str]] = []

    async def send(user_ids, event, data):
        for u in user_ids:
            cards.append((u, data["name"]))

    monkeypatch.setattr(cq.hub, "send", send)
    cq._known_secrets.clear()
    async with app.router.lifespan_context(app):
        db = core.pool()
        top, other, alone = core.new_id(), core.new_id(), core.new_id()
        for uid in (top, other, alone):
            await db.execute("INSERT INTO users (id, username, display_name) VALUES ($1, $2, 'X')", uid, f"cq{uid % 10**9}")
        srv = core.new_id()
        await db.execute("INSERT INTO servers (id, name, owner_id) VALUES ($1, 'Liga', $2)", srv, top)
        for uid in (top, other, alone):
            await db.execute("INSERT INTO fantasy_squads (server_id, user_id, comp, season) VALUES ($1, $2, 'BSA', 2026)", srv, uid)

        async def lineup(uid, rnd, pts):
            await db.execute(
                "INSERT INTO fantasy_lineups (server_id, user_id, comp, season, round, formation, points) VALUES ($1, $2, 'BSA', 2026, $3, '4-3-3', $4)",
                srv, uid, rnd, pts,
            )

        # 3 rodadas: "top" é o mito em todas; "other" nunca. Rodada só com uma pessoa não conta como mito.
        for rnd in (1, 2):
            await lineup(top, rnd, 50.0)
            await lineup(other, rnd, 20.0)
        await lineup(alone, 9, 99.0)
        await cq.sync_fantasy([top, other, alone])
        assert await cq.secrets_of(top) == [] and cards == [], "2 vezes ainda não é mito"
        await lineup(top, 3, 40.0)
        await lineup(other, 3, 40.0)  # empate no topo: os dois são mito da rodada
        await cq.sync_fantasy([top, other, alone])
        assert await cq.secrets_of(top) == ["mito"]
        assert await cq.secrets_of(other) == [] and await cq.secrets_of(alone) == []
        assert cards == [(top, "Mito")]

        # campeão da temporada; rodar de novo não manda a carta duas vezes
        await db.execute("INSERT INTO fantasy_champions (server_id, comp, season, user_id, points) VALUES ($1, 'BSA', 2026, $2, 100)", srv, other)
        await cq.sync_fantasy([other])
        await cq.sync_fantasy([other])
        assert "campeao" in await cq.secrets_of(other)
        assert cards.count((other, "Campeão do Fantasy")) == 1
        assert "nameplate:gramado" in await cq.unlocked_for(other)
