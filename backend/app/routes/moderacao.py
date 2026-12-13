"""Rotas da moderação: segurança (nível de verificação), AutoMod, registro de auditoria, banimentos e castigo."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..core import Auth, CurrentUser, err, parse_id, pool, sid
from ..moderacao import ACTIONS, LEVELS, TIMEOUTS, audit, clean_automod, timeout_member
from ..realtime import hub
from .servers import ROLE_RANK, announce_server, require_admin, require_member, role_in

router = APIRouter()


@router.get("/servers/{server_id}/moderacao")
async def get_moderation(server_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    row = await pool().fetchrow("SELECT verification, automod FROM servers WHERE id = $1", s)
    raw = row["automod"]
    return {
        "verification": row["verification"],
        "levels": [{"id": k, "label": v[0], "hint": v[1]} for k, v in LEVELS.items()],
        "automod": clean_automod(json.loads(raw) if isinstance(raw, str) else raw),
        "timeouts": list(TIMEOUTS),
    }


class ModerationIn(BaseModel):
    verification: str | None = None
    automod: dict[str, Any] | None = None


@router.patch("/servers/{server_id}/moderacao")
async def set_moderation(server_id: str, body: ModerationIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    if body.verification is not None:
        if body.verification not in LEVELS:
            raise err(400, "Nível de verificação inválido.")
        await pool().execute("UPDATE servers SET verification = $2 WHERE id = $1", s, body.verification)
        await audit(s, me.id, "moderation_update", "Nível de verificação", LEVELS[body.verification][0])
    if body.automod is not None:
        cfg = clean_automod(body.automod)
        if cfg["alert_channel"] and not await pool().fetchval(
            "SELECT 1 FROM channels WHERE id = $1 AND server_id = $2 AND type = 'text'", int(cfg["alert_channel"]), s
        ):
            cfg["alert_channel"] = None
        await pool().execute("UPDATE servers SET automod = $2::jsonb WHERE id = $1", s, json.dumps(cfg))
        on = [k for k in ("mentions", "spam", "words", "links") if cfg[k]["on"]]
        await audit(s, me.id, "moderation_update", "AutoMod", f"{len(on)} regra(s) ligada(s)")
    return await get_moderation(server_id, me)


@router.get("/servers/{server_id}/auditoria")
async def audit_list(server_id: str, actor: str | None = None, action: str | None = None, before: str | None = None, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    rows = await pool().fetch(
        """SELECT a.id, a.actor_id, a.action, a.target, a.detail, a.created_at, u.display_name, u.username
           FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
           WHERE a.server_id = $1
             AND ($2::bigint IS NULL OR a.actor_id = $2)
             AND ($3::text IS NULL OR a.action = $3)
             AND ($4::bigint IS NULL OR a.id < $4)
           ORDER BY a.id DESC LIMIT 50""",
        s, parse_id(actor) if actor else None, action if action in ACTIONS else None, parse_id(before) if before else None,
    )
    return {
        "actions": [{"id": k, "label": v} for k, v in ACTIONS.items()],
        "entries": [
            {
                "id": sid(r["id"]),
                "action": r["action"],
                "label": ACTIONS.get(r["action"], r["action"]),
                "actor": {"id": sid(r["actor_id"]), "name": r["display_name"], "username": r["username"]} if r["actor_id"] else None,
                "target": r["target"],
                "detail": r["detail"],
                "at": r["created_at"].isoformat(),
            }
            for r in rows
        ],
    }


async def _target_check(s: int, me_id: int, target: int) -> str:
    """Quem pode punir quem: admin pune membro; dono pune qualquer um (menos ele mesmo)."""
    my_role = await require_admin(s, me_id)
    if target == me_id:
        raise err(400, "Você não pode fazer isso com você mesmo.")
    target_role = await role_in(s, target)
    if target_role and ROLE_RANK[my_role] <= ROLE_RANK[target_role]:
        raise err(403, "Você não pode fazer isso com essa pessoa.")
    return my_role


@router.get("/servers/{server_id}/bans")
async def list_bans(server_id: str, me: Auth = CurrentUser) -> list[dict]:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    rows = await pool().fetch(
        """SELECT b.user_id, b.reason, b.created_at, u.display_name, u.username, by.display_name AS by_name
           FROM server_bans b JOIN users u ON u.id = b.user_id LEFT JOIN users by ON by.id = b.by_id
           WHERE b.server_id = $1 ORDER BY b.created_at DESC""",
        s,
    )
    return [
        {"user_id": sid(r["user_id"]), "name": r["display_name"], "username": r["username"], "reason": r["reason"], "by": r["by_name"], "at": r["created_at"].isoformat()}
        for r in rows
    ]


class BanIn(BaseModel):
    reason: str = Field(default="", max_length=300)


@router.post("/servers/{server_id}/bans/{user_id}")
async def ban(server_id: str, user_id: str, body: BanIn, me: Auth = CurrentUser) -> dict:
    s, target = parse_id(server_id), parse_id(user_id)
    await _target_check(s, me.id, target)
    name = await pool().fetchval("SELECT display_name FROM users WHERE id = $1", target)
    if not name:
        raise err(404, "Pessoa não encontrada.")
    await pool().execute(
        """INSERT INTO server_bans (server_id, user_id, by_id, reason) VALUES ($1, $2, $3, $4)
           ON CONFLICT (server_id, user_id) DO UPDATE SET reason = EXCLUDED.reason, by_id = EXCLUDED.by_id""",
        s, target, me.id, body.reason.strip(),
    )
    was_member = await pool().fetchval("DELETE FROM members WHERE server_id = $1 AND user_id = $2 RETURNING true", s, target)
    if was_member:
        from .voz import revoke_server_voice  # noqa: PLC0415

        from .vantagens import drop_tag  # noqa: PLC0415

        await revoke_server_voice(s, target)
        await drop_tag(s, target)
        await hub.send([target], "server_delete", {"id": sid(s)})
        await announce_server(s)
    await audit(s, me.id, "member_ban", name, body.reason.strip())
    return {"ok": True}


@router.delete("/servers/{server_id}/bans/{user_id}")
async def unban(server_id: str, user_id: str, me: Auth = CurrentUser) -> dict:
    s, target = parse_id(server_id), parse_id(user_id)
    await require_admin(s, me.id)
    name = await pool().fetchval(
        "DELETE FROM server_bans b USING users u WHERE b.server_id = $1 AND b.user_id = $2 AND u.id = b.user_id RETURNING u.display_name", s, target
    )
    if not name:
        raise err(404, "Essa pessoa não está banida.")
    await audit(s, me.id, "member_unban", name)
    return {"ok": True}


class TimeoutIn(BaseModel):
    minutes: int = 0  # 0 = tirar do castigo


@router.post("/servers/{server_id}/members/{user_id}/castigo")
async def set_timeout(server_id: str, user_id: str, body: TimeoutIn, me: Auth = CurrentUser) -> dict:
    s, target = parse_id(server_id), parse_id(user_id)
    await _target_check(s, me.id, target)
    if body.minutes and body.minutes not in TIMEOUTS:
        raise err(400, "Tempo de castigo inválido.")
    if not await require_member(s, target):
        raise err(404, "Essa pessoa não está no servidor.")
    until = await timeout_member(s, target, body.minutes or None)
    name = await pool().fetchval("SELECT display_name FROM users WHERE id = $1", target)
    await audit(s, me.id, "member_timeout" if until else "member_untimeout", name or "", f"{body.minutes} min" if until else "")
    await announce_server(s)
    return {"ok": True, "until": until.isoformat() if until else None}
