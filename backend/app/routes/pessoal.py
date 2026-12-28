"""Coisas que são só de quem usa: conversa fixada no topo e anotação sobre uma pessoa. Ninguém mais vê nem fica sabendo."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from ..core import Auth, CurrentUser, err, parse_id, pool, sid
from ..realtime import hub

router = APIRouter()

MAX_PINNED = 20
NOTE_MAX = 500
MAX_NOTES = 1000


async def _pin(channel_id: str, me: Auth, on: bool) -> dict:
    cid = parse_id(channel_id)
    async with pool().acquire() as con, con.transaction():
        await con.execute("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", me.id)  # dois cliques juntos não passam do limite
        if not await con.fetchval("SELECT 1 FROM dm_participants WHERE channel_id = $1 AND user_id = $2", cid, me.id):
            raise err(404, "Conversa não encontrada.")
        if on and await con.fetchval(
            "SELECT count(*) FROM dm_participants WHERE user_id = $1 AND pinned AND channel_id <> $2", me.id, cid
        ) >= MAX_PINNED:
            raise err(400, f"Dá para fixar até {MAX_PINNED} conversas. Desafixe alguma antes.")
        await con.execute("UPDATE dm_participants SET pinned = $3 WHERE channel_id = $1 AND user_id = $2", cid, me.id, on)
    await hub.send([me.id], "dm_pin", {"id": sid(cid), "pinned": on})
    return {"pinned": on}


@router.put("/dms/{channel_id}/fixar")
async def pin_dm(channel_id: str, me: Auth = CurrentUser) -> dict:
    return await _pin(channel_id, me, True)


@router.delete("/dms/{channel_id}/fixar")
async def unpin_dm(channel_id: str, me: Auth = CurrentUser) -> dict:
    return await _pin(channel_id, me, False)


async def note_of(user_id: int, target: int) -> str:
    return await pool().fetchval("SELECT text FROM user_notes WHERE user_id = $1 AND target_id = $2", user_id, target) or ""


class NoteIn(BaseModel):
    text: str = ""


@router.put("/users/{user_id}/nota")
async def set_note(user_id: str, body: NoteIn, me: Auth = CurrentUser) -> dict:
    target = parse_id(user_id)
    text = body.text.replace("\x00", "").strip()
    if len(text) > NOTE_MAX:
        raise err(400, f"Anotação longa demais (máximo {NOTE_MAX} caracteres).")
    if target == me.id or not await pool().fetchval("SELECT 1 FROM users WHERE id = $1", target):
        raise err(404, "Pessoa não encontrada.")
    if not text:
        await pool().execute("DELETE FROM user_notes WHERE user_id = $1 AND target_id = $2", me.id, target)
        return {"note": ""}
    if await pool().fetchval("SELECT count(*) FROM user_notes WHERE user_id = $1 AND target_id <> $2", me.id, target) >= MAX_NOTES:
        raise err(400, f"Você já tem {MAX_NOTES} anotações. Apague alguma antes.")
    await pool().execute(
        """INSERT INTO user_notes (user_id, target_id, text) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, target_id) DO UPDATE SET text = EXCLUDED.text, updated_at = now()""",
        me.id, target, text,
    )
    return {"note": text}
