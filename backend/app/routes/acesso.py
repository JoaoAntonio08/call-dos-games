"""Acesso ao servidor: pausar convites, entrada só por convite ou mediante pedido, regras na entrada e a fila de pedidos."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..core import Auth, CurrentUser, err, parse_id, pool, sid
from ..moderacao import audit
from ..realtime import hub
from .servers import announce_server, insert_member, require_admin, welcome_member

router = APIRouter()
MODES = {"convite": "Só por convite", "pedido": "Mediante pedido"}


async def _access(s: int) -> dict:
    row = await pool().fetchrow("SELECT invites_paused, join_mode, rules FROM servers WHERE id = $1", s)
    reqs = await pool().fetch(
        """SELECT r.user_id, r.message, r.created_at, r.invite_code, u.display_name, u.username, u.created_at AS account_at
           FROM join_requests r JOIN users u ON u.id = r.user_id WHERE r.server_id = $1 ORDER BY r.created_at""",
        s,
    )
    return {
        "invites_paused": row["invites_paused"],
        "join_mode": row["join_mode"],
        "rules": list(row["rules"] or []),
        "requests": [
            {
                "user_id": sid(r["user_id"]),
                "name": r["display_name"],
                "username": r["username"],
                "message": r["message"],
                "invite": r["invite_code"],
                "at": r["created_at"].isoformat(),
                "account_at": r["account_at"].isoformat(),
            }
            for r in reqs
        ],
    }


@router.get("/servers/{server_id}/acesso")
async def get_access(server_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    return await _access(s)


class AccessIn(BaseModel):
    invites_paused: bool | None = None
    join_mode: str | None = None
    rules: list[str] | None = Field(default=None, max_length=15)


@router.patch("/servers/{server_id}/acesso")
async def set_access(server_id: str, body: AccessIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    if body.invites_paused is not None:
        await pool().execute("UPDATE servers SET invites_paused = $2 WHERE id = $1", s, body.invites_paused)
        await audit(s, me.id, "access_update", "Convites", "pausados" if body.invites_paused else "liberados")
    if body.join_mode is not None:
        if body.join_mode not in MODES:
            raise err(400, "Modo de entrada inválido.")
        await pool().execute("UPDATE servers SET join_mode = $2 WHERE id = $1", s, body.join_mode)
        await audit(s, me.id, "access_update", "Modo de entrada", MODES[body.join_mode])
    if body.rules is not None:
        rules = [r.strip()[:300] for r in body.rules if r.strip()][:15]
        await pool().execute("UPDATE servers SET rules = $2 WHERE id = $1", s, rules)
        await audit(s, me.id, "access_update", "Regras", f"{len(rules)} regra(s)")
    await announce_server(s)
    return await _access(s)


@router.post("/servers/{server_id}/pedidos/{user_id}")
async def answer_request(server_id: str, user_id: str, approve: bool = True, me: Auth = CurrentUser) -> dict:
    s, target = parse_id(server_id), parse_id(user_id)
    await require_admin(s, me.id)
    name = await pool().fetchval("SELECT display_name FROM users WHERE id = $1", target) or ""
    added = False
    # o pedido só some junto com a entrada: se algo falhar no meio, ele continua na fila
    async with pool().acquire() as con, con.transaction():
        req = await con.fetchrow(
            "SELECT invite_code FROM join_requests WHERE server_id = $1 AND user_id = $2 FOR UPDATE", s, target
        )
        if not req:
            raise err(404, "Esse pedido não existe mais.")
        if approve:
            if await con.fetchval("SELECT 1 FROM server_bans WHERE server_id = $1 AND user_id = $2", s, target):
                raise err(403, "Essa pessoa está banida. Revogue o banimento antes.")
            # o convite é revalidado agora: se expirou, lotou ou foi apagado, a pessoa entra sem os cargos dele
            inv = None
            if req["invite_code"]:
                inv = await con.fetchrow(
                    """SELECT code, roles FROM invites WHERE code = $1 AND server_id = $2
                         AND (max_uses IS NULL OR max_uses = 0 OR uses < max_uses)
                         AND (expires_at IS NULL OR expires_at > now())""",
                    req["invite_code"], s,
                )
            added = await insert_member(con, s, target, list(inv["roles"] or []) if inv else [], inv["code"] if inv else None)
        await con.execute("DELETE FROM join_requests WHERE server_id = $1 AND user_id = $2", s, target)
    if approve:
        if added:
            await welcome_member(s, target)
        await audit(s, me.id, "request_approve", name)
    else:
        server_name = await pool().fetchval("SELECT name FROM servers WHERE id = $1", s)
        await hub.send([target], "join_denied", {"server_id": sid(s), "name": server_name})
        await audit(s, me.id, "request_deny", name)
    return await _access(s)
