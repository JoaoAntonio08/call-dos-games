"""Avisos de call e de minijogo: "Fulano entrou em Jogando" e "Fulano começou um Stop em Jogando".

- Só avisa quando a call estava vazia (a primeira pessoa entra) e quando um minijogo começa.
- No máximo um aviso de cada tipo por call a cada 10 minutos, e nunca para quem já está nela ou não vê o canal.
- Com o app aberto, vai pelo WebSocket (o app decide se mostra, conforme os silêncios do aparelho);
  com o app fechado, vai por Web Push para quem ativou, respeitando os silêncios que o aparelho mandou.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from ..core import Auth, CurrentUser, err, fetch_user, parse_id, pool, sid, user_out
from ..realtime import hub
from .. import webpush

router = APIRouter()
log = logging.getLogger("cdg.avisos")

COOLDOWN = 600
PUSH_PARALLEL = 16  # envios ao mesmo tempo: um servidor grande não abre centenas de conexões de uma vez
_last: dict[tuple[int, str], float] = {}
_tasks: set[asyncio.Task] = set()


def _cool(cid: int, kind: str, now: float | None = None) -> bool:
    """True se pode avisar agora (e marca o horário)."""
    now = time.monotonic() if now is None else now
    if now - _last.get((cid, kind), -1e9) < COOLDOWN:
        return False
    _last[(cid, kind)] = now
    if len(_last) > 5000:
        for k in [k for k, t in _last.items() if now - t > COOLDOWN]:
            _last.pop(k, None)
    return True


async def recipients(cid: int, by: int) -> tuple[Any, list[int]]:
    """Canal (com nome do servidor) e quem pode ver o canal, tirando quem começou e quem já está na call."""
    ch = await pool().fetchrow(
        "SELECT c.id, c.name, c.server_id, c.view_roles, s.name AS server_name FROM channels c JOIN servers s ON s.id = c.server_id WHERE c.id = $1",
        cid,
    )
    if not ch:
        return None, []
    rows = await pool().fetch(
        """SELECT m.user_id, m.role, ARRAY(SELECT mr.role_id FROM member_roles mr WHERE mr.server_id = m.server_id AND mr.user_id = m.user_id) AS roles
           FROM members m WHERE m.server_id = $1""",
        ch["server_id"],
    )
    inside = set(hub.voice.get(cid, {}))
    view = set(ch["view_roles"] or [])
    out = [
        r["user_id"] for r in rows
        if r["user_id"] != by and r["user_id"] not in inside and (not view or r["role"] != "member" or view & set(r["roles"]))
    ]
    return ch, out


async def notify(kind: str, cid: int, by: int, game: str = "") -> int:
    """Manda o aviso (call aberta ou jogo começou). Devolve quantas pessoas foram avisadas."""
    if not _cool(cid, kind):
        return 0
    ch, uids = await recipients(cid, by)
    if not ch or not uids:
        return 0
    user = await fetch_user(by)
    if not user:
        return 0
    data = {
        "kind": kind,
        "server_id": sid(ch["server_id"]),
        "server_name": ch["server_name"],
        "channel_id": sid(cid),
        "channel_name": ch["name"],
        "game": game,
        "by": user_out(user),
    }
    online = [u for u in uids if hub.online(u)]
    await hub.send(online, "call_alert", data)
    away = [u for u in uids if not hub.online(u)]
    if away and webpush.public_key():
        await _push(away, data)
    return len(uids)


async def _push(uids: list[int], data: dict) -> None:
    who = data["by"]["display_name"]
    title = f"🎮 {who} começou {data['game']}" if data["kind"] == "game" else f"🔊 {who} entrou em {data['channel_name']}"
    body = f"Na call {data['channel_name']} · {data['server_name']}" if data["kind"] == "game" else f"A call abriu em {data['server_name']}. Bora?"
    payload = json.dumps({"title": title, "body": body, "tag": f"call-{data['channel_id']}", "url": f"/app/s/{data['server_id']}/{data['channel_id']}"}).encode()
    s, c = int(data["server_id"]), int(data["channel_id"])
    subs = await pool().fetch(
        """SELECT p.endpoint, p.p256dh, p.auth FROM push_subscriptions p JOIN users u ON u.id = p.user_id
           WHERE p.user_id = ANY($1::bigint[]) AND p.calls AND u.status <> 'dnd'
             AND NOT $2 = ANY(p.muted_servers) AND NOT $3 = ANY(p.muted_channels)""",
        uids, s, c,
    )
    gate = asyncio.Semaphore(PUSH_PARALLEL)

    async def one(r: Any) -> int:
        async with gate:
            return await webpush.send(r["endpoint"], r["p256dh"], r["auth"], payload)

    results = await asyncio.gather(*(one(r) for r in subs), return_exceptions=True)
    dead = [r["endpoint"] for r, code in zip(subs, results) if code in (404, 410)]
    if dead:
        await pool().execute("DELETE FROM push_subscriptions WHERE endpoint = ANY($1::text[])", dead)


def schedule(kind: str, cid: int, by: int, game: str = "") -> None:
    """Dispara o aviso sem atrasar quem entrou na call ou começou o jogo."""

    async def run() -> None:
        try:
            await notify(kind, cid, by, game)
        except Exception:  # noqa: BLE001 — aviso nunca derruba a call
            log.exception("aviso de call falhou")

    t = asyncio.create_task(run())
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


# ------------------------------------------------------------------ inscrição do aparelho
@router.get("/push/chave")
async def push_key() -> dict:
    return {"key": webpush.public_key()}


class SubIn(BaseModel):
    endpoint: str
    p256dh: str
    auth: str
    calls: bool = True
    muted_servers: list[str] = []
    muted_channels: list[str] = []


@router.post("/push/inscrever")
async def subscribe(body: SubIn, me: Auth = CurrentUser) -> dict:
    if not webpush.public_key():
        raise err(503, "Este servidor ainda não tem a chave dos avisos com o app fechado.")
    if len(body.endpoint) > 1000 or not webpush.allowed_endpoint(body.endpoint):
        raise err(400, "Serviço de avisos desconhecido.")
    if not webpush.valid_keys(body.p256dh, body.auth):
        raise err(400, "Chaves do aparelho inválidas.")
    servers = [parse_id(x) for x in body.muted_servers[:500]]
    channels = [parse_id(x) for x in body.muted_channels[:2000]]
    if await pool().fetchval("SELECT count(*) FROM push_subscriptions WHERE user_id = $1 AND endpoint <> $2", me.id, body.endpoint) >= 10:
        await pool().execute(
            "DELETE FROM push_subscriptions WHERE endpoint = (SELECT endpoint FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at LIMIT 1)", me.id
        )
    await pool().execute(
        """INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, calls, muted_servers, muted_channels, session_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
             calls = EXCLUDED.calls, muted_servers = EXCLUDED.muted_servers, muted_channels = EXCLUDED.muted_channels,
             session_id = EXCLUDED.session_id""",
        body.endpoint, me.id, body.p256dh, body.auth, body.calls, servers, channels, me.session_id,
    )
    return {"ok": True}


class UnsubIn(BaseModel):
    endpoint: str


@router.post("/push/cancelar")
async def unsubscribe(body: UnsubIn, me: Auth = CurrentUser) -> dict:
    await pool().execute("DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2", body.endpoint, me.id)
    return {"ok": True}
