"""Mensagem no celular com o app fechado: conversa direta e menção (@nome ou @todos), por Web Push.

- Espera uns segundos antes de mandar: quem já está lendo a conversa em outro aparelho não faz o celular tocar,
  e várias mensagens seguidas da mesma pessoa viram um aviso só.
- Tudo é conferido de novo na hora de mandar: a mensagem ainda existe, a pessoa ainda vê o canal e ainda não leu.
- Cada aparelho escolhe se recebe, o que está em silêncio (com hora para acabar) e se o texto aparece.
  Com o texto escondido, ele nem sai do servidor.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any

from ..core import fetch_user, pool, sid, user_out
from ..realtime import hub
from .. import webpush
from .avisos_call import _CLOSED, _deliver, _open_now, face, mute_button, muted_sql, recipients

log = logging.getLogger("cdg.avisos")

SETTLE = 4.0  # tempo para o aparelho aberto marcar como lida e para juntar as mensagens seguidas
TEXT_MAX = 140
TTL = 12 * 3600  # celular sem internet: a mensagem ainda vale quando ele voltar (o de call não)
_waiting: dict[tuple[int, int], list[int]] = {}
_tasks: set[asyncio.Task] = set()

_NAME = re.compile(r"(?<![\w@])@([a-z0-9_.]{2,32})", re.I)


def mentioned(content: str) -> tuple[set[str], bool]:
    """(nomes de usuário citados, chamou todo mundo). O ponto final da frase não faz parte do nome."""
    names = {n.lower() for n in _NAME.findall(content)}
    names |= {n.rstrip(".") for n in names}
    return names - {"todos", "everyone"}, bool(names & {"todos", "everyone"})


def preview(content: str, attachments: Any) -> str:
    """O começo do texto, sem marcação e sem entregar spoiler."""
    text = re.sub(r"\|\|.*?\|\|", "▇▇▇", content, flags=re.S)
    text = re.sub(r"<(?:a|e)?:(\w{2,32}):\d{1,25}>", r":\1:", text)
    text = re.sub(r"```(?:\w+\n)?|\*\*|~~|__|`", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > TEXT_MAX:
        text = text[:TEXT_MAX].rstrip() + "…"
    if text:
        return text
    items = json.loads(attachments) if isinstance(attachments, str) else (attachments or [])
    first = items[0] if items else {}
    if first.get("sticker"):
        return "Mandou uma figurinha"
    if first.get("gif"):
        return "Mandou um GIF"
    return "📎 Mandou um anexo" if items else "Mensagem nova"


def schedule(channel_id: int, author_id: int, message_id: int) -> None:
    """Chamado depois de gravar a mensagem. Não atrasa quem mandou."""
    if not webpush.public_key():
        return
    key = (channel_id, author_id)
    if key in _waiting:  # já tem um aviso esperando: esta mensagem entra nele
        _waiting[key].append(message_id)
        return
    _waiting[key] = [message_id]

    async def run() -> None:
        try:
            await asyncio.sleep(SETTLE)
        finally:
            ids = _waiting.pop(key, [])
        try:
            await push_messages(channel_id, author_id, ids)
        except Exception:  # noqa: BLE001 — aviso nunca derruba o chat
            log.exception("aviso de mensagem falhou")

    t = asyncio.create_task(run())
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


async def push_messages(channel_id: int, author_id: int, ids: list[int]) -> int:
    """Manda um aviso por pessoa (o da última mensagem que interessa a ela). Devolve quantos aparelhos foram chamados."""
    rows = await pool().fetch(
        """SELECT id, content, attachments, forward_text FROM messages
           WHERE id = ANY($1::bigint[]) AND channel_id = $2 AND author_id = $3 AND visible_to IS NULL AND kind = 'default' ORDER BY id""",
        ids, channel_id, author_id,
    )
    if not rows:
        return 0
    ch = await pool().fetchrow("SELECT id, server_id, type FROM channels WHERE id = $1", channel_id)
    if not ch:
        return 0
    # quem recebe o aviso de cada mensagem: a última vence
    target: dict[int, Any] = {}
    if ch["type"] == "dm":
        where, url = "", f"/app/dm/{channel_id}"
        people = [r["user_id"] for r in await pool().fetch("SELECT user_id FROM dm_participants WHERE channel_id = $1 AND user_id <> $2", channel_id, author_id)]
        target = {u: rows[-1] for u in people}
        name = await pool().fetchval("SELECT display_name FROM users WHERE id = $1", author_id)
    else:
        found = [(r, *mentioned(r["content"])) for r in rows]
        if not any(names or all_ for _, names, all_ in found):
            return 0
        info, people = await recipients(channel_id, author_id, inside=True)  # só quem vê o canal
        if not info or not people:
            return 0
        where, url = f"#{info['name']}", f"/app/s/{ch['server_id']}/{channel_id}"
        by_name = {r["username"].lower(): r["id"] for r in await pool().fetch("SELECT id, username FROM users WHERE id = ANY($1::bigint[])", people)}
        for r, names, all_ in found:
            for u in people if all_ else [by_name[n] for n in names if n in by_name]:
                target[u] = r
        name = await pool().fetchval(
            """SELECT COALESCE(NULLIF(m.nickname, ''), u.display_name) FROM users u
               LEFT JOIN members m ON m.user_id = u.id AND m.server_id = $2 WHERE u.id = $1""",
            author_id, ch["server_id"],
        )
    # jogando em tela cheia (não perturbe automático) também fica quieto
    uids = [u for u in target if hub.auto_status.get(u) != "dnd"]
    if not uids or not name:
        return 0
    read = {
        r["user_id"]: r["last_read_id"]
        for r in await pool().fetch("SELECT user_id, last_read_id FROM read_states WHERE channel_id = $1 AND user_id = ANY($2::bigint[])", channel_id, uids)
    }
    uids = [u for u in uids if (read.get(u) or 0) < target[u]["id"]]
    if not uids:
        return 0
    kind = "messages" if ch["type"] == "dm" else "mentions"
    subs = await pool().fetch(
        f"""SELECT p.user_id, p.endpoint, p.p256dh, p.auth, p.hide_text FROM push_subscriptions p JOIN users u ON u.id = p.user_id
           WHERE p.user_id = ANY($1::bigint[]) AND p.{kind} AND u.status <> 'dnd' AND {_CLOSED}
             AND NOT {muted_sql('muted_servers', 3)} AND NOT {muted_sql('muted_channels', 4)}""",
        uids, _open_now(), int(ch["server_id"] or 0), channel_id,
    )
    author = await fetch_user(author_id) if subs else None
    if not author:
        return 0
    who = {**face(user_out(author)), "name": name}
    groups: dict[bytes, list[Any]] = {}
    for s in subs:
        m = target[s["user_id"]]
        text = "Mensagem nova" if s["hide_text"] else preview(m["content"] or m["forward_text"] or "", m["attachments"])
        payload = {
            "title": name if not where else f"{name} em {where}",
            "body": text,
            "tag": f"msg-{sid(channel_id)}",
            "url": url,
            "from": who,
            "mute": mute_button(channel_id, "canal" if where else "conversa"),
        }
        groups.setdefault(json.dumps(payload).encode(), []).append(s)
    for payload, group in groups.items():
        await _deliver(group, payload, TTL)
    return len(subs)
