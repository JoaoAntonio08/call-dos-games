"""Vantagens que no Discord são pagas e aqui são de graça.

- Tag do servidor: até 4 letras + ícone + cor; quem é do servidor escolhe usar ao lado do nome.
- Fundo do convite e link de convite personalizado (call.../convite/nome-da-turma).
(Estilo e ícone de cargo ficam nas rotas de cargos; mais vagas de figurinhas é só o limite em extras2.)
"""

from __future__ import annotations

import json
import re

from fastapi import APIRouter, UploadFile
from pydantic import BaseModel, Field

from ..core import Auth, CurrentUser, err, parse_id, pool, sid
from ..files import save_upload
from ..moderacao import audit
from .servers import CODE_LOCK, HEX_RE, announce_server, require_admin, require_member, server_out

router = APIRouter()
TAG_RE = re.compile(r"^[A-Z0-9]{2,4}$")
VANITY_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,22})[a-z0-9]$")
RESERVED = {"app", "api", "admin", "convite", "entrar", "sair", "criar-conta", "novidades", "baixar", "suporte", "call-dos-games"}


async def _announce_wearers(user_ids: list[int]) -> None:
    from .users import announce_user  # noqa: PLC0415  (evita ciclo)

    for uid in user_ids:
        await announce_user(uid)


async def drop_tag(server_id: int, user_id: int | None = None) -> None:
    """Tira a tag do servidor de quem usa (todo mundo, ou só uma pessoa que saiu)."""
    rows = await pool().fetch(
        "UPDATE users SET server_tag = NULL WHERE server_tag->>'server_id' = $1 AND ($2::bigint IS NULL OR id = $2) RETURNING id",
        sid(server_id), user_id,
    )
    await _announce_wearers([r["id"] for r in rows])


class TagIn(BaseModel):
    text: str = Field(default="", max_length=8)
    icon: str = Field(default="", max_length=16)
    color: str = ""


@router.put("/servers/{server_id}/tag")
async def set_tag(server_id: str, body: TagIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    text = body.text.strip().upper()
    if text and not TAG_RE.match(text):
        raise err(400, "A tag tem de 2 a 4 letras ou números, sem espaço.")
    if body.color and not HEX_RE.match(body.color):
        raise err(400, "Cor inválida.")
    icon, color = body.icon.strip()[:16], body.color.lower()
    snap = json.dumps({"server_id": sid(s), "text": text, "icon": icon, "color": color}) if text else None
    # a tag do servidor e a cópia em quem usa mudam juntas (sem tag: some de todo mundo)
    async with pool().acquire() as con, con.transaction():
        await con.execute("UPDATE servers SET tag_text = $2, tag_icon = $3, tag_color = $4 WHERE id = $1", s, text, icon, color)
        rows = await con.fetch("UPDATE users SET server_tag = $2::jsonb WHERE server_tag->>'server_id' = $1 RETURNING id", sid(s), snap)
    await _announce_wearers([r["id"] for r in rows])
    await audit(s, me.id, "server_update", "Tag do servidor", text or "removida")
    await announce_server(s)
    return await server_out(s, me.id)


class WearIn(BaseModel):
    server_id: str | None = None  # None = tirar a tag


@router.put("/users/me/tag")
async def wear_tag(body: WearIn, me: Auth = CurrentUser) -> dict:
    from .users import announce_user, me_out  # noqa: PLC0415

    if body.server_id is None:
        await pool().execute("UPDATE users SET server_tag = NULL WHERE id = $1", me.id)
    else:
        s = parse_id(body.server_id)
        await require_member(s, me.id)
        row = await pool().fetchrow("SELECT tag_text, tag_icon, tag_color FROM servers WHERE id = $1", s)
        if not row or not row["tag_text"]:
            raise err(400, "Este servidor ainda não tem tag.")
        snap = {"server_id": sid(s), "text": row["tag_text"], "icon": row["tag_icon"], "color": row["tag_color"]}
        await pool().execute("UPDATE users SET server_tag = $2::jsonb WHERE id = $1", me.id, json.dumps(snap))
    await announce_user(me.id)
    return await me_out(me.id)


@router.post("/servers/{server_id}/invite-bg")
async def set_invite_bg(server_id: str, file: UploadFile, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    saved = await save_upload(file, "banner", me.id)
    await pool().execute("UPDATE servers SET invite_bg_id = $1 WHERE id = $2", int(saved["id"]), s)
    await audit(s, me.id, "server_update", "Fundo do convite", "novo")
    await announce_server(s)
    return await server_out(s, me.id)


@router.delete("/servers/{server_id}/invite-bg")
async def clear_invite_bg(server_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    await pool().execute("UPDATE servers SET invite_bg_id = NULL WHERE id = $1", s)
    await announce_server(s)
    return await server_out(s, me.id)


class VanityIn(BaseModel):
    code: str = Field(default="", max_length=40)


@router.put("/servers/{server_id}/vanity")
async def set_vanity(server_id: str, body: VanityIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    code = body.code.strip().lower()
    if code:
        if not VANITY_RE.match(code) or "--" in code:
            raise err(400, "Use de 3 a 24 letras minúsculas, números ou hífen (sem começar ou terminar com hífen).")
        if code in RESERVED:
            raise err(400, "Esse nome é reservado. Tente outro.")
    async with pool().acquire() as con, con.transaction():
        await con.execute(CODE_LOCK)
        if code and (
            await con.fetchval("SELECT 1 FROM servers WHERE vanity = $1 AND id <> $2", code, s)
            or await con.fetchval("SELECT 1 FROM invites WHERE code = $1", code)
        ):
            raise err(409, "Esse link já é de outro servidor.")
        await con.execute("UPDATE servers SET vanity = $2 WHERE id = $1", s, code or None)
    await audit(s, me.id, "server_update", "Link personalizado", code or "removido")
    await announce_server(s)
    return await server_out(s, me.id)
