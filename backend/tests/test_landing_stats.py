from __future__ import annotations

import pytest

from app.routes import uso


class FakeDb:
    def __init__(self):
        self.calls = 0

    async def fetchval(self, query, *args):
        self.calls += 1
        if "invisible" in query:
            return 1
        if "FROM servers" in query:
            return 3
        return 10


@pytest.mark.asyncio
async def test_public_stats_counts_only_visible_people_and_caches(monkeypatch):
    db = FakeDb()
    monkeypatch.setattr(uso, "pool", lambda: db)
    monkeypatch.setattr(uso.hub, "sockets", {1: {object()}, 2: {object()}, 3: set()})
    monkeypatch.setattr(uso.hub, "voice", {50: {1: {}, 2: {}}, 51: {}})
    uso._public_cache.update(at=0.0, data=None)

    data = await uso.public_stats()
    # 2 com conexão aberta, 1 deles invisível
    assert data == {"accounts": 10, "servers": 3, "online": 1, "in_call": 2}

    calls = db.calls
    assert await uso.public_stats() == data
    assert db.calls == calls  # segunda chamada veio do cache
