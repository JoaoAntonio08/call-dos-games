from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi import HTTPException, Response

from app.core import hash_password
from app.routes import users


def test_export_wait_limits_to_one_every_ten_minutes():
    users._last_export.clear()
    assert users.export_wait(1, 1000.0) == 0
    users._last_export[1] = 1000.0
    assert users.export_wait(1, 1001.0) > 0
    assert users.export_wait(1, 1000.0 + users.EXPORT_EVERY) == 0
    assert users.export_wait(2, 1001.0) == 0


class FakeDb:
    def __init__(self, row, owned):
        self.row, self.owned, self.deleted = row, owned, False

    async def fetchrow(self, query, *args):
        return self.row

    async def fetch(self, query, *args):
        if "FROM servers" in query:
            return [{"name": n} for n in self.owned]
        return []

    def acquire(self):
        db = self

        class Con:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            def transaction(self):
                return self

            async def execute(self, query, *args):
                if query.startswith("DELETE FROM users"):
                    db.deleted = True

            async def fetch(self, query, *args):
                return []

        return Con()


def me(uid=7):
    return SimpleNamespace(id=uid, session_id=1)


def row(password="segredo123", username="ana"):
    return {"username": username, "password_hash": hash_password(password) if password else None, "avatar_id": None, "banner_id": None, "join_sound_id": None}


@pytest.fixture(autouse=True)
def _clean():
    users._delete_fails.clear()
    yield
    users._delete_fails.clear()


@pytest.mark.asyncio
async def test_delete_needs_the_right_password(monkeypatch):
    db = FakeDb(row(), [])
    monkeypatch.setattr(users, "pool", lambda: db)
    with pytest.raises(HTTPException) as e:
        await users.delete_me(users.DeleteMeIn(password="errada"), Response(), me())
    assert e.value.status_code == 403 and not db.deleted
    await users.delete_me(users.DeleteMeIn(password="segredo123"), Response(), me())
    assert db.deleted


@pytest.mark.asyncio
async def test_delete_without_password_needs_the_username(monkeypatch):
    db = FakeDb(row(password=None), [])
    monkeypatch.setattr(users, "pool", lambda: db)
    with pytest.raises(HTTPException):
        await users.delete_me(users.DeleteMeIn(confirm="outra"), Response(), me())
    await users.delete_me(users.DeleteMeIn(confirm=" ANA "), Response(), me())
    assert db.deleted


@pytest.mark.asyncio
async def test_delete_is_blocked_while_owning_servers(monkeypatch):
    db = FakeDb(row(), ["Turma"])
    monkeypatch.setattr(users, "pool", lambda: db)
    with pytest.raises(HTTPException) as e:
        await users.delete_me(users.DeleteMeIn(password="segredo123"), Response(), me())
    assert e.value.status_code == 409 and "Turma" in str(e.value.detail) and not db.deleted


@pytest.mark.asyncio
async def test_delete_stops_guessing_after_five_wrong_passwords(monkeypatch):
    db = FakeDb(row(), [])
    monkeypatch.setattr(users, "pool", lambda: db)
    for _ in range(5):
        with pytest.raises(HTTPException):
            await users.delete_me(users.DeleteMeIn(password="nao"), Response(), me())
    with pytest.raises(HTTPException) as e:
        await users.delete_me(users.DeleteMeIn(password="segredo123"), Response(), me())
    assert e.value.status_code == 429 and not db.deleted
