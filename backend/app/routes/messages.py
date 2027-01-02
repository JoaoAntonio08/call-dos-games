"""Mensagens: chat de texto em canais e conversas diretas."""

from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..core import Auth, CurrentUser, err, file_url, new_id, parse_id, pool, sid, user_out
from ..realtime import can_access_channel, hub

router = APIRouter()

MAX_LEN = 4000
MAX_ATTACHMENTS = 10
# mensagem que só quem digitou vê (comando de música e respostas dele) some depois disso
EPHEMERAL_TTL = timedelta(hours=12)


SELECT_MESSAGES = """
    SELECT m.id, m.channel_id, m.content, m.kind, m.attachments, m.embeds, m.reply_to, m.edited_at, m.created_at, m.webhook_id, m.author_name, m.author_avatar, m.author_ext, m.visible_to, m.expires_at, m.pinned_at,
           m.forward_text, m.forward_from,
           u.id AS u_id, u.username AS u_username, u.display_name AS u_display_name, u.bio AS u_bio,
           u.accent AS u_accent, u.status AS u_status, u.custom_status AS u_custom_status, u.pronouns AS u_pronouns,
           u.created_at AS u_created_at, u.avatar_id AS u_avatar_id, av.animated AS u_avatar_animated,
           u.banner_id AS u_banner_id, bn.animated AS u_banner_animated, u.join_sound_id AS u_join_sound_id,
           u.name_color AS u_name_color, u.theme AS u_theme, u.badges AS u_badges, u.flair AS u_flair, u.server_tag AS u_server_tag,
           u.secret_badge AS u_secret_badge, u.showcase AS u_showcase
    FROM messages m
    LEFT JOIN users u ON u.id = m.author_id
    LEFT JOIN files av ON av.id = u.avatar_id
    LEFT JOIN files bn ON bn.id = u.banner_id
"""


async def messages_out(rows: list[Any], viewer: int) -> list[dict]:
    if not rows:
        return []
    ids = [r["id"] for r in rows]
    reacts = await pool().fetch(
        """SELECT message_id, emoji, count(*) AS n, bool_or(user_id = $2) AS me
           FROM reactions WHERE message_id = ANY($1::bigint[]) GROUP BY message_id, emoji ORDER BY min(ctid::text)""",
        ids, viewer,
    )
    by_msg: dict[int, list[dict]] = {}
    for r in reacts:
        by_msg.setdefault(r["message_id"], []).append({"emoji": r["emoji"], "count": r["n"], "me": r["me"]})

    from .chat_extra import polls_for  # import tardio: evita ciclo

    polls = await polls_for([r["id"] for r in rows if r["kind"] == "poll"])
    reply_ids = [r["reply_to"] for r in rows if r["reply_to"]]
    replies: dict[int, dict] = {}
    if reply_ids:
        for r in await pool().fetch(
            """SELECT m.id, COALESCE(NULLIF(m.content, ''), m.forward_text, '') AS content, m.author_id, u.display_name, m.attachments FROM messages m
               LEFT JOIN users u ON u.id = m.author_id WHERE m.id = ANY($1::bigint[]) AND m.visible_to IS NULL""",
            reply_ids,  # o trecho citado vai para o canal todo: mensagem "só você vê" não é citada
        ):
            atts = json.loads(r["attachments"]) if isinstance(r["attachments"], str) else r["attachments"]
            replies[r["id"]] = {
                "id": sid(r["id"]),
                "author_id": sid(r["author_id"]),
                "author_name": r["display_name"] or "Alguém",
                "content": r["content"][:140],
                "has_attachments": bool(atts),
            }

    # encaminhada: o canal de origem só é dito dentro do mesmo servidor e se todo mundo de lá pode vê-lo
    origins: dict[tuple[int, int], str] = {}
    forwarded = [r for r in rows if r["forward_from"]]
    if forwarded:
        for o in await pool().fetch(
            """SELECT f.id AS src, t.id AS dst, f.name FROM channels f JOIN channels t ON t.server_id = f.server_id
               WHERE f.id = ANY($1::bigint[]) AND t.id = ANY($2::bigint[]) AND cardinality(f.view_roles) = 0""",
            [r["forward_from"] for r in forwarded], [r["channel_id"] for r in forwarded],
        ):
            origins[(o["src"], o["dst"])] = o["name"]

    out = []
    for r in rows:
        author = None
        if r["webhook_id"] is not None:
            author = bot_author(r["webhook_id"], r["author_name"], r["created_at"], avatar=r["author_avatar"], ext=r["author_ext"])
        elif r["u_id"] is not None:
            u = {k[2:]: v for k, v in dict(r).items() if k.startswith("u_")}
            author = user_out(u, presence=hub.presence(u["id"], u["status"]))
        atts = json.loads(r["attachments"]) if isinstance(r["attachments"], str) else r["attachments"]
        # o endereço público pode mudar (túnel): monta o link de novo a partir do id
        for a in atts or []:
            if a.get("id"):
                a["url"] = file_url(int(a["id"]))
        embeds = json.loads(r["embeds"]) if isinstance(r["embeds"], str) else (r["embeds"] or [])
        for e in embeds:
            for part in ("image", "thumbnail"):
                if (e.get(part) or {}).get("file_id"):
                    e[part]["url"] = file_url(int(e[part]["file_id"]))
        out.append(
            {
                "id": sid(r["id"]),
                "channel_id": sid(r["channel_id"]),
                "author": author,
                "content": r["content"],
                "kind": r["kind"],
                "attachments": atts,
                "embeds": embeds,
                "reply_to": replies.get(r["reply_to"]) if r["reply_to"] else None,
                "reply_missing": bool(r["reply_to"] and r["reply_to"] not in replies),
                "pinned": r["pinned_at"] is not None,
                **({"forward": _forward_out(r, origins)} if r["forward_text"] is not None else {}),
                **({"poll": polls[r["id"]]} if r["id"] in polls else {}),
                "reactions": by_msg.get(r["id"], []),
                "edited_at": r["edited_at"].isoformat() if r["edited_at"] else None,
                "created_at": r["created_at"].isoformat(),
                "ephemeral": r["visible_to"] is not None,
                "expires_at": r["expires_at"].isoformat() if r["expires_at"] else None,
            }
        )
    return out


def _forward_out(r: Any, origins: dict[tuple[int, int], str]) -> dict:
    name = origins.get((r["forward_from"], r["channel_id"]))
    return {"text": r["forward_text"], "channel_id": sid(r["forward_from"]) if name else None, "channel_name": name}


def bot_author(webhook_id: int, name: str, created_at: Any, *, avatar: str = "", ext: str = "") -> dict:
    """Autor de mensagem de webhook: parece um usuário, com a marca de bot.
    Quem chega pela ponte do Discord tem id próprio (para não juntar pessoas diferentes) e a foto de lá."""
    out = {
        "id": f"dc{ext}" if ext else sid(webhook_id), "username": "bot", "display_name": name or "Bot", "bio": "", "accent": "#5865f2",
        "pronouns": "", "custom_status": "", "status": "online", "avatar": None, "banner": None, "join_sound": None,
        "name_color": "", "theme": [], "badges": [], "flair": {}, "created_at": created_at.isoformat(), "bot": True,
    }
    if avatar:
        out["avatar"] = {"url": avatar, "still": avatar, "animated": False}
    if ext:
        out["via"] = "discord"
    return out


async def emit(channel_id: int, visible_to: int | None, event: str, data: Any) -> None:
    """Manda o evento de uma mensagem: para o canal todo, ou só para quem pode ver (mensagem só sua)."""
    if visible_to is not None:
        await hub.send([visible_to], event, data)
    else:
        await hub.to_channel(channel_id, event, data)


async def persist_webhook_message(
    con: Any, mid: int, channel_id: int, webhook_id: int, name: str, content: str, *,
    visible_to: int | None = None, avatar: str = "", ext: str = "",
    attachments: list | None = None, embeds: list | None = None,
) -> bool:
    """Grava com a conexão do chamador para poder participar da transação dele."""
    expires = datetime.now(timezone.utc) + EPHEMERAL_TTL if visible_to is not None else None
    created = await con.fetchval(
        """INSERT INTO messages (id, channel_id, author_id, content, kind, webhook_id, author_name, visible_to, expires_at, author_avatar, author_ext, attachments, embeds)
           VALUES ($1,$2,NULL,$3,'default',$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING RETURNING true""",
        mid, channel_id, content, webhook_id, name, visible_to, expires, avatar, ext, json.dumps(attachments or []), json.dumps(embeds or []),
    )
    if created and visible_to is None:
        await con.execute("UPDATE channels SET last_message_id = $1 WHERE id = $2", mid, channel_id)
    return bool(created)


async def publish_webhook_message(mid: int, channel_id: int, visible_to: int | None = None, *, created: bool = True) -> dict:
    """Entrega o evento somente depois do commit da mensagem."""
    msg = await message_by_id(mid, visible_to or 0)
    if msg is None:
        raise RuntimeError("Mensagem do webhook indisponível.")
    if created:
        await emit(channel_id, visible_to, "message_create", msg)
    return msg


async def post_webhook_message(
    channel_id: int, webhook_id: int, name: str, content: str, *, visible_to: int | None = None,
    avatar: str = "", ext: str = "", attachments: list | None = None, embeds: list | None = None,
    message_id: int | None = None,
) -> dict:
    """Mensagem de bot/webhook. Com message_id reservado antes, mandar de novo não duplica (devolve a que já existe)."""
    mid = message_id or new_id()
    created = await persist_webhook_message(
        pool(), mid, channel_id, webhook_id, name, content, visible_to=visible_to,
        avatar=avatar, ext=ext, attachments=attachments, embeds=embeds,
    )
    return await publish_webhook_message(mid, channel_id, visible_to, created=created)

async def fetch_messages(where: str, *args: Any, viewer: int, limit: int = 50) -> list[dict]:
    rows = await pool().fetch(f"{SELECT_MESSAGES} WHERE {where} ORDER BY m.id DESC LIMIT {int(limit)}", *args)
    return list(reversed(await messages_out(rows, viewer)))


async def message_by_id(mid: int, viewer: int) -> dict | None:
    got = await fetch_messages("m.id = $1", mid, viewer=viewer, limit=1)
    return got[0] if got else None


async def persist_message(
    db: Any, mid: int, channel_id: int, author_id: int, content: str, *, kind: str = "default", attachments: list | None = None,
    reply_to: int | None = None, private: bool = False, embeds: list | None = None,
    forward_text: str | None = None, forward_from: int | None = None,
) -> None:
    """Só grava (pode ser dentro de uma transação de quem chama). Quem grava publica depois do commit."""
    visible_to = author_id if private else None
    expires = datetime.now(timezone.utc) + EPHEMERAL_TTL if private else None
    await db.execute(
        """INSERT INTO messages (id, channel_id, author_id, content, kind, attachments, reply_to, visible_to, expires_at, embeds, forward_text, forward_from)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)""",
        mid, channel_id, author_id, content, kind, json.dumps(attachments or []), reply_to, visible_to, expires,
        json.dumps(embeds or []), forward_text, forward_from,
    )
    if not private:
        await db.execute("UPDATE channels SET last_message_id = $1 WHERE id = $2", mid, channel_id)
    await db.execute(
        """INSERT INTO read_states (user_id, channel_id, last_read_id) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, channel_id) DO UPDATE SET last_read_id = EXCLUDED.last_read_id""",
        author_id, channel_id, mid,
    )


async def post_message(
    channel_id: int, author_id: int, content: str, *, kind: str = "default", attachments: list | None = None, reply_to: int | None = None,
    private: bool = False, embeds: list | None = None, forward_text: str | None = None, forward_from: int | None = None,
    clips: list[int] | None = None,
) -> dict:
    """`clips`: anexos que são clipes da call ainda não publicados; só entram com o passe valendo (app/clipes.py)."""
    from ..clipes import publishing
    from ..descarte import hold

    mid = new_id()
    async with pool().acquire() as con, publishing(con, clips, author_id, channel_id) if clips else con.transaction():
        # os arquivos ficam presos até gravar: ninguém apaga um anexo no meio
        if not await hold(con, attachments, embeds):
            raise err(409, "Um dos arquivos não existe mais. Envie de novo.")
        await persist_message(
            con, mid, channel_id, author_id, content, kind=kind, attachments=attachments, reply_to=reply_to, private=private,
            embeds=embeds, forward_text=forward_text, forward_from=forward_from,
        )
    msg = await message_by_id(mid, author_id)
    assert msg
    await emit(channel_id, author_id if private else None, "message_create", msg)
    if not private and kind == "default":
        from . import avisos_mensagem  # aqui para não dar ciclo

        avisos_mensagem.schedule(channel_id, author_id, mid)
    return msg


async def require_channel(user_id: int, channel_id: int) -> dict:
    ch = await can_access_channel(user_id, channel_id)
    if not ch:
        raise err(404, "Canal não encontrado.")
    return ch


@router.get("/channels/{channel_id}/messages")
async def list_messages(channel_id: str, before: str | None = None, limit: int = 50, me: Auth = CurrentUser) -> list[dict]:
    cid = parse_id(channel_id)
    await require_channel(me.id, cid)
    limit = max(1, min(100, limit))
    if before:
        return await fetch_messages(
            "m.channel_id = $1 AND m.id < $2 AND (m.visible_to IS NULL OR m.visible_to = $3)", cid, parse_id(before), me.id, viewer=me.id, limit=limit
        )
    return await fetch_messages("m.channel_id = $1 AND (m.visible_to IS NULL OR m.visible_to = $2)", cid, me.id, viewer=me.id, limit=limit)


class MessageIn(BaseModel):
    content: str = ""
    reply_to: str | None = None
    attachment_ids: list[str] = []
    # figurinha da sua coleção
    sticker_id: str | None = None
    # GIF escolhido na busca (só links do GIPHY)
    gif: dict | None = None


@router.post("/channels/{channel_id}/messages")
async def create_message(channel_id: str, body: MessageIn, me: Auth = CurrentUser) -> dict:
    cid = parse_id(channel_id)
    ch = await require_channel(me.id, cid)
    if not ch.get("can_send", True):
        raise err(403, "Só alguns cargos podem escrever neste canal.")
    content = body.content.strip()
    if len(content) > MAX_LEN:
        raise err(400, f"Mensagem longa demais (máximo {MAX_LEN} caracteres).")
    if re.match(r"^/votar(\s|$)", content, re.I) and ch["type"] in ("text", "dm"):
        from .chat_extra import clean_options, start_poll  # import tardio: evita ciclo

        parts = [p.strip() for p in content[6:].split("|")]
        options = clean_options(parts[1:])
        if not parts[0] or len(options) < 2:
            raise err(400, "Use assim: /votar pergunta | opção 1 | opção 2 (até 10 opções).")
        from ..moderacao import check_text, slow_gate

        await check_text(ch, me.id, content)
        await slow_gate(ch, me.id)
        return await start_poll(cid, me.id, parts[0][:200], options[:10])
    attachments: list[dict] = []
    clips: list[int] = []
    if body.attachment_ids:
        ids = [parse_id(a) for a in body.attachment_ids[:MAX_ATTACHMENTS]]
        rows = await pool().fetch(
            "SELECT id, name, mime, size, width, height, animated, clip FROM files WHERE id = ANY($1::bigint[]) AND owner_id = $2 AND kind = 'attachment'",
            ids, me.id,
        )
        by_id = {r["id"]: r for r in rows}
        if len(by_id) != len(set(ids)):
            raise err(409, "Um dos arquivos não existe mais. Envie de novo.")
        clips = [r["id"] for r in rows if r["clip"]]
        for i in ids:
            r = by_id.get(i)
            if r:
                attachments.append(
                    {"id": sid(r["id"]), "url": file_url(r["id"]), "name": r["name"], "mime": r["mime"], "size": r["size"],
                     "width": r["width"], "height": r["height"], "animated": r["animated"]}
                )
    if body.sticker_id:
        r = await pool().fetchrow(
            """SELECT f.id, f.name, f.mime, f.size, f.width, f.height, f.animated, s.sound_file_id
               FROM stickers s JOIN files f ON f.id = s.file_id
               WHERE s.id = $1 AND s.user_id = $2""",
            parse_id(body.sticker_id), me.id,
        )
        if not r:
            raise err(404, "Figurinha não encontrada.")
        clips = []
        attachments = [
            {"id": sid(r["id"]), "url": file_url(r["id"]), "name": r["name"], "mime": r["mime"], "size": r["size"],
             "width": r["width"], "height": r["height"], "animated": r["animated"], "sticker": True}
        ]
        if r["sound_file_id"]:
            attachments[0]["sound"] = {"id": sid(r["sound_file_id"]), "url": file_url(r["sound_file_id"])}
    elif body.gif:
        from .extras2 import GIF_URL  # aqui para não dar ciclo

        url = str(body.gif.get("url") or "")
        if not GIF_URL.match(url):
            raise err(400, "GIF inválido.")
        w, h = body.gif.get("width"), body.gif.get("height")
        clips = []
        attachments = [
            {"url": url, "name": str(body.gif.get("title") or "GIF")[:80], "mime": "image/gif", "size": 0,
             "width": int(w) if isinstance(w, (int, float)) else None, "height": int(h) if isinstance(h, (int, float)) else None,
             "animated": True, "gif": True}
        ]
    if not content and not attachments:
        raise err(400, "Mensagem vazia.")
    reply = None
    if body.reply_to:
        reply = parse_id(body.reply_to)
        if not await pool().fetchval("SELECT 1 FROM messages WHERE id = $1 AND channel_id = $2 AND visible_to IS NULL", reply, cid):
            reply = None
    from .comandos import is_private_command, run_command  # aqui para não dar ciclo
    from .bots import on_message
    from ..moderacao import check_send, slow_free, slow_gate

    await check_send(ch, me.id, content)  # castigo, nível de verificação e AutoMod (só canal de servidor)

    private = ch["type"] in ("text", "dm") and is_private_command(content)
    turn = None if private else await slow_gate(ch, me.id)
    try:
        msg = await post_message(cid, me.id, content, attachments=attachments, reply_to=None if private else reply, private=private, clips=clips)
    except HTTPException:
        slow_free(ch, me.id, turn)  # recusada na hora de gravar: não gasta a vez no modo lento
        raise
    if content.startswith("/") and ch["type"] in ("text", "dm"):
        _spawn(run_command(ch, me.id, content, msg["id"]))
    elif ch["type"] == "text" and ch.get("server_id") is not None and content:
        _spawn(on_message(ch, me.id, content, int(msg["id"])))
    if not private and ch["type"] == "text":
        from .discord import on_app_message  # ponte: manda para o canal ligado do Discord

        on_app_message(cid, msg)
    if not private and not content.startswith("/"):
        from .. import previa

        previa.schedule(int(msg["id"]), ch, me.id, content)
    return msg


def _spawn(coro: Any) -> None:
    task = asyncio.create_task(coro)
    _command_tasks.add(task)
    task.add_done_callback(_command_tasks.discard)


_command_tasks: set[asyncio.Task] = set()


class EditIn(BaseModel):
    content: str


MAX_REACTION_KINDS = 20  # o mesmo teto do Discord


async def _own_message(mid: int, user_id: int) -> Any:
    row = await pool().fetchrow("SELECT id, channel_id, author_id, visible_to FROM messages WHERE id = $1", mid)
    if not row or not await can_access_channel(user_id, row["channel_id"]) or (row["visible_to"] is not None and row["visible_to"] != user_id):
        raise err(404, "Mensagem não encontrada.")
    return row


@router.patch("/messages/{message_id}")
async def edit_message(message_id: str, body: EditIn, me: Auth = CurrentUser) -> dict:
    mid = parse_id(message_id)
    row = await _own_message(mid, me.id)
    if row["author_id"] != me.id:
        raise err(403, "Você só pode editar as suas mensagens.")
    content = body.content.strip()
    if not content or len(content) > MAX_LEN:
        raise err(400, "Mensagem vazia ou longa demais.")
    if row["visible_to"] is None:
        from ..moderacao import check_text  # editar não é atalho para fugir do castigo, do AutoMod ou do filtro

        ch = await require_channel(me.id, row["channel_id"])
        await check_text(ch, me.id, content)
    from .. import previa

    # ler e gravar com a linha presa: uma prévia (ou outra edição) que entrasse no meio deixaria a imagem dela sem dono
    async with pool().acquire() as con, con.transaction():
        old = await con.fetchrow("SELECT content, embeds, forward_text FROM messages WHERE id = $1 FOR UPDATE", mid)
        if not old:
            raise err(404, "Mensagem não encontrada.")
        relink = row["visible_to"] is None and previa.links(old["content"]) != previa.links(content)
        # trocou o link: a prévia antiga sai na hora (os cartões de uma encaminhada não são prévia do comentário)
        await con.execute(
            "UPDATE messages SET content = $1, edited_at = now(), embeds = CASE WHEN $3 AND forward_text IS NULL THEN '[]'::jsonb ELSE embeds END WHERE id = $2",
            content, mid, relink,
        )
    if relink:
        if old["forward_text"] is None:
            await previa.forget(old["embeds"])
        previa.schedule(mid, ch, me.id, content)
    msg = await message_by_id(mid, me.id)
    await emit(row["channel_id"], row["visible_to"], "message_update", msg)
    return msg  # type: ignore[return-value]


@router.delete("/messages/{message_id}")
async def delete_message(message_id: str, me: Auth = CurrentUser) -> dict:
    mid = parse_id(message_id)
    row = await _own_message(mid, me.id)
    if row["author_id"] != me.id and row["visible_to"] != me.id:
        server_id = await pool().fetchval("SELECT server_id FROM channels WHERE id = $1", row["channel_id"])
        role = await pool().fetchval("SELECT role FROM members WHERE server_id = $1 AND user_id = $2", server_id, me.id) if server_id else None
        if role not in ("admin", "owner"):
            raise err(403, "Você só pode apagar as suas mensagens.")
    from .. import previa
    from .discord import discord_copy, drop_copy

    copy = await discord_copy(mid)
    embeds = await pool().fetchval("DELETE FROM messages WHERE id = $1 RETURNING embeds", mid)
    drop_copy(row["channel_id"], copy)
    await previa.forget(embeds)
    await emit(row["channel_id"], row["visible_to"], "message_delete", {"id": sid(mid), "channel_id": sid(row["channel_id"])})
    return {"ok": True}


async def _reaction_event(mid: int, channel_id: int, visible_to: int | None) -> None:
    rows = await pool().fetch(
        "SELECT emoji, user_id FROM reactions WHERE message_id = $1 ORDER BY ctid", mid
    )
    grouped: dict[str, list[str]] = {}
    for r in rows:
        grouped.setdefault(r["emoji"], []).append(sid(r["user_id"]))  # type: ignore[arg-type]
    await emit(
        channel_id,
        visible_to,
        "reactions",
        {"message_id": sid(mid), "channel_id": sid(channel_id), "reactions": [{"emoji": e, "users": u} for e, u in grouped.items()]},
    )


@router.put("/messages/{message_id}/reactions/{emoji}")
async def add_reaction(message_id: str, emoji: str, me: Auth = CurrentUser) -> dict:
    mid = parse_id(message_id)
    row = await _own_message(mid, me.id)
    emoji = emoji.strip()[:64]
    if not emoji:
        raise err(400, "Emoji inválido.")
    from ..moderacao import check_send

    await check_send(await require_channel(me.id, row["channel_id"]), me.id, "", count=False)  # de castigo também não reage
    kinds = await pool().fetch("SELECT DISTINCT emoji FROM reactions WHERE message_id = $1", mid)
    if len(kinds) >= MAX_REACTION_KINDS and emoji not in {k["emoji"] for k in kinds}:
        raise err(400, f"Essa mensagem já tem {MAX_REACTION_KINDS} reações diferentes.")
    await pool().execute("INSERT INTO reactions (message_id, user_id, emoji) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", mid, me.id, emoji)
    await _reaction_event(mid, row["channel_id"], row["visible_to"])
    from .extras import check_hall  # importado aqui para não dar ciclo

    await check_hall(mid, row["channel_id"])
    return {"ok": True}


@router.delete("/messages/{message_id}/reactions/{emoji}")
async def remove_reaction(message_id: str, emoji: str, me: Auth = CurrentUser) -> dict:
    mid = parse_id(message_id)
    row = await _own_message(mid, me.id)
    await pool().execute("DELETE FROM reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3", mid, me.id, emoji)
    await _reaction_event(mid, row["channel_id"], row["visible_to"])
    return {"ok": True}


class ReadIn(BaseModel):
    message_id: str


@router.post("/channels/{channel_id}/read")
async def mark_read(channel_id: str, body: ReadIn, me: Auth = CurrentUser) -> dict:
    cid = parse_id(channel_id)
    await require_channel(me.id, cid)
    await pool().execute(
        """INSERT INTO read_states (user_id, channel_id, last_read_id) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, channel_id) DO UPDATE SET last_read_id = GREATEST(read_states.last_read_id, EXCLUDED.last_read_id)""",
        me.id, cid, parse_id(body.message_id),
    )
    return {"ok": True}


async def expire_loop() -> None:
    """Apaga as mensagens só suas que passaram das 12 horas."""
    while True:
        try:
            rows = await pool().fetch(
                "DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at < now() RETURNING id, channel_id, visible_to"
            )
            for r in rows:
                await emit(r["channel_id"], r["visible_to"], "message_delete", {"id": sid(r["id"]), "channel_id": sid(r["channel_id"])})
        except asyncio.CancelledError:
            raise
        except Exception:
            pass
        await asyncio.sleep(300)
