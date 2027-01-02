"""Salvar mensagem para ver depois (lista particular) e encaminhar para outro canal ou conversa."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..core import Auth, CurrentUser, err, parse_id, pool, sid
from ..moderacao import check_filter, check_send, slow_free, slow_gate
from ..realtime import can_access_channel, hub
from .messages import MAX_LEN, fetch_messages, post_message, require_channel

router = APIRouter()

MAX_SAVED = 500
PAGE = 30


async def _readable(mid: int, user_id: int) -> tuple[Any, dict]:
    """A mensagem e o canal dela, se a pessoa pode ver os dois. Mensagem "só você vê" não entra em lista nem sai do lugar."""
    row = await pool().fetchrow(
        "SELECT id, channel_id, content, kind, attachments, embeds, visible_to, forward_text FROM messages WHERE id = $1", mid
    )
    if not row or row["visible_to"] is not None:
        raise err(404, "Mensagem não encontrada.")
    ch = await can_access_channel(user_id, row["channel_id"])
    if not ch:
        raise err(404, "Mensagem não encontrada.")
    return row, ch


# ------------------------------------------------------------------ salvas
async def saved_ids(user_id: int) -> list[int]:
    """As salvas que a pessoa ainda pode ver, da mais nova para a mais antiga (por quando salvou)."""
    rows = await pool().fetch(
        """SELECT s.message_id, m.channel_id FROM saved_messages s JOIN messages m ON m.id = s.message_id
           WHERE s.user_id = $1 AND m.visible_to IS NULL ORDER BY s.saved_at DESC, s.message_id DESC""",
        user_id,
    )
    allowed = {cid: bool(await can_access_channel(user_id, cid)) for cid in {r["channel_id"] for r in rows}}
    return [r["message_id"] for r in rows if allowed[r["channel_id"]]]


@router.get("/me/salvas/ids")
async def list_saved_ids(me: Auth = CurrentUser) -> list[str | None]:
    return [sid(m) for m in await saved_ids(me.id)]


@router.get("/me/salvas")
async def list_saved(skip: int = 0, me: Auth = CurrentUser) -> dict:
    ids = await saved_ids(me.id)
    skip = max(0, skip)
    page = ids[skip : skip + PAGE]
    found = {int(m["id"]): m for m in await fetch_messages("m.id = ANY($1::bigint[]) AND m.visible_to IS NULL", page, viewer=me.id, limit=PAGE)}
    return {"items": [found[i] for i in page if i in found], "total": len(ids)}


@router.put("/messages/{message_id}/salvar")
async def save_message(message_id: str, me: Auth = CurrentUser) -> dict:
    mid = parse_id(message_id)
    row, _ = await _readable(mid, me.id)
    if row["kind"] not in ("default", "poll"):
        raise err(400, "Essa mensagem não dá para salvar.")
    async with pool().acquire() as con, con.transaction():
        await con.execute("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", me.id)  # dois cliques juntos não passam do limite
        if await con.fetchval("SELECT count(*) FROM saved_messages WHERE user_id = $1 AND message_id <> $2", me.id, mid) >= MAX_SAVED:
            raise err(400, f"Você já tem {MAX_SAVED} mensagens salvas. Tire alguma antes.")
        await con.execute("INSERT INTO saved_messages (user_id, message_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", me.id, mid)
    await hub.send([me.id], "salva", {"id": sid(mid), "on": True})
    return {"ok": True}


@router.delete("/messages/{message_id}/salvar")
async def unsave_message(message_id: str, me: Auth = CurrentUser) -> dict:
    mid = parse_id(message_id)
    await pool().execute("DELETE FROM saved_messages WHERE user_id = $1 AND message_id = $2", me.id, mid)
    await hub.send([me.id], "salva", {"id": sid(mid), "on": False})
    return {"ok": True}


# ------------------------------------------------------------------ encaminhar
class ForwardIn(BaseModel):
    channel_id: str
    comment: str = ""


@router.post("/messages/{message_id}/encaminhar")
async def forward_message(message_id: str, body: ForwardIn, me: Auth = CurrentUser) -> dict:
    row, _ = await _readable(parse_id(message_id), me.id)
    if row["kind"] != "default":
        raise err(400, "Essa mensagem não dá para encaminhar.")
    dest = parse_id(body.channel_id)
    ch = await require_channel(me.id, dest)
    if not ch.get("can_send", True):
        raise err(403, "Só alguns cargos podem escrever neste canal.")
    private = await pool().fetchval("SELECT cardinality(view_roles) > 0 FROM channels WHERE id = $1", row["channel_id"])
    if private and dest != row["channel_id"]:
        raise err(403, "Este canal é só para alguns cargos: o que é dito nele não sai daqui.")
    comment = body.comment.strip()
    if len(comment) > MAX_LEN:
        raise err(400, f"Comentário longo demais (máximo {MAX_LEN} caracteres).")
    attachments = json.loads(row["attachments"]) if isinstance(row["attachments"], str) else (row["attachments"] or [])
    embeds = json.loads(row["embeds"]) if isinstance(row["embeds"], str) else (row["embeds"] or [])
    # encaminhar uma encaminhada passa adiante o original, sem o comentário de quem passou
    text = row["forward_text"] if row["forward_text"] is not None else row["content"]
    if not text and not attachments and not embeds:
        raise err(400, "Essa mensagem não tem o que encaminhar.")
    # as regras do canal de destino valem para o comentário e para o que vem junto (os cartões também têm texto)
    whole = "\n".join(x for x in (comment, text, *_embed_texts(embeds)) if x)
    await check_send(ch, me.id, whole)
    await check_filter(ch, whole)
    turn = await slow_gate(ch, me.id)
    try:
        msg = await post_message(dest, me.id, comment, attachments=attachments, embeds=embeds, forward_text=text, forward_from=row["channel_id"])
    except HTTPException:
        slow_free(ch, me.id, turn)  # o arquivo sumiu na hora de gravar: não gasta a vez
        raise
    if ch["type"] == "text" and ch.get("server_id") is not None:
        from .discord import on_app_message  # ponte: lá não existe "encaminhada", então vai como citação

        quote = "\n".join(f"> {line}" for line in text.splitlines())
        on_app_message(dest, {**msg, "content": "\n".join(x for x in (comment, quote) if x)[:MAX_LEN]})
    return msg


def _embed_texts(embeds: list[Any]) -> list[str]:
    out: list[str] = []
    for e in embeds:
        if not isinstance(e, dict):
            continue
        out += [str(e.get("title") or ""), str(e.get("description") or ""), str(e.get("url") or "")]
        out += [f"{f.get('name') or ''} {f.get('value') or ''}" for f in e.get("fields") or [] if isinstance(f, dict)]
        out.append(str((e.get("footer") or {}).get("text") or ""))
        out.append(str((e.get("author") or {}).get("name") or ""))
    return out
