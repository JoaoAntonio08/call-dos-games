"""Loja da comunidade: coleções de figurinhas e temas que as pessoas publicam para os outros usarem.

- Coleção: uma pasta das suas figurinhas, publicada como está naquele momento (até 40).
  Quem adiciona ganha uma pasta com o nome da coleção na própria coleção.
- Tema: o estilo e a cor do vidro da Aparência, com nome. Aplicar é só no navegador de quem aplica.

Moderação: qualquer pessoa denuncia; com 3 denúncias o item some da loja até um admin da plataforma
olhar. O dono e os admins da plataforma podem tirar o item.
"""

from __future__ import annotations

import json
import re
from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel

from ..core import Auth, CurrentUser, err, file_url, new_id, parse_id, pool, sid
from .extras2 import MAX_STICKERS, stickers_of
from .uso import is_platform_admin, require_platform

router = APIRouter()

PACK_MAX = 40
ITEMS_PER_USER = 12
HIDE_AT_REPORTS = 3
MAX_FOLDERS = 20
HEX = re.compile(r"^#[0-9a-f]{6}$", re.I)


def clean_name(raw: str, size: int) -> str:
    return re.sub(r"\s+", " ", raw).strip()[:size]


def theme_data(style: str, tint: str) -> dict:
    if style not in ("estilizado", "normal"):
        raise err(400, "Estilo inválido.")
    if not HEX.match(tint):
        raise err(400, "Escolha uma cor para o tema.")
    return {"style": style, "tint": tint.lower()}


def should_hide(reports: int) -> bool:
    return reports >= HIDE_AT_REPORTS


def _data(raw: Any) -> dict:
    return raw if isinstance(raw, dict) else json.loads(raw or "{}")


async def _author(uid: int) -> dict:
    r = await pool().fetchrow("SELECT id, username, display_name FROM users WHERE id = $1", uid)
    return {"id": sid(r["id"]), "username": r["username"], "display_name": r["display_name"]} if r else {"id": None, "username": "", "display_name": "conta apagada"}


async def _item_out(r: Any, me_id: int, preview: list[dict] | None = None) -> dict:
    return {
        "id": sid(r["id"]),
        "kind": r["kind"],
        "name": r["name"],
        "description": r["description"],
        "data": _data(r["data"]),
        "installs": r["installs"],
        "count": int(r["count"]),
        "author": await _author(r["user_id"]),
        "mine": r["user_id"] == me_id,
        "installed": bool(r["installed"]),
        "hidden": r["hidden"],
        "preview": preview or [],
        "created_at": r["created_at"].isoformat(),
    }


async def _previews(ids: list[int], limit: int = 4) -> dict[int, list[dict]]:
    if not ids:
        return {}
    rows = await pool().fetch(
        """SELECT item_id, file_id, name FROM (
               SELECT item_id, file_id, name, row_number() OVER (PARTITION BY item_id ORDER BY position) AS n
               FROM store_pack_stickers WHERE item_id = ANY($1::bigint[])) x
           WHERE n <= $2""",
        ids,
        limit,
    )
    out: dict[int, list[dict]] = {}
    for r in rows:
        out.setdefault(r["item_id"], []).append({"url": file_url(r["file_id"]), "name": r["name"]})
    return out


ITEM_SQL = """SELECT i.*, (SELECT count(*) FROM store_pack_stickers p WHERE p.item_id = i.id) AS count,
                     EXISTS (SELECT 1 FROM store_installs s WHERE s.item_id = i.id AND s.user_id = $2) AS installed
              FROM store_items i"""


@router.get("/store")
async def list_store(kind: Literal["pack", "theme"] = "pack", sort: Literal["popular", "new"] = "popular", q: str = "", me: Auth = CurrentUser) -> list[dict]:
    order = "i.installs DESC, i.created_at DESC" if sort == "popular" else "i.created_at DESC"
    rows = await pool().fetch(
        f"""{ITEM_SQL}
            WHERE i.kind = $1 AND (NOT i.hidden OR i.user_id = $2) AND ($3 = '' OR i.name ILIKE '%' || $3 || '%')
            ORDER BY {order} LIMIT 60""",
        kind,
        me.id,
        q.strip()[:40].replace("%", "").replace("_", ""),
    )
    prev = await _previews([r["id"] for r in rows]) if kind == "pack" else {}
    return [await _item_out(r, me.id, prev.get(r["id"])) for r in rows]


@router.get("/store/{item_id}")
async def store_item(item_id: str, me: Auth = CurrentUser) -> dict:
    iid = parse_id(item_id)
    r = await pool().fetchrow(f"{ITEM_SQL} WHERE i.id = $1", iid, me.id)
    if not r or (r["hidden"] and r["user_id"] != me.id and not is_platform_admin(me.id)):
        raise err(404, "Item não encontrado.")
    prev = await _previews([iid], PACK_MAX)
    return await _item_out(r, me.id, prev.get(iid))


async def _room_to_publish(uid: int) -> None:
    if await pool().fetchval("SELECT count(*) FROM store_items WHERE user_id = $1", uid) >= ITEMS_PER_USER:
        raise err(400, f"Você já publicou {ITEMS_PER_USER} itens. Tire algum antes.")


class PackIn(BaseModel):
    folder: str
    name: str
    description: str = ""


@router.post("/store/packs")
async def publish_pack(body: PackIn, me: Auth = CurrentUser) -> dict:
    """Publica uma pasta da sua coleção como está agora."""
    await _room_to_publish(me.id)
    name = clean_name(body.name, 32)
    if len(name) < 2:
        raise err(400, "Dê um nome para a coleção.")
    stickers = await pool().fetch(
        "SELECT file_id, name, sound_file_id FROM stickers WHERE user_id = $1 AND folder = $2 ORDER BY created_at LIMIT $3",
        me.id,
        body.folder,
        PACK_MAX,
    )
    if not body.folder or not stickers:
        raise err(400, "Escolha uma pasta com pelo menos uma figurinha.")
    iid = new_id()
    async with pool().acquire() as con, con.transaction():
        await con.execute(
            "INSERT INTO store_items (id, user_id, kind, name, description) VALUES ($1,$2,'pack',$3,$4)",
            iid, me.id, name, clean_name(body.description, 140),
        )
        await con.executemany(
            "INSERT INTO store_pack_stickers (item_id, file_id, name, sound_file_id, position) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
            [(iid, s["file_id"], s["name"], s["sound_file_id"], i) for i, s in enumerate(stickers)],
        )
    return await store_item(sid(iid), me)


class ThemeIn(BaseModel):
    name: str
    description: str = ""
    style: str
    tint: str


@router.post("/store/themes")
async def publish_theme(body: ThemeIn, me: Auth = CurrentUser) -> dict:
    await _room_to_publish(me.id)
    name = clean_name(body.name, 32)
    if len(name) < 2:
        raise err(400, "Dê um nome para o tema.")
    data = theme_data(body.style, body.tint)
    iid = new_id()
    await pool().execute(
        "INSERT INTO store_items (id, user_id, kind, name, description, data) VALUES ($1,$2,'theme',$3,$4,$5::jsonb)",
        iid, me.id, name, clean_name(body.description, 140), json.dumps(data),
    )
    return await store_item(sid(iid), me)


@router.delete("/store/{item_id}")
async def remove_item(item_id: str, me: Auth = CurrentUser) -> dict:
    iid = parse_id(item_id)
    owner = await pool().fetchval("SELECT user_id FROM store_items WHERE id = $1", iid)
    if owner is None or (owner != me.id and not is_platform_admin(me.id)):
        raise err(404, "Item não encontrado.")
    await pool().execute("DELETE FROM store_items WHERE id = $1", iid)
    return {"ok": True}


async def _count_install(iid: int, uid: int) -> None:
    added = await pool().fetchval("INSERT INTO store_installs (item_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING 1", iid, uid)
    if added:
        await pool().execute("UPDATE store_items SET installs = installs + 1 WHERE id = $1", iid)


@router.post("/store/{item_id}/install")
async def install_item(item_id: str, me: Auth = CurrentUser) -> dict:
    """Coleção: copia as figurinhas para uma pasta sua. Tema: só conta (quem aplica é o app)."""
    iid = parse_id(item_id)
    item = await pool().fetchrow("SELECT id, kind, name, data, hidden, user_id FROM store_items WHERE id = $1", iid)
    if not item or (item["hidden"] and item["user_id"] != me.id):
        raise err(404, "Item não encontrado.")
    if item["kind"] == "theme":
        await _count_install(iid, me.id)
        return {"theme": _data(item["data"])}
    folder = clean_name(item["name"], 24)
    folders = {r["folder"] for r in await pool().fetch("SELECT DISTINCT folder FROM stickers WHERE user_id = $1 AND folder <> ''", me.id)}
    if folder not in folders and len(folders) >= MAX_FOLDERS:
        raise err(400, f"Você já tem {MAX_FOLDERS} pastas. Apague ou junte alguma antes.")
    have = int(await pool().fetchval("SELECT count(*) FROM stickers WHERE user_id = $1", me.id))
    room = MAX_STICKERS - have
    if room <= 0:
        raise err(400, f"Sua coleção já tem {MAX_STICKERS} figurinhas. Apague alguma antes.")
    rows = await pool().fetch(
        """SELECT p.file_id, p.name, p.sound_file_id FROM store_pack_stickers p
           WHERE p.item_id = $1 AND NOT EXISTS (SELECT 1 FROM stickers s WHERE s.user_id = $2 AND s.file_id = p.file_id)
           ORDER BY p.position""",
        iid,
        me.id,
    )
    take = rows[:room]
    if take:
        await pool().executemany(
            "INSERT INTO stickers (id, user_id, name, file_id, sound_file_id, folder) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (user_id, file_id) DO NOTHING",
            [(new_id(), me.id, r["name"], r["file_id"], r["sound_file_id"], folder) for r in take],
        )
    await _count_install(iid, me.id)
    return {"added": len(take), "skipped": len(rows) - len(take), "folder": folder, "stickers": await stickers_of(me.id)}


class ReportIn(BaseModel):
    reason: str = ""


@router.post("/store/{item_id}/report")
async def report_item(item_id: str, body: ReportIn, me: Auth = CurrentUser) -> dict:
    iid = parse_id(item_id)
    owner = await pool().fetchval("SELECT user_id FROM store_items WHERE id = $1 AND NOT hidden", iid)
    if owner is None:
        raise err(404, "Item não encontrado.")
    if owner == me.id:
        raise err(400, "Esse item é seu.")
    await pool().execute("INSERT INTO store_reports (item_id, user_id, reason) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", iid, me.id, clean_name(body.reason, 200))
    reports = int(await pool().fetchval("SELECT count(*) FROM store_reports WHERE item_id = $1", iid))
    if should_hide(reports):
        await pool().execute("UPDATE store_items SET hidden = true WHERE id = $1", iid)
    return {"ok": True}


@router.get("/platform/store/reports")
async def reported_items(me: Auth = CurrentUser) -> list[dict]:
    """Itens denunciados ou escondidos, para o admin da plataforma decidir."""
    await require_platform(me.id)
    rows = await pool().fetch(
        """SELECT i.*, (SELECT count(*) FROM store_pack_stickers p WHERE p.item_id = i.id) AS count, false AS installed,
                  (SELECT count(*) FROM store_reports r WHERE r.item_id = i.id) AS reports,
                  (SELECT array_agg(r.reason) FILTER (WHERE r.reason <> '') FROM store_reports r WHERE r.item_id = i.id) AS reasons
           FROM store_items i
           WHERE i.hidden OR EXISTS (SELECT 1 FROM store_reports r WHERE r.item_id = i.id)
           ORDER BY i.hidden DESC, i.created_at DESC LIMIT 50"""
    )
    prev = await _previews([r["id"] for r in rows])
    out = []
    for r in rows:
        item = await _item_out(r, me.id, prev.get(r["id"]))
        item["reports"] = int(r["reports"])
        item["reasons"] = list(r["reasons"] or [])[:5]
        out.append(item)
    return out


@router.post("/platform/store/{item_id}/restore")
async def restore_item(item_id: str, me: Auth = CurrentUser) -> dict:
    """O admin olhou e está tudo certo: volta para a loja e zera as denúncias."""
    await require_platform(me.id)
    iid = parse_id(item_id)
    async with pool().acquire() as con, con.transaction():
        await con.execute("DELETE FROM store_reports WHERE item_id = $1", iid)
        await con.execute("UPDATE store_items SET hidden = false WHERE id = $1", iid)
    return {"ok": True}
