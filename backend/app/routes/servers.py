"""Servidores, canais, membros, convites, soundboard e emojis."""

from __future__ import annotations

import asyncio
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any
from weakref import WeakValueDictionary

from fastapi import APIRouter, Form, UploadFile
from pydantic import BaseModel, Field

from ..core import (
    USER_COLUMNS, USER_JOINS, Auth, CurrentUser, err, file_url, media, new_id, parse_id, pool, settings, sid, user_out,
)
from ..conquistas import forget_channels
from ..moderacao import audit
from ..files import save_upload
from ..perms import PERMS, RANK
from ..realtime import hub

router = APIRouter()

ROLE_RANK = {"member": 0, "admin": 1, "owner": 2}
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
# convites e links personalizados dividem o mesmo espaço de códigos (/convite/<código>): quem cria um
# ou outro segura esta trava até o fim da transação, então dois nunca pegam o mesmo código ao mesmo tempo
CODE_LOCK = "SELECT pg_advisory_xact_lock(hashtext('cdg:codigos-de-convite'))"
EMOJI_NAME_RE = re.compile(r"^[a-z0-9_]{2,32}$")


# ------------------------------------------------------------------ ajudantes
async def role_in(server_id: int, user_id: int) -> str | None:
    return await pool().fetchval("SELECT role FROM members WHERE server_id = $1 AND user_id = $2", server_id, user_id)


async def require_member(server_id: int, user_id: int) -> str:
    role = await role_in(server_id, user_id)
    if not role:
        raise err(404, "Servidor não encontrado.")
    return role


async def require_admin(server_id: int, user_id: int) -> str:
    role = await require_member(server_id, user_id)
    if ROLE_RANK[role] < 1:
        raise err(403, "Só admins podem fazer isso.")
    return role


def channel_out(r: Any) -> dict:
    from .discord import bridge_name  # import tardio: evita ciclo

    return {
        "id": sid(r["id"]),
        "server_id": sid(r["server_id"]),
        "type": r["type"],
        "name": r["name"],
        "topic": r["topic"],
        "position": r["position"],
        "last_message_id": sid(r["last_message_id"]),
        "view_roles": [sid(x) for x in (r["view_roles"] or [])],
        "send_roles": [sid(x) for x in (r["send_roles"] or [])],
        "user_limit": r.get("user_limit") or 0,
        "slow_seconds": r.get("slow_seconds") or 0,
        "category_id": sid(r["category_id"]) if r.get("category_id") else None,
        "discord": bridge_name(r["id"]),
    }


async def member_rows(server_id: int) -> list[dict]:
    rows = await pool().fetch(
        f"""SELECT {USER_COLUMNS}, m.role, m.nickname, m.joined_at, m.timeout_until,
                   m.avatar_id AS m_avatar, mav.animated AS m_avatar_animated, m.banner_id AS m_banner, mbn.animated AS m_banner_animated,
                   m.bio AS m_bio, m.flair AS m_flair,
                   ARRAY(SELECT mr.role_id FROM member_roles mr WHERE mr.server_id = m.server_id AND mr.user_id = m.user_id) AS role_ids
            FROM members m
            JOIN users u ON u.id = m.user_id {USER_JOINS}
            LEFT JOIN files mav ON mav.id = m.avatar_id
            LEFT JOIN files mbn ON mbn.id = m.banner_id
            WHERE m.server_id = $1 ORDER BY m.joined_at""",
        server_id,
    )
    return [
        {
            "user": user_out(r, presence=hub.presence(r["id"], r["status"])),
            "role": r["role"],
            "nickname": r["nickname"],
            "roles": [sid(x) for x in (r["role_ids"] or [])],
            "joined_at": r["joined_at"].isoformat(),
            "timeout_until": r["timeout_until"].isoformat() if r["timeout_until"] else None,
            "profile": server_look(r),
        }
        for r in rows
    ]


def server_look(r: Any) -> dict[str, Any] | None:
    """O que a pessoa trocou só neste servidor (None = usa o perfil de sempre)."""
    from ..conquistas import parse_flair  # noqa: PLC0415

    look = {
        "avatar": media(r["m_avatar"], r["m_avatar_animated"]),
        "banner": media(r["m_banner"], r["m_banner_animated"]),
        "bio": r["m_bio"] or "",
        "flair": parse_flair(r["m_flair"]),
    }
    return look if any(look.values()) else None


async def sounds_of(server_id: int) -> list[dict]:
    rows = await pool().fetch(
        "SELECT id, name, emoji, file_id, volume, uploader_id FROM sounds WHERE server_id = $1 ORDER BY created_at", server_id
    )
    return [
        {"id": sid(r["id"]), "name": r["name"], "emoji": r["emoji"], "url": file_url(r["file_id"]), "volume": r["volume"], "uploader_id": sid(r["uploader_id"])}
        for r in rows
    ]


async def emojis_of(server_id: int) -> list[dict]:
    rows = await pool().fetch(
        "SELECT e.id, e.name, e.file_id, f.animated FROM emojis e JOIN files f ON f.id = e.file_id WHERE e.server_id = $1 ORDER BY e.name",
        server_id,
    )
    return [{"id": sid(r["id"]), "name": r["name"], "url": file_url(r["file_id"]), "animated": r["animated"]} for r in rows]


async def roles_of(server_id: int) -> list[dict]:
    rows = await pool().fetch("SELECT * FROM roles WHERE server_id = $1 ORDER BY position, id", server_id)
    return [
        {
            "id": sid(r["id"]), "name": r["name"], "color": r["color"], "position": r["position"], "perms": list(r["perms"] or []),
            "style": r["style"], "color2": r["color2"], "icon": r["icon"],
        }
        for r in rows
    ]


def _guide_public(s: Any) -> dict:
    from .guia import parse_guide  # noqa: PLC0415

    return parse_guide(s.get("guide") if hasattr(s, "get") else None)


async def server_full(server_id: int) -> dict:
    """O servidor inteiro, com todos os canais. Antes de mandar para alguém, passe por for_viewer."""
    s = await pool().fetchrow(
        """SELECT s.*, i.animated AS icon_animated, b.animated AS banner_animated, g.animated AS invite_bg_animated FROM servers s
           LEFT JOIN files i ON i.id = s.icon_id LEFT JOIN files b ON b.id = s.banner_id LEFT JOIN files g ON g.id = s.invite_bg_id
           WHERE s.id = $1""",
        server_id,
    )
    if not s:
        raise err(404, "Servidor não encontrado.")
    channels = await pool().fetch("SELECT * FROM channels WHERE server_id = $1 ORDER BY position, id", server_id)
    categories = await pool().fetch("SELECT id, name, position FROM channel_categories WHERE server_id = $1 ORDER BY position, id", server_id)
    return {
        "id": sid(s["id"]),
        "name": s["name"],
        "description": s["description"],
        "owner_id": sid(s["owner_id"]),
        "accent": s["accent"],
        "hall_threshold": s["hall_threshold"],
        "hype_cooldown": s["hype_cooldown"],
        "everyone_perms": list(s["everyone_perms"] or []),
        "welcome_lines": list(s["welcome_lines"] or []),
        "guide": _guide_public(s),
        "page_order": [p for p in (s.get("page_order") or []) if p in PAGE_KEYS],
        "pages_hidden": [p for p in (s.get("pages_hidden") or []) if p in PAGE_KEYS],
        "invites_paused": s["invites_paused"],
        "rules": list(s["rules"] or []),
        "created_at": s["created_at"].isoformat(),
        "banner_color": s["banner_color"],
        "traits": _json_list(s["traits"]),
        **(await _event_extras(s)),
        "games": list(s["games"] or []),
        "system_channel": sid(s["system_channel"]) if s["system_channel"] else None,
        "sys_welcome": s["sys_welcome"],
        "sys_wave": s["sys_wave"],
        "sys_leave": s["sys_leave"],
        "afk_channel": sid(s["afk_channel"]) if s["afk_channel"] else None,
        "afk_timeout": s["afk_timeout"],
        "default_notify": s["default_notify"],
        "tag": {"text": s["tag_text"], "icon": s["tag_icon"], "color": s["tag_color"]} if s["tag_text"] else None,
        "invite_bg": media(s["invite_bg_id"], s["invite_bg_animated"]),
        "vanity": s["vanity"],
        "icon": media(s["icon_id"], s["icon_animated"]),
        "banner": media(s["banner_id"], s["banner_animated"]),
        "mascot": {"name": s["mascot_name"], "url": file_url(s["mascot_id"])} if s["mascot_id"] else None,
        "channels": [channel_out(c) for c in channels],
        "categories": [{"id": sid(c["id"]), "name": c["name"], "position": c["position"]} for c in categories],
        "roles": await roles_of(server_id),
        "members": await member_rows(server_id),
        "sounds": await sounds_of(server_id),
        "emojis": await emojis_of(server_id),
    }


def for_viewer(full: dict, viewer: int) -> dict:
    """O que essa pessoa enxerga do servidor: some os canais restritos a cargos que ela não tem."""
    me = next((m for m in full["members"] if m["user"]["id"] == sid(viewer)), None)
    role = me["role"] if me else "member"
    mine = set(me["roles"]) if me else set()
    admin = RANK.get(role, 0) >= 1
    if admin:
        perms = list(PERMS)
    else:
        got = set(full["everyone_perms"])
        for r in full["roles"]:
            if r["id"] in mine:
                got |= set(r["perms"])
        perms = [p for p in PERMS if p in got]
    channels = [c for c in full["channels"] if admin or not c["view_roles"] or mine & set(c["view_roles"])]
    return {**full, "channels": channels, "my_perms": perms}


async def server_out(server_id: int, viewer: int) -> dict:
    return for_viewer(await server_full(server_id), viewer)


_announce_locks: WeakValueDictionary[int, asyncio.Lock] = WeakValueDictionary()


async def announce_server(server_id: int) -> None:
    # um de cada vez por servidor: senão um retrato lido antes pode chegar depois e desfazer na tela o mais novo
    lock = _announce_locks.get(server_id)
    if lock is None:
        lock = _announce_locks[server_id] = asyncio.Lock()
    async with lock:
        full = await server_full(server_id)
        for m in full["members"]:
            uid = int(m["user"]["id"])
            await hub.send([uid], "server_update", for_viewer(full, uid))


# ------------------------------------------------------------------ servidores
class ServerIn(BaseModel):
    name: str
    description: str = ""


@router.post("/servers")
async def create_server(body: ServerIn, me: Auth = CurrentUser) -> dict:
    name = body.name.strip()[:48]
    if not name:
        raise err(400, "Dê um nome para o servidor.")
    server_id = new_id()
    async with pool().acquire() as con, con.transaction():
        await con.execute(
            "INSERT INTO servers (id, name, description, owner_id) VALUES ($1, $2, $3, $4)",
            server_id, name, body.description.strip()[:200], me.id,
        )
        await con.execute("INSERT INTO members (server_id, user_id, role) VALUES ($1, $2, 'owner')", server_id, me.id)
        defaults = [("text", "geral", "Papo de tudo"), ("text", "clipes-e-prints", "Mostre aquela jogada"), ("voice", "Sala de estar", ""), ("voice", "Jogatina", "")]
        for pos, (kind, cname, topic) in enumerate(defaults):
            await con.execute(
                "INSERT INTO channels (id, server_id, type, name, topic, position) VALUES ($1,$2,$3,$4,$5,$6)",
                new_id(), server_id, kind, cname, topic, pos,
            )
    out = await server_out(server_id, me.id)
    await hub.send([me.id], "server_create", out)
    from ..conquistas import server_created

    await server_created(me.id)  # placa Fundador
    return out


@router.get("/servers/{server_id}")
async def get_server(server_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_member(s, me.id)
    return await server_out(s, me.id)


class ServerPatch(BaseModel):
    name: str | None = None
    description: str | None = None
    accent: str | None = None
    hall_threshold: int | None = None
    welcome_lines: list[str] | None = None
    hype_cooldown: int | None = None
    everyone_perms: list[str] | None = None
    banner_color: str | None = None
    traits: list[dict] | None = None
    games: list[str] | None = None
    system_channel: str | None = None  # "" = volta para o primeiro canal de texto
    sys_welcome: bool | None = None
    sys_wave: bool | None = None
    sys_leave: bool | None = None
    afk_channel: str | None = None  # "" = sem canal de ausentes
    afk_timeout: int | None = None
    page_order: list[str] | None = None
    pages_hidden: list[str] | None = None
    default_notify: str | None = None
    mascot_name: str | None = None


AFK_CHOICES = {1, 5, 15, 30, 60}
# atalhos do topo da lateral (o site tem a mesma lista em components/app/sidebars.tsx)
PAGE_KEYS = ("guia", "hall", "lista", "noites", "retro", "fantasy", "palpitao")


async def _event_extras(s: Any) -> dict:
    from .eventos_servidor import server_extras  # noqa: PLC0415 — o módulo importa este

    return await server_extras(dict(s))


def _json_list(raw: Any) -> list:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            return []
    return raw if isinstance(raw, list) else []


def clean_traits(items: list[dict]) -> list[dict]:
    out: list[dict] = []
    for t in items:
        label = str(t.get("label", "")).strip()[:24]
        emoji = str(t.get("emoji", "")).strip()[:8]
        if label:
            out.append({"emoji": emoji, "label": label})
    return out[:5]


async def _channel_of(s: int, raw: str, kind: str) -> int | None:
    if not raw:
        return None
    cid = parse_id(raw)
    if not await pool().fetchval("SELECT 1 FROM channels WHERE id = $1 AND server_id = $2 AND type = $3", cid, s, kind):
        raise err(400, "Canal inválido.")
    return cid


HYPE_CHOICES = {0, 30, 60, 120, 300, 600, 1800}


@router.patch("/servers/{server_id}")
async def update_server(server_id: str, body: ServerPatch, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    async with pool().acquire() as con, con.transaction():
        if body.name is not None:
            if not body.name.strip():
                raise err(400, "O nome não pode ficar vazio.")
            await con.execute("UPDATE servers SET name = $1 WHERE id = $2", body.name.strip()[:48], s)
        if body.description is not None:
            await con.execute("UPDATE servers SET description = $1 WHERE id = $2", body.description.strip()[:200], s)
        if body.accent is not None:
            if not HEX_RE.match(body.accent):
                raise err(400, "Cor inválida.")
            await con.execute("UPDATE servers SET accent = $1 WHERE id = $2", body.accent.lower(), s)
        if body.hall_threshold is not None:
            if not 1 <= body.hall_threshold <= 50:
                raise err(400, "O Hall precisa de 1 a 50 pessoas.")
            await con.execute("UPDATE servers SET hall_threshold = $1 WHERE id = $2", body.hall_threshold, s)
        if body.hype_cooldown is not None:
            if body.hype_cooldown not in HYPE_CHOICES:
                raise err(400, "Tempo de hype inválido.")
            await con.execute("UPDATE servers SET hype_cooldown = $1 WHERE id = $2", body.hype_cooldown, s)
        if body.everyone_perms is not None:
            bad = [p for p in body.everyone_perms if p not in PERMS]
            if bad:
                raise err(400, "Permissão desconhecida.")
            await con.execute("UPDATE servers SET everyone_perms = $1 WHERE id = $2", sorted(set(body.everyone_perms)), s)
        if body.welcome_lines is not None:
            lines = [x.strip()[:120] for x in body.welcome_lines if x.strip()][:12]
            await con.execute("UPDATE servers SET welcome_lines = $1 WHERE id = $2", lines, s)
        if body.banner_color is not None:
            if body.banner_color and not HEX_RE.match(body.banner_color):
                raise err(400, "Cor inválida.")
            await con.execute("UPDATE servers SET banner_color = $1 WHERE id = $2", body.banner_color.lower(), s)
        if body.traits is not None:
            await con.execute("UPDATE servers SET traits = $1::jsonb WHERE id = $2", json.dumps(clean_traits(body.traits)), s)
        if body.games is not None:
            games: list[str] = []
            for g in body.games:
                g = g.strip()[:40]
                if g and g.lower() not in (x.lower() for x in games):
                    games.append(g)
            await con.execute("UPDATE servers SET games = $1 WHERE id = $2", games[:10], s)
        if body.system_channel is not None:
            await con.execute("UPDATE servers SET system_channel = $1 WHERE id = $2", await _channel_of(s, body.system_channel, "text"), s)
        if body.afk_channel is not None:
            await con.execute("UPDATE servers SET afk_channel = $1 WHERE id = $2", await _channel_of(s, body.afk_channel, "voice"), s)
        for flag in ("sys_welcome", "sys_wave", "sys_leave"):
            val = getattr(body, flag)
            if val is not None:
                await con.execute(f"UPDATE servers SET {flag} = $1 WHERE id = $2", val, s)  # nome vem da lista fixa acima
        if body.afk_timeout is not None:
            if body.afk_timeout not in AFK_CHOICES:
                raise err(400, "Tempo de ausência inválido.")
            await con.execute("UPDATE servers SET afk_timeout = $1 WHERE id = $2", body.afk_timeout, s)
        if body.page_order is not None or body.pages_hidden is not None:
            for field in ("page_order", "pages_hidden"):
                got = getattr(body, field)
                if got is None:
                    continue
                if any(p not in PAGE_KEYS for p in got):
                    raise err(400, "Atalho inválido.")
                await con.execute(f"UPDATE servers SET {field} = $1 WHERE id = $2", list(dict.fromkeys(got)), s)
        if body.default_notify is not None:
            if body.default_notify not in ("all", "mentions"):
                raise err(400, "Notificação inválida.")
            await con.execute("UPDATE servers SET default_notify = $1 WHERE id = $2", body.default_notify, s)
        if body.mascot_name is not None:
            await con.execute("UPDATE servers SET mascot_name = $1 WHERE id = $2", clean_mascot_name(body.mascot_name), s)
    changed = [k for k, v in body.model_dump().items() if v is not None]
    if changed:
        await audit(s, me.id, "server_update", await pool().fetchval("SELECT name FROM servers WHERE id = $1", s) or "", ", ".join(changed))
    await announce_server(s)
    return await server_out(s, me.id)


@router.post("/servers/{server_id}/icon")
async def set_icon(server_id: str, file: UploadFile, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    saved = await save_upload(file, "icon", me.id)
    await pool().execute("UPDATE servers SET icon_id = $1 WHERE id = $2", int(saved["id"]), s)
    await announce_server(s)
    return await server_out(s, me.id)


@router.post("/servers/{server_id}/banner")
async def set_server_banner(server_id: str, file: UploadFile, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    saved = await save_upload(file, "banner", me.id)
    await pool().execute("UPDATE servers SET banner_id = $1 WHERE id = $2", int(saved["id"]), s)
    await announce_server(s)
    return await server_out(s, me.id)


def clean_mascot_name(raw: str) -> str:
    name = " ".join(raw.split())[:24]
    if not name:
        raise err(400, "Dê um nome para o mascote.")
    return name


async def _drop_mascot_file(file_id: int | None) -> None:
    """A imagem antiga só servia ao mascote: sai do disco e da cota de quem mandou."""
    if not file_id:
        return
    row = await pool().fetchrow("DELETE FROM files WHERE id = $1 AND kind = 'mascot' RETURNING path", file_id)
    if row:
        path = (settings.upload_dir / row["path"]).resolve()
        if settings.upload_dir in path.parents:
            path.unlink(missing_ok=True)


@router.post("/servers/{server_id}/mascot")
async def set_mascot(server_id: str, file: UploadFile, name: str = Form(...), me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    clean = clean_mascot_name(name)
    saved = await save_upload(file, "mascot", me.id)
    async with pool().acquire() as con, con.transaction():
        old = await con.fetchval("SELECT mascot_id FROM servers WHERE id = $1 FOR UPDATE", s)
        await con.execute("UPDATE servers SET mascot_id = $1, mascot_name = $2 WHERE id = $3", int(saved["id"]), clean, s)
    await _drop_mascot_file(old)
    await audit(s, me.id, "server_update", clean, "mascot")
    await announce_server(s)
    return await server_out(s, me.id)


@router.delete("/servers/{server_id}/mascot")
async def clear_mascot(server_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    async with pool().acquire() as con, con.transaction():
        old = await con.fetchval("SELECT mascot_id FROM servers WHERE id = $1 FOR UPDATE", s)
        await con.execute("UPDATE servers SET mascot_id = NULL, mascot_name = '' WHERE id = $1", s)
    await _drop_mascot_file(old)
    await audit(s, me.id, "server_update", "", "mascot")
    await announce_server(s)
    return await server_out(s, me.id)


@router.delete("/servers/{server_id}")
async def delete_server(server_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    if await require_member(s, me.id) != "owner":
        raise err(403, "Só quem criou o servidor pode apagar.")
    members = [r["user_id"] for r in await pool().fetch("SELECT user_id FROM members WHERE server_id = $1", s)]
    from .voz import revoke_server_voice

    for user_id in members:
        await revoke_server_voice(s, user_id)
    from .vantagens import drop_tag

    await drop_tag(s)
    await pool().execute("DELETE FROM servers WHERE id = $1", s)
    await hub.send(members, "server_delete", {"id": sid(s)})
    return {"ok": True}


# ------------------------------------------------------------------ membros
@router.delete("/servers/{server_id}/members/{user_id}")
async def remove_member(server_id: str, user_id: str, me: Auth = CurrentUser) -> dict:
    s, target = parse_id(server_id), parse_id(user_id)
    my_role = await require_member(s, me.id)
    target_role = await role_in(s, target)
    if not target_role:
        raise err(404, "Essa pessoa não está no servidor.")
    if target == me.id:
        if my_role == "owner":
            raise err(400, "Quem criou não pode sair. Passe a posse para alguém ou apague o servidor.")
    elif ROLE_RANK[my_role] <= ROLE_RANK[target_role] or ROLE_RANK[my_role] < 1:
        raise err(403, "Você não pode remover essa pessoa.")
    await pool().execute("DELETE FROM members WHERE server_id = $1 AND user_id = $2", s, target)
    if target != me.id:
        await audit(s, me.id, "member_kick", await pool().fetchval("SELECT display_name FROM users WHERE id = $1", target) or "")
    else:
        leave_ch = await system_channel(s, "sys_leave")
        if leave_ch:
            from .messages import post_message  # import tardio: evita ciclo

            await post_message(leave_ch, target, "", kind="leave")
    from .voz import revoke_server_voice
    from .vantagens import drop_tag

    await revoke_server_voice(s, target)
    await drop_tag(s, target)
    await hub.send([target], "server_delete", {"id": sid(s)})
    await announce_server(s)
    return {"ok": True}


class MemberPatch(BaseModel):
    role: str | None = None
    nickname: str | None = None
    # perfil só neste servidor (só a própria pessoa troca)
    bio: str | None = Field(default=None, max_length=400)
    flair: dict[str, str] | None = None


@router.patch("/servers/{server_id}/members/{user_id}")
async def update_member(server_id: str, user_id: str, body: MemberPatch, me: Auth = CurrentUser) -> dict:
    s, target = parse_id(server_id), parse_id(user_id)
    my_role = await require_member(s, me.id)
    if body.nickname is not None:
        if target != me.id:
            from ..perms import member as perms_member  # noqa: PLC0415

            who = await perms_member(s, me.id)
            if not who or not who.can("apelidos"):
                raise err(403, "Você só pode trocar o seu apelido.")
            target_role = await role_in(s, target)
            if not target_role:
                raise err(404, "Essa pessoa não está no servidor.")
            if target_role == "owner" and my_role != "owner":
                raise err(403, "Só o dono muda o próprio apelido.")
        await pool().execute("UPDATE members SET nickname = $1 WHERE server_id = $2 AND user_id = $3", body.nickname.strip()[:32], s, target)
    if body.bio is not None or body.flair is not None:
        if target != me.id:
            raise err(403, "Cada um monta o próprio perfil.")
        if body.bio is not None:
            await pool().execute("UPDATE members SET bio = $1 WHERE server_id = $2 AND user_id = $3", body.bio.strip()[:300], s, me.id)
        if body.flair is not None:
            from ..conquistas import SLOTS, clean_flair, unlocked_for  # noqa: PLC0415

            wanted = {k: v for k, v in body.flair.items() if k in SLOTS and v}
            kept = clean_flair(wanted, await unlocked_for(me.id))
            if kept != wanted:
                raise err(400, "Esse enfeite ainda não foi liberado.")
            await pool().execute("UPDATE members SET flair = $1 WHERE server_id = $2 AND user_id = $3", json.dumps(kept), s, me.id)
    if body.role is not None:
        if my_role != "owner":
            raise err(403, "Só quem criou o servidor muda cargos.")
        if body.role not in ("admin", "member", "owner"):
            raise err(400, "Cargo inválido.")
        if target == me.id:
            raise err(400, "Escolha outra pessoa.")
        if body.role == "owner":  # passa a posse
            async with pool().acquire() as con, con.transaction():
                await con.execute("UPDATE members SET role = 'admin' WHERE server_id = $1 AND user_id = $2", s, me.id)
                await con.execute("UPDATE members SET role = 'owner' WHERE server_id = $1 AND user_id = $2", s, target)
                await con.execute("UPDATE servers SET owner_id = $1 WHERE id = $2", target, s)
        else:
            await pool().execute("UPDATE members SET role = $1 WHERE server_id = $2 AND user_id = $3", body.role, s, target)
        from .voz import refresh_user_voice

        await refresh_user_voice(target, s)
    await announce_server(s)
    return {"ok": True}


# ------------------------------------------------------------------ cargos

async def _role_ids(server_id: int, raw: list[str]) -> list[int]:
    ids = sorted({parse_id(x) for x in raw})
    if ids:
        ok = await pool().fetchval("SELECT count(*) FROM roles WHERE server_id = $1 AND id = ANY($2::bigint[])", server_id, ids)
        if ok != len(ids):
            raise err(400, "Cargo não encontrado.")
    return ids


async def _channel_role_ids(con: Any, server_id: int, raw: list[str], current: list[int]) -> list[int]:
    """Cargos de um canal. Um cargo apagado que ainda tranca o canal pode voltar na lista: some quando outro
    entra no lugar, e continua trancando se for o único."""
    ids = {parse_id(x) for x in raw}
    alive = {r["id"] for r in await con.fetch("SELECT id FROM roles WHERE server_id = $1 AND id = ANY($2::bigint[])", server_id, list(ids))}
    if (ids - alive) - set(current or []):
        raise err(400, "Cargo não encontrado.")
    return sorted(alive or ids)


class RoleIn(BaseModel):
    name: str | None = None
    color: str | None = None
    perms: list[str] | None = None
    position: int | None = None
    style: str | None = None  # solid | gradient | holo
    color2: str | None = None
    icon: str | None = Field(default=None, max_length=16)


ROLE_STYLES = {"solid", "gradient", "holo"}


async def _role_look(con: Any, role_id: int, body: RoleIn) -> None:
    """Estilo do nome (sólido, degradê, holográfico), segunda cor e ícone do cargo."""
    if body.style is not None:
        if body.style not in ROLE_STYLES:
            raise err(400, "Estilo de cargo inválido.")
        await con.execute("UPDATE roles SET style = $1 WHERE id = $2", body.style, role_id)
    if body.color2 is not None:
        if body.color2 and not HEX_RE.match(body.color2):
            raise err(400, "Cor inválida.")
        await con.execute("UPDATE roles SET color2 = $1 WHERE id = $2", body.color2.lower(), role_id)
    if body.icon is not None:
        await con.execute("UPDATE roles SET icon = $1 WHERE id = $2", body.icon.strip()[:16], role_id)


def _clean_perms(perms: list[str]) -> list[str]:
    if any(p not in PERMS for p in perms):
        raise err(400, "Permissão desconhecida.")
    return sorted(set(perms))


@router.post("/servers/{server_id}/roles")
async def create_role(server_id: str, body: RoleIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    name = (body.name or "").strip()[:32]
    if not name:
        raise err(400, "Dê um nome para o cargo.")
    if await pool().fetchval("SELECT count(*) FROM roles WHERE server_id = $1", s) >= 30:
        raise err(400, "Limite de 30 cargos por servidor.")
    color = (body.color or "").lower()
    if color and not HEX_RE.match(color):
        raise err(400, "Cor inválida.")
    pos = await pool().fetchval("SELECT COALESCE(MAX(position), -1) + 1 FROM roles WHERE server_id = $1", s)
    rid = new_id()
    perms = _clean_perms(body.perms or [])
    async with pool().acquire() as con, con.transaction():
        await con.execute(
            "INSERT INTO roles (id, server_id, name, color, position, perms) VALUES ($1,$2,$3,$4,$5,$6)",
            rid, s, name, color, pos, perms,
        )
        await _role_look(con, rid, body)
    await audit(s, me.id, "role_create", name)
    await announce_server(s)
    return {"id": sid(rid)}


async def _role(role_id: str, me: int) -> Any:
    row = await pool().fetchrow("SELECT * FROM roles WHERE id = $1", parse_id(role_id))
    if not row:
        raise err(404, "Cargo não encontrado.")
    await require_admin(row["server_id"], me)
    return row


@router.patch("/roles/{role_id}")
async def update_role(role_id: str, body: RoleIn, me: Auth = CurrentUser) -> dict:
    row = await _role(role_id, me.id)
    async with pool().acquire() as con, con.transaction():
        if body.perms is not None:
            from .guia import guide_roles, lock_guide, require_eligible_role

            perms = _clean_perms(body.perms)
            guide = await lock_guide(con, row["server_id"])
            if row["id"] in guide_roles(guide):
                require_eligible_role(row["name"], perms)
        if body.name is not None:
            name = body.name.strip()[:32]
            if not name:
                raise err(400, "O nome não pode ficar vazio.")
            await con.execute("UPDATE roles SET name = $1 WHERE id = $2", name, row["id"])
        if body.color is not None:
            if body.color and not HEX_RE.match(body.color):
                raise err(400, "Cor inválida.")
            await con.execute("UPDATE roles SET color = $1 WHERE id = $2", body.color.lower(), row["id"])
        if body.perms is not None:
            await con.execute("UPDATE roles SET perms = $1 WHERE id = $2", perms, row["id"])
        if body.position is not None:
            await con.execute("UPDATE roles SET position = $1 WHERE id = $2", body.position, row["id"])
        await _role_look(con, row["id"], body)
    if body.position is None or any(v is not None for v in (body.name, body.color, body.perms, body.style, body.color2, body.icon)):
        changed = [k for k in ("name", "color", "perms", "style", "color2", "icon") if getattr(body, k) is not None]
        await audit(row["server_id"], me.id, "role_update", body.name.strip()[:32] if body.name else row["name"], ", ".join(changed))
    await announce_server(row["server_id"])
    return {"ok": True}


@router.delete("/roles/{role_id}")
async def delete_role(role_id: str, me: Auth = CurrentUser) -> dict:
    row = await _role(role_id, me.id)
    async with pool().acquire() as con, con.transaction():
        await con.execute("DELETE FROM roles WHERE id = $1", row["id"])
        # canais restritos a esse cargo deixam de citar ele. Se era o único, o id fica: lista vazia quer dizer
        # "todo mundo", e o canal privado viraria público. Assim ele fica só para admins até alguém escolher de novo.
        await con.execute(
            """UPDATE channels SET
                 view_roles = CASE WHEN view_roles = ARRAY[$1]::bigint[] THEN view_roles ELSE array_remove(view_roles, $1) END,
                 send_roles = CASE WHEN send_roles = ARRAY[$1]::bigint[] THEN send_roles ELSE array_remove(send_roles, $1) END
               WHERE server_id = $2""",
            row["id"], row["server_id"],
        )
    forget_channels(server_id=row["server_id"])
    await audit(row["server_id"], me.id, "role_delete", row["name"])
    await announce_server(row["server_id"])
    from .voz import refresh_server_voice

    await refresh_server_voice(row["server_id"])  # quem perdeu o canal junto com o cargo sai da call
    return {"ok": True}


class MemberRolesIn(BaseModel):
    roles: list[str]


@router.put("/servers/{server_id}/members/{user_id}/roles")
async def set_member_roles(server_id: str, user_id: str, body: MemberRolesIn, me: Auth = CurrentUser) -> dict:
    s, target = parse_id(server_id), parse_id(user_id)
    await require_admin(s, me.id)
    if not await role_in(s, target):
        raise err(404, "Essa pessoa não está no servidor.")
    ids = await _role_ids(s, body.roles)
    async with pool().acquire() as con, con.transaction():
        await con.execute("DELETE FROM member_roles WHERE server_id = $1 AND user_id = $2", s, target)
        for rid in ids:
            await con.execute("INSERT INTO member_roles (server_id, user_id, role_id) VALUES ($1,$2,$3)", s, target, rid)
    names = [r["name"] for r in await pool().fetch("SELECT name FROM roles WHERE id = ANY($1::bigint[]) ORDER BY position", list(ids))]
    who = await pool().fetchval("SELECT display_name FROM users WHERE id = $1", target) or ""
    await audit(s, me.id, "member_roles", who, ", ".join(names) or "sem cargos")
    await announce_server(s)
    from .voz import refresh_user_voice

    await refresh_user_voice(target, s)
    return {"ok": True}


@router.get("/perms")
async def perms_catalog() -> dict:
    return {"perms": [{"key": k, "label": v} for k, v in PERMS.items()]}


# ------------------------------------------------------------------ canais
class ChannelIn(BaseModel):
    name: str
    type: str = "text"
    topic: str = ""
    category_id: str | None = None


def clean_channel_name(name: str, kind: str) -> str:
    name = name.strip()[:40]
    if kind == "text":
        name = re.sub(r"\s+", "-", name.lower())
    if not name:
        raise err(400, "Dê um nome para o canal.")
    return name


@router.post("/servers/{server_id}/channels")
async def create_channel(server_id: str, body: ChannelIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    if body.type not in ("text", "voice"):
        raise err(400, "Tipo de canal inválido.")
    cat = await _category_of(s, body.category_id) if body.category_id else None
    pos = await pool().fetchval("SELECT COALESCE(MAX(position), -1) + 1 FROM channels WHERE server_id = $1", s)
    cid = new_id()
    await pool().execute(
        "INSERT INTO channels (id, server_id, type, name, topic, position, category_id) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        cid, s, body.type, clean_channel_name(body.name, body.type), body.topic.strip()[:200], pos, cat,
    )
    await audit(s, me.id, "channel_create", clean_channel_name(body.name, body.type))
    await announce_server(s)
    return channel_out(await pool().fetchrow("SELECT * FROM channels WHERE id = $1", cid))


class ChannelPatch(BaseModel):
    name: str | None = None
    topic: str | None = None
    position: int | None = None
    view_roles: list[str] | None = None
    send_roles: list[str] | None = None
    user_limit: int | None = None
    # modo lento (0 = desligado)
    slow_seconds: int | None = None


@router.patch("/channels/{channel_id}")
async def update_channel(channel_id: str, body: ChannelPatch, me: Auth = CurrentUser) -> dict:
    cid = parse_id(channel_id)
    ch = await pool().fetchrow("SELECT * FROM channels WHERE id = $1", cid)
    if not ch or ch["server_id"] is None:
        raise err(404, "Canal não encontrado.")
    await require_admin(ch["server_id"], me.id)
    # tudo ou nada: valida cada campo antes e grava junto, para pedido recusado não deixar metade salva
    async with pool().acquire() as con, con.transaction():
        ch = await con.fetchrow("SELECT * FROM channels WHERE id = $1 FOR UPDATE", cid)
        if not ch:
            raise err(404, "Canal não encontrado.")
        new: dict[str, Any] = {}
        if body.name is not None:
            new["name"] = clean_channel_name(body.name, ch["type"])
        if body.topic is not None:
            new["topic"] = body.topic.strip()[:200]
        if body.position is not None:
            new["position"] = body.position
        if body.view_roles is not None:
            new["view_roles"] = await _channel_role_ids(con, ch["server_id"], body.view_roles, ch["view_roles"])
        if body.send_roles is not None:
            new["send_roles"] = await _channel_role_ids(con, ch["server_id"], body.send_roles, ch["send_roles"])
        if body.user_limit is not None and ch["type"] == "voice":
            new["user_limit"] = max(0, min(99, body.user_limit))
        if body.slow_seconds is not None and ch["type"] == "text":
            from ..moderacao import SLOW_CHOICES

            if body.slow_seconds not in SLOW_CHOICES:
                raise err(400, "Escolha um tempo da lista.")
            new["slow_seconds"] = body.slow_seconds
        if new:  # os nomes das colunas saem só das linhas acima
            await con.execute(f"UPDATE channels SET {', '.join(f'{k} = ${i}' for i, k in enumerate(new, 2))} WHERE id = $1", cid, *new.values())
    if body.view_roles is not None:
        forget_channels(cid=cid)
    if ch["type"] == "voice" and (body.view_roles is not None or body.send_roles is not None):
        from .voz import refresh_channel_voice

        await refresh_channel_voice(cid)
    changed = [k for k in ("name", "topic", "view_roles", "send_roles", "user_limit", "slow_seconds") if getattr(body, k) is not None]
    if changed:
        await audit(ch["server_id"], me.id, "channel_update", ch["name"], ", ".join(changed))
    await announce_server(ch["server_id"])
    return channel_out(await pool().fetchrow("SELECT * FROM channels WHERE id = $1", cid))


@router.delete("/channels/{channel_id}")
async def delete_channel(channel_id: str, me: Auth = CurrentUser) -> dict:
    cid = parse_id(channel_id)
    ch = await pool().fetchrow("SELECT * FROM channels WHERE id = $1", cid)
    if not ch or ch["server_id"] is None:
        raise err(404, "Canal não encontrado.")
    await require_admin(ch["server_id"], me.id)
    if ch["type"] == "voice":
        from .voz import livekit, revoke_voice_participant, room_name

        for user_id in list(hub.voice.get(cid, {})):
            await revoke_voice_participant(cid, user_id, "Esta call foi removida.")
        # DeleteRoom também remove participantes que nunca anunciaram estado no gateway.
        await livekit("DeleteRoom", room_name(cid), {})
    await pool().execute("DELETE FROM channels WHERE id = $1", cid)
    forget_channels(cid=cid)
    await audit(ch["server_id"], me.id, "channel_delete", ch["name"])
    await announce_server(ch["server_id"])
    return {"ok": True}


# ------------------------------------------------------------------ categorias
MAX_CATEGORIES = 50


async def _category_of(s: int, raw: str) -> int:
    cat = parse_id(raw)
    if not await pool().fetchval("SELECT 1 FROM channel_categories WHERE id = $1 AND server_id = $2", cat, s):
        raise err(400, "Categoria inválida.")
    return cat


def clean_category_name(name: str) -> str:
    name = re.sub(r"\s+", " ", name).strip()[:40]
    if not name:
        raise err(400, "Dê um nome para a categoria.")
    return name


class CategoryIn(BaseModel):
    name: str


@router.post("/servers/{server_id}/categories")
async def create_category(server_id: str, body: CategoryIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    name = clean_category_name(body.name)
    async with pool().acquire() as con, con.transaction():
        await con.execute("SELECT pg_advisory_xact_lock(hashtext('categorias'), hashtext($1::text))", str(s))
        if await con.fetchval("SELECT count(*) FROM channel_categories WHERE server_id = $1", s) >= MAX_CATEGORIES:
            raise err(400, f"Um servidor tem no máximo {MAX_CATEGORIES} categorias.")
        pos = await con.fetchval("SELECT COALESCE(MAX(position), -1) + 1 FROM channel_categories WHERE server_id = $1", s)
        cat = new_id()
        await con.execute("INSERT INTO channel_categories (id, server_id, name, position) VALUES ($1,$2,$3,$4)", cat, s, name, pos)
    await audit(s, me.id, "category_create", name)
    await announce_server(s)
    return {"id": sid(cat), "name": name, "position": pos}


@router.patch("/categories/{category_id}")
async def rename_category(category_id: str, body: CategoryIn, me: Auth = CurrentUser) -> dict:
    cat = await pool().fetchrow("SELECT * FROM channel_categories WHERE id = $1", parse_id(category_id))
    if not cat:
        raise err(404, "Categoria não encontrada.")
    await require_admin(cat["server_id"], me.id)
    name = clean_category_name(body.name)
    await pool().execute("UPDATE channel_categories SET name = $1 WHERE id = $2", name, cat["id"])
    await audit(cat["server_id"], me.id, "category_update", cat["name"], name)
    await announce_server(cat["server_id"])
    return {"id": sid(cat["id"]), "name": name, "position": cat["position"]}


@router.delete("/categories/{category_id}")
async def delete_category(category_id: str, me: Auth = CurrentUser) -> dict:
    """Apaga só a categoria: os canais dela continuam, sem categoria (no topo da lista)."""
    cat = await pool().fetchrow("SELECT * FROM channel_categories WHERE id = $1", parse_id(category_id))
    if not cat:
        raise err(404, "Categoria não encontrada.")
    await require_admin(cat["server_id"], me.id)
    await pool().execute("DELETE FROM channel_categories WHERE id = $1", cat["id"])
    await audit(cat["server_id"], me.id, "category_delete", cat["name"])
    await announce_server(cat["server_id"])
    return {"ok": True}


class LayoutChannel(BaseModel):
    id: str
    category_id: str | None = None


class LayoutIn(BaseModel):
    """A ordem inteira de uma vez (é o que o arrastar produz): as categorias e os canais, cada um já no lugar."""

    categories: list[str]
    channels: list[LayoutChannel]


@router.put("/servers/{server_id}/layout")
async def save_layout(server_id: str, body: LayoutIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    cats = [parse_id(c) for c in body.categories]
    chans = [(parse_id(c.id), parse_id(c.category_id) if c.category_id else None) for c in body.channels]
    async with pool().acquire() as con, con.transaction():
        have_cats = {r["id"] for r in await con.fetch("SELECT id FROM channel_categories WHERE server_id = $1 FOR UPDATE", s)}
        have_chans = {r["id"] for r in await con.fetch("SELECT id FROM channels WHERE server_id = $1 FOR UPDATE", s)}
        # a lista tem que ser exatamente o que o servidor tem: nada de fora, nada repetido, nada faltando
        if set(cats) != have_cats or len(cats) != len(have_cats):
            raise err(409, "As categorias mudaram enquanto você arrumava. Tente de novo.")
        if {c for c, _ in chans} != have_chans or len(chans) != len(have_chans):
            raise err(409, "Os canais mudaram enquanto você arrumava. Tente de novo.")
        if any(cat is not None and cat not in have_cats for _, cat in chans):
            raise err(400, "Categoria inválida.")
        for i, cat in enumerate(cats):
            await con.execute("UPDATE channel_categories SET position = $1 WHERE id = $2", i, cat)
        for i, (cid, cat) in enumerate(chans):
            await con.execute("UPDATE channels SET position = $1, category_id = $2 WHERE id = $3", i, cat, cid)
    await audit(s, me.id, "channel_layout", "")
    await announce_server(s)
    return {"ok": True}


# ------------------------------------------------------------------ convites
class InviteIn(BaseModel):
    max_uses: int | None = None
    expires_hours: int | None = None
    roles: list[str] = []  # cargos que a pessoa ganha ao entrar por este convite (só admin escolhe)


def new_code() -> str:
    alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
    return "".join(secrets.choice(alphabet) for _ in range(8))


@router.post("/servers/{server_id}/invites")
async def create_invite(server_id: str, body: InviteIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    role = await require_member(s, me.id)
    if await pool().fetchval("SELECT invites_paused FROM servers WHERE id = $1", s):
        raise err(403, "Os convites deste servidor estão pausados.")
    roles = await _role_ids(s, body.roles) if body.roles and role in ("owner", "admin") else []
    max_uses = body.max_uses if body.max_uses and 0 < body.max_uses <= 1000 else None
    hours = body.expires_hours if body.expires_hours and 0 < body.expires_hours <= 24 * 30 else None
    expires = datetime.now(timezone.utc) + timedelta(hours=hours) if hours else None
    async with pool().acquire() as con, con.transaction():
        await con.execute(CODE_LOCK)
        code = new_code()
        # nunca esconder um link personalizado nem repetir um convite
        while await con.fetchval("SELECT 1 FROM servers WHERE vanity = $1 UNION ALL SELECT 1 FROM invites WHERE code = $1", code):
            code = new_code()
        await con.execute(
            "INSERT INTO invites (code, server_id, creator_id, max_uses, expires_at, roles) VALUES ($1,$2,$3,$4,$5,$6)",
            code, s, me.id, max_uses, expires, list(roles),
        )
    await audit(s, me.id, "invite_create", code)
    return {"code": code}


@router.get("/servers/{server_id}/invites")
async def list_invites(server_id: str, me: Auth = CurrentUser) -> list[dict]:
    """Convites que ainda valem, para achar o link de novo. Dono e admin veem todos; os outros, só os seus."""
    s = parse_id(server_id)
    role = await require_member(s, me.id)
    rows = await pool().fetch(
        """SELECT i.code, i.uses, i.max_uses, i.expires_at, i.created_at, i.creator_id, i.roles, u.display_name
           FROM invites i LEFT JOIN users u ON u.id = i.creator_id
           WHERE i.server_id = $1 AND (i.expires_at IS NULL OR i.expires_at > now()) AND (i.max_uses IS NULL OR i.uses < i.max_uses)
             AND ($2 OR i.creator_id = $3)
           ORDER BY i.created_at DESC LIMIT 100""",
        s, role in ("owner", "admin"), me.id,
    )
    return [
        {
            "code": r["code"],
            "uses": r["uses"],
            "max_uses": r["max_uses"],
            "expires_at": r["expires_at"],
            "created_at": r["created_at"],
            "by": r["display_name"],
            "creator_id": sid(r["creator_id"]) if r["creator_id"] else None,
            "roles": [sid(x) for x in r["roles"]],
            "mine": r["creator_id"] == me.id,
        }
        for r in rows
    ]


@router.delete("/servers/{server_id}/invites/{code}")
async def revoke_invite(server_id: str, code: str, me: Auth = CurrentUser) -> dict:
    """Cancela um convite: quem criou ou dono/admin."""
    s = parse_id(server_id)
    role = await require_member(s, me.id)
    admin = role in ("owner", "admin")
    done = await pool().fetchval(
        "DELETE FROM invites WHERE server_id = $1 AND code = $2 AND ($3 OR creator_id = $4) RETURNING code",
        s, code.strip().lower(), admin, me.id,
    )
    if not done:
        raise err(404, "Convite não encontrado.")
    await audit(s, me.id, "invite_delete", done)
    return {"ok": True}


async def _vanity_invite(code: str) -> dict | None:
    """Link personalizado do servidor: vale como um convite sem prazo, sem limite e sem cargos."""
    row = await pool().fetchrow(
        """SELECT s.id AS server_id, s.name, s.description, s.icon_id, s.banner_id, s.invites_paused, s.join_mode, s.rules, s.invite_bg_id,
                  f.animated AS icon_animated, b.animated AS banner_animated, g.animated AS invite_bg_animated
           FROM servers s LEFT JOIN files f ON f.id = s.icon_id LEFT JOIN files b ON b.id = s.banner_id LEFT JOIN files g ON g.id = s.invite_bg_id
           WHERE s.vanity = $1""",
        code,
    )
    if not row:
        return None
    return {**dict(row), "code": code, "creator_id": None, "uses": 0, "max_uses": None, "expires_at": None, "roles": [], "vanity": True}


async def valid_invite(code: str) -> Any:
    inv = await pool().fetchrow(
        """SELECT i.*, s.name, s.description, s.icon_id, s.banner_id, s.invites_paused, s.join_mode, s.rules, s.invite_bg_id,
                  f.animated AS icon_animated, b.animated AS banner_animated, g.animated AS invite_bg_animated
           FROM invites i JOIN servers s ON s.id = i.server_id
           LEFT JOIN files f ON f.id = s.icon_id LEFT JOIN files b ON b.id = s.banner_id LEFT JOIN files g ON g.id = s.invite_bg_id
           WHERE i.code = $1""",
        code.strip().lower(),
    )
    if not inv:
        inv = await _vanity_invite(code.strip().lower())
    if not inv or (inv["expires_at"] and inv["expires_at"] < datetime.now(timezone.utc)) or (
        inv["max_uses"] and inv["uses"] >= inv["max_uses"]
    ):
        raise err(404, "Esse convite não vale mais. Peça um novo para a turma.")
    if inv["invites_paused"]:
        raise err(404, "Os convites deste servidor estão pausados por enquanto. Tente de novo mais tarde.")
    return inv


@router.get("/invites/{code}")
async def preview_invite(code: str) -> dict:
    inv = await valid_invite(code)
    count = await pool().fetchval("SELECT count(*) FROM members WHERE server_id = $1", inv["server_id"])
    online = sum(
        1 for r in await pool().fetch("SELECT user_id FROM members WHERE server_id = $1", inv["server_id"]) if hub.online(r["user_id"])
    )
    inviter = await pool().fetchval("SELECT display_name FROM users WHERE id = $1", inv["creator_id"]) if inv["creator_id"] else None
    return {
        "code": inv["code"],
        "server": {
            "id": sid(inv["server_id"]),
            "name": inv["name"],
            "description": inv["description"],
            "icon": media(inv["icon_id"], inv["icon_animated"]),
            "banner": media(inv["banner_id"], inv["banner_animated"]),
            "background": media(inv["invite_bg_id"], inv["invite_bg_animated"]),
            "members": count,
            "online": online,
        },
        "inviter": inviter,
        "join_mode": inv["join_mode"],
        "rules": list(inv["rules"] or []),
    }


class JoinIn(BaseModel):
    accept_rules: bool = False
    message: str = Field(default="", max_length=300)  # o recado do pedido de entrada


async def open_text_channel(s: int) -> int | None:
    """O primeiro canal de texto que todo mundo vê: é onde o app fala com o servidor inteiro."""
    return await pool().fetchval(
        "SELECT id FROM channels WHERE server_id = $1 AND type = 'text' AND cardinality(view_roles) = 0 ORDER BY position, id LIMIT 1", s
    )


async def system_channel(s: int, flag: str) -> int | None:
    """Canal onde o app escreve os avisos do servidor, se o aviso estiver ligado."""
    row = await pool().fetchrow(f"SELECT {flag} AS on_, system_channel FROM servers WHERE id = $1", s)  # flag: nome fixo do código
    if not row or not row["on_"]:
        return None
    if row["system_channel"] and await pool().fetchval("SELECT 1 FROM channels WHERE id = $1 AND server_id = $2", row["system_channel"], s):
        return row["system_channel"]
    return await open_text_channel(s)


async def insert_member(con: Any, s: int, user_id: int, roles: list[int], code: str | None) -> bool:
    """A parte do banco de pôr alguém no servidor, dentro da transação de quem chama.

    Primeiro a entrada, depois o uso: quem já era membro (ou entrou por outro pedido ao mesmo tempo)
    não gasta vaga do convite. O uso é contado com UPDATE condicional, então o último uso vai para uma
    pessoa só; sem vaga, o erro desfaz a entrada junto. Devolve False se a pessoa já era membro.
    """
    added = await con.fetchval(
        "INSERT INTO members (server_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1", s, user_id
    )
    if not added:
        return False
    if code is not None:
        used = await con.fetchval(
            """UPDATE invites SET uses = uses + 1
               WHERE code = $1 AND (max_uses IS NULL OR max_uses = 0 OR uses < max_uses)
                 AND (expires_at IS NULL OR expires_at > now()) RETURNING 1""",
            code,
        )
        if not used:
            raise err(404, "Convite inválido ou expirado.")
    if roles:
        valid = await con.fetch("SELECT id FROM roles WHERE server_id = $1 AND id = ANY($2::bigint[])", s, roles)
        for r in valid:
            await con.execute("INSERT INTO member_roles (server_id, user_id, role_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", s, user_id, r["id"])
    return True


async def welcome_member(s: int, user_id: int) -> None:
    """O que acontece depois que a entrada foi gravada: boas-vindas, bots e avisos em tempo real."""
    first_text = await system_channel(s, "sys_welcome")
    if first_text:
        from .messages import post_message  # import tardio: evita ciclo

        await post_message(first_text, user_id, "", kind="join")
    from .bots import on_join  # import tardio: evita ciclo

    await on_join(s, user_id)
    await announce_server(s)
    await hub.send([user_id], "server_create", await server_out(s, user_id))


async def add_member(s: int, user_id: int, roles: list[int], code: str | None) -> None:
    """Põe a pessoa no servidor (com os cargos do convite), conta o uso e dá as boas-vindas.

    code=None para o link personalizado, que não tem linha em invites nem limite de usos.
    """
    async with pool().acquire() as con, con.transaction():
        added = await insert_member(con, s, user_id, roles, code)
    if added:
        await welcome_member(s, user_id)


@router.post("/invites/{code}/join")
async def join_invite(code: str, body: JoinIn | None = None, me: Auth = CurrentUser) -> dict:
    body = body or JoinIn()
    inv = await valid_invite(code)
    s = inv["server_id"]
    if await role_in(s, me.id):
        return await server_out(s, me.id)
    if await pool().fetchval("SELECT 1 FROM server_bans WHERE server_id = $1 AND user_id = $2", s, me.id):
        raise err(403, "Você foi banido deste servidor.")
    if inv["rules"] and not body.accept_rules:
        raise err(400, "Leia e aceite as regras do servidor para entrar.")
    if inv["join_mode"] == "pedido":
        await pool().execute(
            """INSERT INTO join_requests (server_id, user_id, invite_code, message) VALUES ($1, $2, $3, $4)
               ON CONFLICT (server_id, user_id) DO UPDATE SET message = EXCLUDED.message, invite_code = EXCLUDED.invite_code""",
            s, me.id, inv["code"], body.message.strip(),
        )
        admins = [r["user_id"] for r in await pool().fetch("SELECT user_id FROM members WHERE server_id = $1 AND role IN ('owner', 'admin')", s)]
        await hub.send(admins, "join_request", {"server_id": sid(s)})
        return {"pending": True, "server": {"id": sid(s), "name": inv["name"]}}
    await add_member(s, me.id, list(inv["roles"] or []), None if inv.get("vanity") else inv["code"])
    return await server_out(s, me.id)


# ------------------------------------------------------------------ soundboard
@router.post("/servers/{server_id}/sounds")
async def add_sound(
    server_id: str,
    file: UploadFile,
    name: str = Form(...),
    emoji: str = Form(""),
    volume: float = Form(1.0),
    me: Auth = CurrentUser,
) -> dict:
    s = parse_id(server_id)
    await require_member(s, me.id)
    count = await pool().fetchval("SELECT count(*) FROM sounds WHERE server_id = $1", s)
    if count >= 60:
        raise err(400, "O soundboard está cheio (60 sons). Apague algum antes.")
    clean = name.strip()[:32]
    if not clean:
        raise err(400, "Dê um nome para o som.")
    saved = await save_upload(file, "sound", me.id)
    await pool().execute(
        "INSERT INTO sounds (id, server_id, uploader_id, name, emoji, file_id, volume) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        new_id(), s, me.id, clean, emoji.strip()[:8], int(saved["id"]), max(0.05, min(1.0, volume)),
    )
    await audit(s, me.id, "sound_create", clean)
    await announce_server(s)
    return {"sounds": await sounds_of(s)}


@router.delete("/sounds/{sound_id}")
async def delete_sound(sound_id: str, me: Auth = CurrentUser) -> dict:
    row = await pool().fetchrow("SELECT server_id, uploader_id, name FROM sounds WHERE id = $1", parse_id(sound_id))
    if not row:
        raise err(404, "Som não encontrado.")
    role = await require_member(row["server_id"], me.id)
    if row["uploader_id"] != me.id and ROLE_RANK[role] < 1:
        raise err(403, "Só quem subiu o som (ou um admin) pode apagar.")
    await pool().execute("DELETE FROM sounds WHERE id = $1", parse_id(sound_id))
    await audit(row["server_id"], me.id, "sound_delete", row["name"])
    await announce_server(row["server_id"])
    return {"ok": True}


# ------------------------------------------------------------------ emojis do servidor
@router.post("/servers/{server_id}/emojis")
async def add_emoji(server_id: str, file: UploadFile, name: str = Form(...), me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_member(s, me.id)
    clean = name.strip().lower().strip(":")
    if not EMOJI_NAME_RE.match(clean):
        raise err(400, "Nome do emoji: 2 a 32 letras minúsculas, números ou _.")
    if await pool().fetchval("SELECT 1 FROM emojis WHERE server_id = $1 AND lower(name) = $2", s, clean):
        raise err(409, "Já existe um emoji com esse nome.")
    saved = await save_upload(file, "emoji", me.id)
    await pool().execute("INSERT INTO emojis (id, server_id, name, file_id) VALUES ($1,$2,$3,$4)", new_id(), s, clean, int(saved["id"]))
    await audit(s, me.id, "emoji_create", f":{clean}:")
    await announce_server(s)
    return {"emojis": await emojis_of(s)}


@router.delete("/emojis/{emoji_id}")
async def delete_emoji(emoji_id: str, me: Auth = CurrentUser) -> dict:
    row = await pool().fetchrow("SELECT server_id, name FROM emojis WHERE id = $1", parse_id(emoji_id))
    if not row:
        raise err(404, "Emoji não encontrado.")
    await require_admin(row["server_id"], me.id)
    await pool().execute("DELETE FROM emojis WHERE id = $1", parse_id(emoji_id))
    await audit(row["server_id"], me.id, "emoji_delete", f":{row['name']}:")
    await announce_server(row["server_id"])
    return {"ok": True}


# ------------------------------------------------------------------ perfil por servidor

async def _member_media(server_id: str, me: Auth, column: str, file: UploadFile | None, kind: str) -> dict:
    s = parse_id(server_id)
    await require_member(s, me.id)
    file_id = None
    if file is not None:
        saved = await save_upload(file, kind, me.id)
        file_id = int(saved["id"])
    await pool().execute(f"UPDATE members SET {column} = $1 WHERE server_id = $2 AND user_id = $3", file_id, s, me.id)
    await announce_server(s)
    return {"ok": True}


@router.post("/servers/{server_id}/me/avatar")
async def set_member_avatar(server_id: str, file: UploadFile, me: Auth = CurrentUser) -> dict:
    return await _member_media(server_id, me, "avatar_id", file, "avatar")


@router.delete("/servers/{server_id}/me/avatar")
async def clear_member_avatar(server_id: str, me: Auth = CurrentUser) -> dict:
    return await _member_media(server_id, me, "avatar_id", None, "avatar")


@router.post("/servers/{server_id}/me/banner")
async def set_member_banner(server_id: str, file: UploadFile, me: Auth = CurrentUser) -> dict:
    return await _member_media(server_id, me, "banner_id", file, "banner")


@router.delete("/servers/{server_id}/me/banner")
async def clear_member_banner(server_id: str, me: Auth = CurrentUser) -> dict:
    return await _member_media(server_id, me, "banner_id", None, "banner")


@router.get("/servers/{server_id}/members/{user_id}/perfil")
async def member_story(server_id: str, user_id: str, me: Auth = CurrentUser) -> dict:
    """Selos ganhos neste servidor e a linha do tempo da pessoa com a turma (só quem é do servidor vê)."""
    from ..perfil_servidor import selos_e_linha  # noqa: PLC0415

    s = parse_id(server_id)
    await require_member(s, me.id)
    return await selos_e_linha(s, parse_id(user_id), me.id)
