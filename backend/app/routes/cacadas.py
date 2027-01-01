"""Caçada das datas: a pessoa clicou no item escondido (as regras e as piadas ficam em app/cacadas.py)."""

from __future__ import annotations

import asyncio
import logging

from fastapi import APIRouter
from pydantic import BaseModel

from ..cacadas import DOORS, HUNTS, PREFIX, joke_text, live_on, rewards_of
from ..conquistas import unlock_event
from ..core import Auth, CurrentUser, err, new_id, pool
from ..realtime import hub
from .eventos_servidor import SYSTEM_BOT_ID, SYSTEM_NAME, _open_text_channel, today_br

router = APIRouter()
log = logging.getLogger("cdg.cacadas")
_tasks: set[asyncio.Task] = set()


class HuntIn(BaseModel):
    id: str


@router.get("/me/caca")
async def my_hunts(me: Auth = CurrentUser) -> dict:
    """O que está escondido hoje e a pessoa ainda não achou."""
    live = live_on(today_br())
    codes = {f"{PREFIX}{h}-{y}": h for h, y in live.items()}
    rows = await pool().fetch("SELECT code FROM user_secrets WHERE user_id = $1 AND code = ANY($2::text[])", me.id, list(codes))
    found = {codes[r["code"]] for r in rows}
    if "portas" in live and "portas" not in found and found.issuperset(DOORS):
        # já tinha os três itens antes da noite das portas: o prêmio sai quando ela abre o app
        await _give(me.id, None, live["portas"], doors=True)
    return {"hidden": [h for h in live if h not in found and h != "portas"]}


@router.post("/me/caca")
async def found_it(body: HuntIn, me: Auth = CurrentUser) -> dict:
    live = live_on(today_br())
    year = live.get(body.id)
    if year is None or body.id == "portas":
        raise err(400, "Essa caçada não está valendo hoje.")
    return {"new": body.id in await _give(me.id, body.id, year, doors=body.id in DOORS and "portas" in live)}


async def _give(user_id: int, hunt: str | None, year: int, *, doors: bool = False) -> list[str]:
    """Guarda o item e, na Noite das Três Portas (`doors`), o prêmio de quem juntou os três, neste dia ou nos anteriores.
    Os dois entram juntos ou nenhum entra, e o conjunto é conferido de novo a cada vez. Devolve o que é novo."""
    new: list[str] = []

    async def keep(con, h: str) -> None:
        if await con.fetchval("INSERT INTO user_secrets (user_id, code) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING code", user_id, f"{PREFIX}{h}-{year}"):
            new.append(h)

    async with pool().acquire() as con, con.transaction():
        if doors:
            # dois itens achados ao mesmo tempo: um espera o outro, senão nenhum dos dois veria os três juntos
            await con.execute("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", f"portas:{user_id}")
        if hunt:
            await keep(con, hunt)
        if doors:
            need = [f"{PREFIX}{h}-{year}" for h in DOORS]
            if await con.fetchval("SELECT count(*) FROM user_secrets WHERE user_id = $1 AND code = ANY($2::text[])", user_id, need) == len(need):
                await keep(con, "portas")
    for h in new:
        try:
            await _tell(user_id, h, year)
        except Exception as e:  # noqa: BLE001 — já está guardado: aparece em Conquistas mesmo sem o aviso
            log.warning("caçada guardada, mas o aviso falhou (%s)", type(e).__name__)
    return new


async def _tell(user_id: int, hunt: str, year: int) -> None:
    code = f"{PREFIX}{hunt}-{year}"
    x = HUNTS[hunt]
    # vale a data de hoje: quem foi primeiro em outro ano não é de novo por isso
    first = await is_first(user_id, code)
    event = unlock_event(rewards_of(hunt), name=x.title, how=f"{x.how}.")
    await hub.send([user_id], "conquista", {**event, "code": f"{PREFIX}{hunt}", "caca": hunt, "first": first})
    t = asyncio.create_task(tell_servers(user_id, hunt, first))
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


async def is_first(user_id: int, code: str) -> bool:
    return await pool().fetchval("SELECT user_id FROM user_secrets WHERE code = $1 ORDER BY unlocked_at, user_id LIMIT 1", code) == user_id


async def tell_servers(user_id: int, hunt: str, first: bool = False) -> int:
    """Conta nos servidores da pessoa. Quem está invisível acha em silêncio. Devolve quantas mensagens saíram."""
    from .messages import persist_webhook_message, publish_webhook_message

    user = await pool().fetchrow("SELECT display_name, status FROM users WHERE id = $1", user_id)
    if not user or user["status"] == "invisible":
        return 0
    text = joke_text(hunt, user["display_name"]) + ("\n🥇 Primeiro lugar nesta caçada!" if first else "")
    sent = 0
    for r in await pool().fetch("SELECT server_id FROM members WHERE user_id = $1 ORDER BY server_id", user_id):
        s = r["server_id"]
        try:
            async with pool().acquire() as con, con.transaction():
                cid = await _open_text_channel(s, con=con)
                if cid is None:
                    continue
                mid = new_id()
                if not await persist_webhook_message(con, mid, cid, SYSTEM_BOT_ID, SYSTEM_NAME, text):
                    continue
            sent += 1
            await publish_webhook_message(mid, cid)
        except Exception as e:  # noqa: BLE001 — um servidor com problema não cala os outros
            log.warning("caçada: anúncio falhou no servidor %s (%s)", s, type(e).__name__)
    return sent
