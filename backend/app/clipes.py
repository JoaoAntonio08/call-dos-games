"""O passe do clipe: garante no servidor que o clipe só é publicado com a mesma turma e o mesmo acordo de quando foi pedido.

Cada pedido de clipe recebe um passe, preso à pessoa, à call e à versão do acordo (quem está na call, quem aceitou o
clipe de risada e quem está do lado do Discord). O arquivo sobe com o passe, e a mensagem só é gravada se ele ainda
valer. A conferência e a gravação acontecem com a trava da call presa, e é essa mesma trava que entrar, sair ou mudar de
ideia espera: ou a mudança veio antes e o clipe é recusado, ou ela veio depois de ele já estar publicado.

Fica na memória, como as calls (a API roda com um processo só). Reiniciou: os passes somem, e os clipes pendentes são recusados.
"""

from __future__ import annotations

import asyncio
import secrets
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any, AsyncIterator

from fastapi import APIRouter
from pydantic import BaseModel, Field

from .core import Auth, CurrentUser, err, parse_id, pool, sid
from .realtime import Hub, hub

router = APIRouter()
TTL = 15 * 60  # dá para subir um clipe grande numa internet lenta
PER_USER = 3
GATE_TIMEOUT = 10
CHANGED = "A call mudou enquanto o clipe era salvo, então ele foi descartado."


@dataclass
class Pass:
    user: int
    cid: int
    server_id: int | None
    turn: int
    key: str
    laugh: bool
    expires: float
    hub: Hub
    file_id: int | None = None

    def valid(self) -> bool:
        from .minigames import laugh_allowed  # noqa: PLC0415 — aqui para não dar ciclo

        return (
            time.monotonic() < self.expires
            and self.hub.user_voice.get(self.user) == self.cid
            and self.hub.clip_turn.get(self.cid, 0) == self.turn
            and consent_key(self.hub, self.cid) == self.key
            and (not self.laugh or laugh_allowed(self.cid))
        )


_passes: dict[str, Pass] = {}


def consent_key(h: Hub, cid: int) -> str:
    """Igual ao clipConsentKey de lib/clipe-acordo.ts: o app compara com o do buffer dele."""
    from .routes.discord import discord_voice_snapshot  # noqa: PLC0415

    here = sorted(f"{uid}:{1 if st.get('laugh') else 0}" for uid, st in h.voice.get(cid, {}).items())
    bridge = sorted(str(m["id"]) for m in discord_voice_snapshot([cid]).get(sid(cid)) or [])
    return ",".join(here) + "|" + ",".join(bridge)


def issue(h: Hub, user: int, cid: int, server_id: int | None, *, laugh: bool) -> dict:
    now = time.monotonic()
    for t in [t for t, p in _passes.items() if p.expires <= now]:
        del _passes[t]
    for t in [t for t, p in _passes.items() if p.user == user][: -(PER_USER - 1)]:
        del _passes[t]
    ticket = secrets.token_urlsafe(18)
    key = consent_key(h, cid)
    _passes[ticket] = Pass(user, cid, server_id, h.clip_turn.get(cid, 0), key, laugh, now + TTL, h)
    return {"ticket": ticket, "key": key}


class ClipIn(BaseModel):
    channel_id: str = Field(max_length=30)


@router.post("/voice/clipe")
async def ask_clip(body: ClipIn, me: Auth = CurrentUser) -> dict:
    """Vai clipar: devolve o passe e como está o acordo da call agora."""
    cid = parse_id(body.channel_id)
    server_id = await pool().fetchval("SELECT server_id FROM channels WHERE id = $1", cid)
    if hub.user_voice.get(me.id) != cid:
        raise err(403, "Entre na call para clipar.")
    return issue(hub, me.id, cid, server_id, laugh=False)


def check_upload(ticket: str, user: int) -> None:
    p = _passes.get(ticket)
    if not p or p.user != user or p.file_id is not None or not p.valid():
        raise err(409, CHANGED)


def bind(ticket: str, file_id: int) -> None:
    """O passe passa a valer só para este arquivo."""
    p = _passes.get(ticket)
    if p:
        p.file_id = file_id


@asynccontextmanager
async def publishing(con: Any, file_ids: list[int], user: int, channel_id: int) -> AsyncIterator[None]:
    """Em volta da transação que grava a mensagem. Confere ao entrar e de novo no fim, logo antes do commit."""
    found = [(t, p) for t, p in _passes.items() if p.file_id in file_ids and p.user == user]
    if len(found) != len(file_ids) or len({p.cid for _, p in found}) != 1:
        raise err(409, CHANGED)
    p0 = found[0][1]
    # o clipe de uma call só vai para a própria casa (ou para a própria conversa)
    dest = await con.fetchval("SELECT server_id FROM channels WHERE id = $1", channel_id)
    if (dest is None or dest != p0.server_id) and channel_id != p0.cid:
        raise err(403, "O clipe só pode ir para o servidor da call.")

    def check() -> None:
        if not all(p.valid() for _, p in found):
            raise err(409, CHANGED)

    async with asyncio.timeout(GATE_TIMEOUT), p0.hub.clip_lock(p0.cid):
        check()
        async with con.transaction():
            yield
            # daqui saem do estado "à espera": publicado, vira anexo comum
            await con.execute("UPDATE files SET clip = false WHERE id = ANY($1::bigint[])", file_ids)
            check()
        for t, _ in found:
            _passes.pop(t, None)
