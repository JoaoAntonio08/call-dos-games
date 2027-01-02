"""Extras do chat de texto: mensagens fixadas, busca, votação ao vivo e mensagem agendada."""

from __future__ import annotations

import asyncio
import json
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..core import Auth, CurrentUser, err, new_id, parse_id, pool, sid
from ..moderacao import check_text, slow_free, slow_gate, slow_take
from ..perms import member as perms_member
from . import avisos_mensagem
from .messages import MAX_LEN, emit, fetch_messages, message_by_id, persist_message, post_message, require_channel

log = logging.getLogger("chat_extra")
router = APIRouter()

MAX_PINS = 50
SEARCH_LIMIT = 25
MAX_OPTIONS = 10
MAX_SCHEDULED = 20
SCHEDULE_MAX_DAYS = 30
URL_RE = r"https?://"


async def _can_pin(user_id: int, ch: dict) -> bool:
    """Em servidor: quem pode fixar (cargo com "fixar", ou admin). Em conversa direta: os dois."""
    if ch.get("server_id") is None:
        return True
    who = await perms_member(int(ch["server_id"]), user_id)
    return bool(who and who.can("fixar"))


async def _message_in_channel(mid: int, user_id: int) -> tuple[Any, dict]:
    row = await pool().fetchrow("SELECT id, channel_id, author_id, visible_to, kind FROM messages WHERE id = $1", mid)
    if not row or row["visible_to"] is not None:
        raise err(404, "Mensagem não encontrada.")
    ch = await require_channel(user_id, row["channel_id"])
    return row, ch


# ------------------------------------------------------------------ fixadas
@router.put("/messages/{message_id}/pin")
async def pin_message(message_id: str, me: Auth = CurrentUser) -> dict:
    mid = parse_id(message_id)
    row, ch = await _message_in_channel(mid, me.id)
    if not await _can_pin(me.id, ch):
        raise err(403, "Você não pode fixar mensagens aqui.")
    n = await pool().fetchval("SELECT count(*) FROM messages WHERE channel_id = $1 AND pinned_at IS NOT NULL", row["channel_id"])
    if n >= MAX_PINS:
        raise err(400, f"O mural já tem {MAX_PINS} mensagens. Desafixe alguma antes.")
    await pool().execute("UPDATE messages SET pinned_at = COALESCE(pinned_at, now()), pinned_by = $2 WHERE id = $1", mid, me.id)
    return await _changed(mid, me.id, row["channel_id"])


@router.delete("/messages/{message_id}/pin")
async def unpin_message(message_id: str, me: Auth = CurrentUser) -> dict:
    mid = parse_id(message_id)
    row, ch = await _message_in_channel(mid, me.id)
    if not await _can_pin(me.id, ch):
        raise err(403, "Você não pode desafixar mensagens aqui.")
    await pool().execute("UPDATE messages SET pinned_at = NULL, pinned_by = NULL WHERE id = $1", mid)
    return await _changed(mid, me.id, row["channel_id"])


async def _changed(mid: int, viewer: int, channel_id: int) -> dict:
    msg = await message_by_id(mid, viewer)
    assert msg
    await emit(channel_id, None, "message_update", msg)
    return msg


@router.get("/channels/{channel_id}/pins")
async def list_pins(channel_id: str, me: Auth = CurrentUser) -> list[dict]:
    cid = parse_id(channel_id)
    await require_channel(me.id, cid)
    rows = await fetch_messages("m.channel_id = $1 AND m.pinned_at IS NOT NULL AND m.visible_to IS NULL", cid, viewer=me.id, limit=MAX_PINS)
    return rows


# ------------------------------------------------------------------ busca
@router.get("/channels/{channel_id}/search")
async def search_messages(
    channel_id: str,
    q: str = "",
    author: str | None = None,
    has: str | None = None,
    after: str | None = None,
    before: str | None = None,
    me: Auth = CurrentUser,
) -> list[dict]:
    """Busca no canal: texto, de quem, o que tem (link, imagem, arquivo, áudio) e entre quais datas (AAAA-MM-DD)."""
    cid = parse_id(channel_id)
    await require_channel(me.id, cid)
    where = ["m.channel_id = $1", "(m.visible_to IS NULL OR m.visible_to = $2)", "m.kind IN ('default', 'poll')"]
    args: list[Any] = [cid, me.id]

    def arg(v: Any) -> str:
        args.append(v)
        return f"${len(args)}"

    words = [w for w in re.split(r"\s+", q.strip()[:100]) if w][:6]
    for w in words:
        like = "%" + w.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        at = arg(like)
        where.append(f"(m.content ILIKE {at} OR m.forward_text ILIKE {at})")
    if author:
        where.append(f"m.author_id = {arg(parse_id(author))}")
    if has == "link":
        at = arg(URL_RE)
        where.append(f"(m.content ~* {at} OR m.forward_text ~* {at})")
    elif has == "imagem":
        where.append("EXISTS (SELECT 1 FROM jsonb_array_elements(m.attachments) a WHERE a->>'mime' LIKE 'image/%' AND NOT COALESCE((a->>'sticker')::boolean, false))")
    elif has == "audio":
        where.append("EXISTS (SELECT 1 FROM jsonb_array_elements(m.attachments) a WHERE a->>'mime' LIKE 'audio/%')")
    elif has == "arquivo":
        where.append("jsonb_array_length(m.attachments) > 0")
    for value, op in ((after, ">="), (before, "<")):
        if value:
            try:
                day = datetime.strptime(value[:10], "%Y-%m-%d").replace(tzinfo=timezone(timedelta(hours=-3)))
            except ValueError:
                raise err(400, "Data inválida (use AAAA-MM-DD).") from None
            if op == "<":
                day += timedelta(days=1)  # "até o dia X" inclui o dia X inteiro
            where.append(f"m.created_at {op} {arg(day)}")
    if not words and not author and not has and not after and not before:
        return []
    return await fetch_messages(" AND ".join(where), *args, viewer=me.id, limit=SEARCH_LIMIT)


# ------------------------------------------------------------------ votação
async def polls_for(ids: list[int]) -> dict[int, dict]:
    """Votação de cada mensagem, com quem votou em cada opção (todo mundo vê, como no Discord)."""
    if not ids:
        return {}
    rows = await pool().fetch("SELECT message_id, question, options, multi, closes_at FROM polls WHERE message_id = ANY($1::bigint[])", ids)
    votes = await pool().fetch("SELECT message_id, user_id, option FROM poll_votes WHERE message_id = ANY($1::bigint[]) ORDER BY ctid", ids)
    by: dict[int, dict[int, list[str]]] = {}
    for v in votes:
        by.setdefault(v["message_id"], {}).setdefault(v["option"], []).append(sid(v["user_id"]))  # type: ignore[arg-type]
    now = datetime.now(timezone.utc)
    out: dict[int, dict] = {}
    for r in rows:
        opts = json.loads(r["options"]) if isinstance(r["options"], str) else r["options"]
        voters = by.get(r["message_id"], {})
        out[r["message_id"]] = {
            "question": r["question"],
            "options": [{"text": t, "voters": voters.get(i, [])} for i, t in enumerate(opts)],
            "multi": r["multi"],
            "closes_at": r["closes_at"].isoformat() if r["closes_at"] else None,
            "closed": bool(r["closes_at"] and r["closes_at"] <= now),
        }
    return out


class PollIn(BaseModel):
    question: str = Field(min_length=1, max_length=200)
    options: list[str] = Field(min_length=2, max_length=MAX_OPTIONS)
    multi: bool = False
    minutes: int | None = Field(default=None, ge=1, le=7 * 24 * 60)


def clean_options(options: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for o in options:
        t = re.sub(r"\s+", " ", o).strip()[:80]
        if t and t.lower() not in seen:
            seen.add(t.lower())
            out.append(t)
    return out


@router.post("/channels/{channel_id}/polls")
async def create_poll(channel_id: str, body: PollIn, me: Auth = CurrentUser) -> dict:
    cid = parse_id(channel_id)
    ch = await require_channel(me.id, cid)
    if ch["type"] not in ("text", "dm"):
        raise err(400, "Votação só em canal de texto.")
    if not ch.get("can_send", True):
        raise err(403, "Só alguns cargos podem escrever neste canal.")
    question = re.sub(r"\s+", " ", body.question).strip()
    options = clean_options(body.options)
    if not question or len(options) < 2:
        raise err(400, "A votação precisa de uma pergunta e de pelo menos 2 opções diferentes.")
    await check_text(ch, me.id, "\n".join([question, *options]))
    await slow_gate(ch, me.id)
    return await start_poll(cid, me.id, question, options, body.multi, body.minutes)


async def start_poll(cid: int, author_id: int, question: str, options: list[str], multi: bool = False, minutes: int | None = None) -> dict:
    closes = datetime.now(timezone.utc) + timedelta(minutes=minutes) if minutes else None
    # a votação nasce junto com a mensagem: quem recebe o "message_create" já vê as opções
    mid = new_id()
    async with pool().acquire() as con, con.transaction():
        await con.execute(
            """INSERT INTO messages (id, channel_id, author_id, content, kind) VALUES ($1, $2, $3, $4, 'poll')""",
            mid, cid, author_id, question,
        )
        await con.execute("INSERT INTO polls (message_id, question, options, multi, closes_at) VALUES ($1, $2, $3, $4, $5)", mid, question, json.dumps(options), multi, closes)
        await con.execute("UPDATE channels SET last_message_id = $1 WHERE id = $2", mid, cid)
    msg = await message_by_id(mid, author_id)
    assert msg
    await emit(cid, None, "message_create", msg)
    return msg


class VoteIn(BaseModel):
    options: list[int] = Field(max_length=MAX_OPTIONS)


@router.put("/messages/{message_id}/vote")
async def vote(message_id: str, body: VoteIn, me: Auth = CurrentUser) -> dict:
    """Troca o voto de quem votou (lista vazia tira o voto)."""
    mid = parse_id(message_id)
    row, _ = await _message_in_channel(mid, me.id)
    poll = await pool().fetchrow("SELECT options, multi, closes_at FROM polls WHERE message_id = $1", mid)
    if not poll:
        raise err(404, "Essa mensagem não é uma votação.")
    if poll["closes_at"] and poll["closes_at"] <= datetime.now(timezone.utc):
        raise err(400, "Essa votação já encerrou.")
    n = len(json.loads(poll["options"]) if isinstance(poll["options"], str) else poll["options"])
    picks = sorted({i for i in body.options if 0 <= i < n})
    if not poll["multi"] and len(picks) > 1:
        raise err(400, "Nesta votação é um voto só.")
    async with pool().acquire() as con, con.transaction():
        await con.execute("DELETE FROM poll_votes WHERE message_id = $1 AND user_id = $2", mid, me.id)
        for i in picks:
            await con.execute("INSERT INTO poll_votes (message_id, user_id, option) VALUES ($1, $2, $3)", mid, me.id, i)
    return await _changed(mid, me.id, row["channel_id"])


@router.post("/messages/{message_id}/poll/close")
async def close_poll(message_id: str, me: Auth = CurrentUser) -> dict:
    mid = parse_id(message_id)
    row, ch = await _message_in_channel(mid, me.id)
    if row["author_id"] != me.id and not await _can_pin(me.id, ch):
        raise err(403, "Só quem criou a votação pode encerrar.")
    await pool().execute("UPDATE polls SET closes_at = now() WHERE message_id = $1 AND (closes_at IS NULL OR closes_at > now())", mid)
    return await _changed(mid, me.id, row["channel_id"])


# ------------------------------------------------------------------ mensagem agendada
class ScheduleIn(BaseModel):
    content: str = Field(min_length=1, max_length=MAX_LEN)
    send_at: datetime


def _scheduled_out(r: Any) -> dict:
    return {"id": sid(r["id"]), "channel_id": sid(r["channel_id"]), "content": r["content"], "send_at": r["send_at"].isoformat()}


@router.post("/channels/{channel_id}/scheduled")
async def schedule_message(channel_id: str, body: ScheduleIn, me: Auth = CurrentUser) -> dict:
    cid = parse_id(channel_id)
    ch = await require_channel(me.id, cid)
    if ch["type"] not in ("text", "dm") or not ch.get("can_send", True):
        raise err(403, "Você não pode escrever neste canal.")
    when = body.send_at if body.send_at.tzinfo else body.send_at.replace(tzinfo=timezone.utc)
    now = datetime.now(timezone.utc)
    if when < now + timedelta(seconds=50):
        raise err(400, "Escolha um horário daqui a pelo menos 1 minuto.")
    if when > now + timedelta(days=SCHEDULE_MAX_DAYS):
        raise err(400, f"Dá para agendar até {SCHEDULE_MAX_DAYS} dias para frente.")
    content = body.content.strip()
    if content.startswith("/"):
        raise err(400, "Comandos não podem ser agendados.")
    await check_text(ch, me.id, content)
    if await pool().fetchval("SELECT count(*) FROM scheduled_messages WHERE author_id = $1", me.id) >= MAX_SCHEDULED:
        raise err(400, f"Você já tem {MAX_SCHEDULED} mensagens agendadas.")
    row = await pool().fetchrow(
        "INSERT INTO scheduled_messages (id, channel_id, author_id, content, send_at) VALUES ($1, $2, $3, $4, $5) RETURNING *",
        new_id(), cid, me.id, content, when,
    )
    return _scheduled_out(row)


@router.get("/channels/{channel_id}/scheduled")
async def my_scheduled(channel_id: str, me: Auth = CurrentUser) -> list[dict]:
    cid = parse_id(channel_id)
    rows = await pool().fetch("SELECT * FROM scheduled_messages WHERE author_id = $1 AND channel_id = $2 ORDER BY send_at", me.id, cid)
    return [_scheduled_out(r) for r in rows]


@router.delete("/scheduled/{scheduled_id}")
async def cancel_scheduled(scheduled_id: str, me: Auth = CurrentUser) -> dict:
    gone = await pool().fetchval("DELETE FROM scheduled_messages WHERE id = $1 AND author_id = $2 RETURNING true", parse_id(scheduled_id), me.id)
    if not gone:
        raise err(404, "Agendamento não encontrado.")
    return {"ok": True}


async def _deliver_scheduled(row: Any) -> bool:
    """Grava a mensagem e tira a agendada da fila na mesma transação: ou as duas coisas, ou nenhuma.
    False = recusada de vez (sem acesso, castigo, AutoMod), cancelada nesse meio-tempo ou à espera do modo lento."""
    mid = new_id()
    try:
        ch = await require_channel(row["author_id"], row["channel_id"])
        allowed = ch.get("can_send", True)
        if allowed:
            # confere de novo na hora de sair: a pessoa pode ter levado castigo ou a regra pode ter mudado
            await check_text(ch, row["author_id"], row["content"])
    except HTTPException as e:
        if e.status_code >= 500:
            raise
        allowed = False
    turn = None
    if allowed:
        # o modo lento vale na hora de sair: várias agendadas para o mesmo minuto saem uma por vez
        left, turn = await slow_take(ch, row["author_id"])
        if left > 0:
            await pool().execute(
                "UPDATE scheduled_messages SET tries = GREATEST(tries - 1, 0), retry_at = now() + $2 * interval '1 second' WHERE id = $1", row["id"], float(left),
            )
            return False
    saved = False
    try:
        async with pool().acquire() as con, con.transaction():
            gone = await con.fetchval("DELETE FROM scheduled_messages WHERE id = $1 RETURNING id", row["id"])
            if gone is None or not allowed:
                return False
            await persist_message(con, mid, row["channel_id"], row["author_id"], row["content"])
        saved = True
    finally:
        if allowed and not saved:
            slow_free(ch, row["author_id"], turn)
    try:
        msg = await message_by_id(mid, row["author_id"])
        if msg:
            await emit(row["channel_id"], None, "message_create", msg)
            avisos_mensagem.schedule(row["channel_id"], row["author_id"], mid)
    except Exception as e:  # noqa: BLE001 — já está gravada: aparece ao abrir o canal, e repetir duplicaria
        log.warning("agendada gravada, mas o aviso ao vivo falhou (%s)", type(e).__name__)
    return True


async def send_due() -> int:
    """Manda as agendadas que venceram. Recusa definitiva descarta; falha passageira adia e tenta de novo."""
    sent = 0
    while True:
        # a próxima tentativa já fica marcada: se o processo cair no meio, a mensagem continua na fila
        row = await pool().fetchrow(
            """UPDATE scheduled_messages SET tries = tries + 1, retry_at = now() + LEAST(30 * power(2, LEAST(tries, 10)), 3600) * interval '1 second'
               WHERE id = (SELECT id FROM scheduled_messages WHERE send_at <= now() AND (retry_at IS NULL OR retry_at <= now())
                           ORDER BY send_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *"""
        )
        if not row:
            return sent
        try:
            sent += await _deliver_scheduled(row)
        except Exception as e:  # noqa: BLE001
            log.warning("agendada adiada, tentativa %s (%s)", row["tries"], type(e).__name__)


async def scheduled_loop() -> None:
    while True:
        await asyncio.sleep(15)
        try:
            await send_due()
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            log.warning("agendadas: falhou (%s)", type(e).__name__)
