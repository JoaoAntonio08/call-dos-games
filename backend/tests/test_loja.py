from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.routes import loja


def me(uid=7):
    return SimpleNamespace(id=uid, session_id=1)


def test_theme_needs_known_style_and_hex_color():
    assert loja.theme_data("normal", "#5865F2") == {
        "style": "normal", "tint": "#5865f2", "density": "padrao", "accent": "", "wall_server": "", "wall_dm": "",
        "bg": "", "panel": "", "chat": "", "font": "padrao", "radius": "padrao", "bubbles": False, "image": "", "blur": 8,
    }
    assert loja.theme_data("estilizado", "servidor", "compacto", "#FF0000", "aurora", "pontos")["accent"] == "#ff0000"
    with pytest.raises(HTTPException):
        loja.theme_data("neon", "#5865f2")
    with pytest.raises(HTTPException):
        loja.theme_data("normal", "azul")
    with pytest.raises(HTTPException):
        loja.theme_data("normal", "#5865f2", "apertado")
    with pytest.raises(HTTPException):
        loja.theme_data("normal", "#5865f2", "padrao", "", "https://x/y.png")
    with pytest.raises(HTTPException):
        loja.theme_data("normal", "#5865f2; background:url(x)")


def test_theme_restyles_the_whole_app_with_safe_values():
    t = loja.theme_data("normal", "servidor", bg="#0B0C10", panel="#15161c", chat="#1c1d24", font="arredondada", radius="redondo", bubbles=True, image="123", blur=99)
    assert (t["bg"], t["font"], t["radius"], t["bubbles"], t["image"], t["blur"]) == ("#0b0c10", "arredondada", "redondo", True, "123", 24)
    for bad in ({"bg": "red"}, {"chat": "#fff; x"}, {"font": "comic"}, {"radius": "oval"}, {"image": "../x.png"}, {"image": "https://x/y.png"}, {"bg": "#ffffff"}, {"panel": "#d0d0d0"}):
        with pytest.raises(HTTPException):
            loja.theme_data("normal", "servidor", **bad)


def test_three_reports_hide_the_item():
    assert not loja.should_hide(2)
    assert loja.should_hide(3)


class InstallDb:
    """Banco falso para instalar uma coleção: quantas figurinhas e pastas a pessoa já tem."""

    def __init__(self, have=0, folders=(), hidden=False, owner=1):
        self.have, self.folders, self.hidden, self.owner = have, list(folders), hidden, owner
        self.inserted: list = []
        self.installs = 0

    async def fetchrow(self, query, *args):
        return {"id": args[0], "kind": "pack", "name": "Gatos  do  Beto", "data": "{}", "hidden": self.hidden, "user_id": self.owner}

    async def fetch(self, query, *args):
        if "DISTINCT folder" in query:
            return [{"folder": f} for f in self.folders]
        if "FROM store_pack_stickers" in query:
            return [{"file_id": 100 + i, "name": f"g{i}", "sound_file_id": None} for i in range(5)]
        return []

    async def fetchval(self, query, *args):
        if "count(*) FROM stickers" in query:
            return self.have
        if "INSERT INTO store_installs" in query:
            return 1
        return None

    async def executemany(self, query, rows):
        self.inserted.extend(rows)

    async def execute(self, query, *args):
        if "installs + 1" in query:
            self.installs += 1


@pytest.fixture
def patch_db(monkeypatch):
    def apply(db):
        monkeypatch.setattr(loja, "pool", lambda: db)

        async def no_stickers(uid):
            return []

        monkeypatch.setattr(loja, "stickers_of", no_stickers)
        return db

    return apply


@pytest.mark.asyncio
async def test_install_copies_into_a_folder_named_after_the_pack(patch_db):
    db = patch_db(InstallDb())
    out = await loja.install_item("10", me())
    assert out["added"] == 5 and out["skipped"] == 0
    assert out["folder"] == "Gatos do Beto"
    assert {row[5] for row in db.inserted} == {"Gatos do Beto"}
    assert all(row[1] == 7 for row in db.inserted)
    assert db.installs == 1


@pytest.mark.asyncio
async def test_install_respects_the_collection_limit(patch_db):
    db = patch_db(InstallDb(have=loja.MAX_STICKERS - 2))
    out = await loja.install_item("10", me())
    assert out["added"] == 2 and out["skipped"] == 3
    assert len(db.inserted) == 2

    patch_db(InstallDb(have=loja.MAX_STICKERS))
    with pytest.raises(HTTPException) as e:
        await loja.install_item("10", me())
    assert e.value.status_code == 400


@pytest.mark.asyncio
async def test_install_refuses_new_folder_past_the_limit(patch_db):
    patch_db(InstallDb(folders=[f"p{i}" for i in range(loja.MAX_FOLDERS)]))
    with pytest.raises(HTTPException):
        await loja.install_item("10", me())


@pytest.mark.asyncio
async def test_hidden_pack_cannot_be_installed_by_others(patch_db):
    patch_db(InstallDb(hidden=True, owner=1))
    with pytest.raises(HTTPException) as e:
        await loja.install_item("10", me(7))
    assert e.value.status_code == 404


class PublishDb:
    """Figurinhas 1 e 2 são da pessoa; a 3 é de outra (não vem no SELECT)."""

    def __init__(self):
        self.inserted: list = []
        self.asked: list = []

    async def fetch(self, query, *args):
        if "id = ANY" in query:
            self.asked = list(args[1])
            return [{"id": i, "file_id": 500 + i, "name": f"f{i}", "sound_file_id": None} for i in args[1] if i in (1, 2)]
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

            async def execute(self, *a):
                return None

            async def executemany(self, q, rows):
                db.inserted.extend(rows)

        return Con()


@pytest.mark.asyncio
async def test_publish_by_picking_stickers_keeps_order_and_skips_others(monkeypatch):
    db = PublishDb()
    monkeypatch.setattr(loja, "pool", lambda: db)

    async def room(uid, kind):
        return None

    async def item(iid, me_):
        return {"id": iid}

    monkeypatch.setattr(loja, "_room_to_publish", room)
    monkeypatch.setattr(loja, "store_item", item)
    monkeypatch.setattr(loja, "new_id", lambda: 77)
    await loja.publish_pack(loja.PackIn(name="Minhas", sticker_ids=["2", "3", "1", "2"]), me())
    assert db.asked == [2, 3, 1]
    assert [r[1] for r in db.inserted] == [502, 501]


@pytest.mark.asyncio
async def test_publish_without_stickers_is_refused(monkeypatch):
    db = PublishDb()
    monkeypatch.setattr(loja, "pool", lambda: db)

    async def room(uid, kind):
        return None

    monkeypatch.setattr(loja, "_room_to_publish", room)
    with pytest.raises(HTTPException):
        await loja.publish_pack(loja.PackIn(name="Nada"), me())
