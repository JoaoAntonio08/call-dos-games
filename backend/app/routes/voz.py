"""Moderação de voz (mutar/ensurdecer para todos, volume para todos, tirar e mover da call) e o botão de hype."""

from __future__ import annotations

import time
from typing import Any

import httpx
import jwt
from fastapi import APIRouter
from pydantic import BaseModel

from ..core import Auth, CurrentUser, err, fetch_user, parse_id, pool, settings, sid, user_out
from ..realtime import can_access_channel, hub
from .servers import open_text_channel, require_member

router = APIRouter()


# ------------------------------------------------------------------ LiveKit (API de servidor)
def room_name(channel_id: int) -> str:
    return f"cdg-{channel_id}"


def _admin_token(room: str) -> str:
    now = int(time.time())
    claims = {"iss": settings.livekit_key, "nbf": now - 10, "exp": now + 60, "video": {"roomAdmin": True, "room": room}}
    return jwt.encode(claims, settings.livekit_secret, algorithm="HS256")


async def livekit(method: str, room: str, body: dict[str, Any]) -> dict | None:
    """Chama o RoomService do LiveKit. Falha (sala vazia, LiveKit fora) não derruba a ação: o app também aplica."""
    if not (settings.livekit_url and settings.livekit_key and settings.livekit_secret):
        return None
    base = settings.livekit_url.replace("wss://", "https://").replace("ws://", "http://").rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=6) as c:
            r = await c.post(
                f"{base}/twirp/livekit.RoomService/{method}",
                json={"room": room, **body},
                headers={"Authorization": f"Bearer {_admin_token(room)}"},
            )
        return r.json() if r.status_code == 200 else None
    except Exception:
        return None


async def livekit_identities(channel_id: int) -> set[int]:
    """Identidades numéricas conectadas, inclusive sem estado no gateway da aplicação."""
    response = await livekit("ListParticipants", room_name(channel_id), {})
    identities: set[int] = set()
    for participant in (response or {}).get("participants", []):
        raw = str(participant.get("identity", ""))
        if raw.isdigit() and int(raw) > 0:
            identities.add(int(raw))
    return identities


def publish_sources(mute: bool, noshare: bool = False) -> list[str] | None:
    """Fontes que a pessoa pode transmitir. None = todas; lista vazia = nenhuma."""
    if not mute and not noshare:
        return None
    return ([] if mute else ["microphone"]) + ([] if noshare else ["camera", "screen_share", "screen_share_audio"])


async def mods_of(server_id: int | None, user_id: int) -> dict[str, Any]:
    from .uso import active_block

    block = await active_block(server_id, user_id)
    base = {"mute": False, "deaf": False, "gain": 1.0, "noshare": block is not None}
    if server_id is None:
        return base
    row = await pool().fetchrow("SELECT mute, deaf, gain FROM voice_mods WHERE server_id = $1 AND user_id = $2", server_id, user_id)
    return {**base, "mute": row["mute"], "deaf": row["deaf"], "gain": float(row["gain"])} if row else base


async def apply_permissions(channel_id: int, user_id: int, mods: dict[str, Any]) -> None:
    ch = await can_access_channel(user_id, channel_id)
    if not ch:
        await revoke_voice_participant(channel_id, user_id, "Você perdeu acesso a esta call.")
        return
    can_send = bool(ch.get("can_send", True))
    perm: dict[str, Any] = {
        "can_subscribe": not mods["deaf"],
        "can_publish": can_send,
        "can_publish_data": can_send,
    }
    src = publish_sources(mods["mute"], mods.get("noshare", False))
    if src == []:
        perm["can_publish"] = False  # lista vazia no LiveKit quer dizer "tudo": aqui é "nada"
    perm["can_publish_sources"] = [s.upper() for s in src] if src else []
    await livekit("UpdateParticipant", room_name(channel_id), {"identity": str(user_id), "permission": perm})


async def revoke_voice_participant(channel_id: int, user_id: int, reason: str) -> None:
    await hub.send([user_id], "voice_kick", {"channel_id": sid(channel_id), "by": reason})
    await livekit("RemoveParticipant", room_name(channel_id), {"identity": str(user_id)})
    if hub.user_voice.get(user_id) == channel_id:
        await hub.set_voice(user_id, None, {})


async def revoke_server_voice(server_id: int, user_id: int) -> None:
    """Remove também de salas LiveKit que possam não estar mais no estado em memória."""
    rows = await pool().fetch("SELECT id FROM channels WHERE server_id = $1 AND type = 'voice'", server_id)
    for row in rows:
        await livekit("RemoveParticipant", room_name(row["id"]), {"identity": str(user_id)})
    current = hub.user_voice.get(user_id)
    channel_ids = {row["id"] for row in rows}
    if current in channel_ids:
        await hub.send([user_id], "voice_kick", {"channel_id": sid(current), "by": "Acesso ao servidor removido"})
        await hub.set_voice(user_id, None, {})


async def refresh_channel_voice(channel_id: int) -> None:
    """Revalida gateway e LiveKit; não depende do cliente ter anunciado estado."""
    participants = set(hub.voice.get(channel_id, {})) | await livekit_identities(channel_id)
    for user_id in participants:
        ch = await can_access_channel(user_id, channel_id)
        if not ch:
            await revoke_voice_participant(channel_id, user_id, "Você perdeu acesso a esta call.")
            continue
        mods = await mods_of(ch["server_id"], user_id)
        await apply_permissions(channel_id, user_id, mods)
        if user_id in hub.voice.get(channel_id, {}):
            await hub.refresh_mods(channel_id, user_id, mods)


async def refresh_server_voice(server_id: int) -> None:
    rows = await pool().fetch("SELECT id FROM channels WHERE server_id = $1 AND type = 'voice'", server_id)
    for row in rows:
        await refresh_channel_voice(row["id"])


async def refresh_user_voice(user_id: int, server_id: int | None = None) -> None:
    """Reaplica moderação em todas as salas onde o usuário realmente está conectado."""
    if server_id is not None:
        rows = await pool().fetch("SELECT id, server_id FROM channels WHERE server_id = $1 AND type = 'voice'", server_id)
    else:
        rows = await pool().fetch(
            """SELECT c.id, c.server_id FROM channels c
               WHERE (c.type = 'voice' AND EXISTS (
                          SELECT 1 FROM members m WHERE m.server_id = c.server_id AND m.user_id = $1
                      ))
                  OR (c.type = 'dm' AND EXISTS (
                          SELECT 1 FROM dm_participants d WHERE d.channel_id = c.id AND d.user_id = $1
                      ))""",
            user_id,
        )
    current = hub.user_voice.get(user_id)
    for row in rows:
        channel_id = int(row["id"])
        if current != channel_id and user_id not in await livekit_identities(channel_id):
            continue
        mods = await mods_of(row["server_id"], user_id)
        await apply_permissions(channel_id, user_id, mods)
        if current == channel_id:
            await hub.refresh_mods(channel_id, user_id, mods)


# ------------------------------------------------------------------ quem pode mexer em quem
async def _server_voice_target(server_id: int, user_id: int, me: int) -> int | None:
    """Confere que eu posso moderar a voz (admin ou cargo) e o alvo é do servidor. Devolve o canal de voz do servidor onde o alvo está (ou None)."""
    from ..perms import RANK, require_perm

    await require_perm(server_id, me, "moderar_voz", "Seu cargo não pode moderar a call.")
    roles = {r["user_id"]: r["role"] for r in await pool().fetch("SELECT user_id, role FROM members WHERE server_id = $1 AND user_id = ANY($2::bigint[])", server_id, [me, user_id])}
    if user_id != me and RANK.get(roles.get(user_id, "member"), 0) > RANK.get(roles.get(me, "member"), 0):
        raise err(403, "Você não pode moderar alguém acima de você.")
    if not await pool().fetchval("SELECT 1 FROM members WHERE server_id = $1 AND user_id = $2", server_id, user_id):
        raise err(404, "Essa pessoa não está no servidor.")
    cid = hub.user_voice.get(user_id)
    if cid is None:
        rows = await pool().fetch("SELECT id FROM channels WHERE server_id = $1 AND type = 'voice'", server_id)
        for row in rows:
            if user_id in await livekit_identities(row["id"]):
                return int(row["id"])
        return None
    srv = await pool().fetchval("SELECT server_id FROM channels WHERE id = $1", cid)
    return cid if srv == server_id else None


class ModsIn(BaseModel):
    mute: bool | None = None
    deaf: bool | None = None
    gain: float | None = None


@router.patch("/servers/{server_id}/voice/{user_id}")
async def set_voice_mods(server_id: str, user_id: str, body: ModsIn, me: Auth = CurrentUser) -> dict:
    """Admin: mutar/ensurdecer para todos e volume da pessoa para todos (vale em todas as calls do servidor)."""
    s, target = parse_id(server_id), parse_id(user_id)
    cid = await _server_voice_target(s, target, me.id)
    mods = await mods_of(s, target)
    if body.mute is not None:
        mods["mute"] = body.mute
    if body.deaf is not None:
        mods["deaf"] = body.deaf
    if body.gain is not None:
        mods["gain"] = max(0.0, min(1.0, round(body.gain, 2)))
    await pool().execute(
        """INSERT INTO voice_mods (server_id, user_id, mute, deaf, gain) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (server_id, user_id) DO UPDATE SET mute = EXCLUDED.mute, deaf = EXCLUDED.deaf, gain = EXCLUDED.gain""",
        s, target, mods["mute"], mods["deaf"], mods["gain"],
    )
    await refresh_user_voice(target, s)
    return {"user_id": sid(target), **mods}


@router.post("/servers/{server_id}/voice/{user_id}/disconnect")
async def disconnect_member(server_id: str, user_id: str, me: Auth = CurrentUser) -> dict:
    s, target = parse_id(server_id), parse_id(user_id)
    cid = await _server_voice_target(s, target, me.id)
    if cid is None:
        raise err(404, "Essa pessoa não está em nenhuma call do servidor.")
    me_row = await fetch_user(me.id)
    await hub.send([target], "voice_kick", {"channel_id": sid(cid), "by": me_row["display_name"] if me_row else "Um admin"})
    await livekit("RemoveParticipant", room_name(cid), {"identity": str(target)})
    await hub.set_voice(target, None, {})
    return {"ok": True}


class MoveIn(BaseModel):
    channel_id: str


@router.post("/servers/{server_id}/voice/{user_id}/move")
async def move_member(server_id: str, user_id: str, body: MoveIn, me: Auth = CurrentUser) -> dict:
    s, target = parse_id(server_id), parse_id(user_id)
    to = parse_id(body.channel_id)
    cid = await _server_voice_target(s, target, me.id)
    if cid is None:
        raise err(404, "Essa pessoa não está em nenhuma call do servidor.")
    ch = await can_access_channel(target, to)
    if not ch or ch["server_id"] != s or ch["type"] != "voice":
        raise err(404, "Canal de voz não encontrado.")
    if to == cid:
        return {"ok": True}
    me_row = await fetch_user(me.id)
    # o app da pessoa troca de sala sozinho ao receber isto
    await hub.send([target], "voice_move", {"channel_id": sid(to), "channel_name": ch["name"], "by": me_row["display_name"] if me_row else "Um admin"})
    # Um cliente modificado não pode ignorar a ordem e continuar na sala anterior.
    await livekit("RemoveParticipant", room_name(cid), {"identity": str(target)})
    if hub.user_voice.get(target) == cid:
        await hub.set_voice(target, None, {})
    return {"ok": True}


# ------------------------------------------------------------------ hype: chama todo mundo para a call
_last_hype: dict[int, float] = {}


@router.post("/channels/{channel_id}/hype")
async def hype(channel_id: str, me: Auth = CurrentUser) -> dict:
    cid = parse_id(channel_id)
    ch = await can_access_channel(me.id, cid)
    if not ch or ch["type"] != "voice" or ch["server_id"] is None:
        raise err(404, "Canal de voz não encontrado.")
    s = ch["server_id"]
    await require_member(s, me.id)
    from ..perms import require_perm

    await require_perm(s, me.id, "hype", "Seu cargo não pode chamar a turma.")
    from ..moderacao import check_send

    await check_send(ch, me.id, "", count=False)  # de castigo não chama a turma
    cooldown = await pool().fetchval("SELECT hype_cooldown FROM servers WHERE id = $1", s)
    if not cooldown:
        raise err(403, "O hype está desligado neste servidor.")
    now = time.monotonic()
    wait = cooldown - (now - _last_hype.get(s, -1e9))
    if wait > 0:
        raise err(429, f"Alguém acabou de chamar a turma. Dá para chamar de novo em {int(wait) + 1} s.")
    _last_hype[s] = now
    server = await pool().fetchrow("SELECT name FROM servers WHERE id = $1", s)
    user = await fetch_user(me.id)
    assert user and server
    in_call = len(hub.voice.get(cid, {}))
    data = {
        "server_id": sid(s),
        "server_name": server["name"],
        "channel_id": sid(cid),
        "channel_name": ch["name"],
        "in_call": in_call,
        "by": user_out(user),
    }
    from ..perms import channel_viewers

    # call restrita: só quem pode entrar nela fica sabendo
    viewers = await channel_viewers(cid)
    if viewers is None:
        viewers = [r["user_id"] for r in await pool().fetch("SELECT user_id FROM members WHERE server_id = $1", s)]
        text = await open_text_channel(s)
    else:
        text = None
    people = [u for u in viewers if u != me.id]
    await hub.send(people, "hype", data)
    # fica registrado no chat do servidor, para quem estava fora ver depois
    where = await can_access_channel(me.id, text) if text else None
    if text and where and where.get("can_send", True):
        from .messages import post_message  # aqui para não dar ciclo

        await post_message(text, me.id, sid(cid), kind="hype")  # o conteúdo é o id do canal de voz
    return {"ok": True, "notified": len(people)}


# ------------------------------------------------------------------ convite de jogo: "chama pra jogar"
# Clica no "Jogando X" de alguém e manda um convite. Só para quem já vê o seu jogo (mesmo servidor, DM ou
# amizade), um convite por pessoa por minuto e no máximo 8 em 10 minutos, para ninguém virar spam.
INVITE_PAIR_SECONDS = 60
INVITE_WINDOW = 600
INVITE_MAX_IN_WINDOW = 8
INVITE_TTL = 300
_invite_pair: dict[tuple[int, int], float] = {}
_invite_sent: dict[int, list[float]] = {}
_invites: dict[str, dict[str, Any]] = {}


def invite_wait(sender: int, target: int, now: float) -> int:
    """Segundos até poder convidar de novo (0 = pode). Limpa o que venceu."""
    recent = [t for t in _invite_sent.get(sender, []) if now - t < INVITE_WINDOW]
    _invite_sent[sender] = recent
    pair = INVITE_PAIR_SECONDS - (now - _invite_pair.get((sender, target), -1e9))
    if pair > 0:
        return int(pair) + 1
    if len(recent) >= INVITE_MAX_IN_WINDOW:
        return int(INVITE_WINDOW - (now - recent[0])) + 1
    return 0


def _note_invite(sender: int, target: int, now: float) -> None:
    _invite_pair[(sender, target)] = now
    _invite_sent.setdefault(sender, []).append(now)
    for k, inv in list(_invites.items()):
        if now - inv["at"] > INVITE_TTL:
            _invites.pop(k, None)


@router.post("/users/{user_id}/game-invite")
async def game_invite(user_id: str, me: Auth = CurrentUser) -> dict:
    target = parse_id(user_id)
    if target == me.id:
        raise err(400, "Não dá para se convidar.")
    # só quem já enxerga o jogo da pessoa (servidor em comum, DM ou amizade)
    if me.id not in await hub.audience_of(target):
        raise err(404, "Pessoa não encontrada.")
    game = hub.games.get(target)
    if not game:
        raise err(400, "Essa pessoa não está jogando nada agora.")
    now = time.monotonic()
    wait = invite_wait(me.id, target, now)
    if wait:
        raise err(429, f"Calma: dá para chamar de novo em {wait} s.")
    _note_invite(me.id, target, now)
    user = await fetch_user(me.id)
    assert user
    data: dict[str, Any] = {"id": sid(me.id) + "-" + str(int(now * 1000)), "by": user_out(user), "game": str(game.get("name") or "")[:80]}
    # se você está numa call que a pessoa pode entrar, o convite já leva para lá
    cid = hub.user_voice.get(me.id)
    ch = await can_access_channel(target, cid) if cid else None
    if ch and ch["type"] == "voice" and ch.get("server_id") is not None:
        data.update({"channel_id": sid(cid), "channel_name": ch["name"], "server_id": sid(ch["server_id"])})
    _invites[data["id"]] = {"from": me.id, "to": target, "game": data["game"], "at": now}
    await hub.send([target], "jogo_convite", data)
    return {"ok": True}


class GameInviteReply(BaseModel):
    yes: bool


@router.post("/game-invites/{invite_id}/reply")
async def game_invite_reply(invite_id: str, body: GameInviteReply, me: Auth = CurrentUser) -> dict:
    inv = _invites.get(invite_id)
    if not inv or inv["to"] != me.id or time.monotonic() - inv["at"] > INVITE_TTL:
        raise err(404, "Esse convite já venceu.")
    _invites.pop(invite_id, None)
    user = await fetch_user(me.id)
    assert user
    if inv.get("kind") == "tela":
        # topou transmitir: quem pediu recebe o canal para entrar junto
        out: dict[str, Any] = {"by": user_out(user), "yes": body.yes}
        if body.yes:
            out.update({k: inv[k] for k in ("channel_id", "channel_name", "server_id")})
        await hub.send([inv["from"]], "tela_resposta", out)
        return {"ok": True}
    await hub.send([inv["from"]], "jogo_resposta", {"by": user_out(user), "game": inv["game"], "yes": body.yes})
    return {"ok": True}


# ------------------------------------------------------------------ convite para transmitir a tela
# "Mostra a tela?": pede para a pessoa transmitir, para assistir. Se ela topa, os dois vão para a mesma call
# (a que um de vocês já está, se o outro puder entrar; senão o primeiro canal de voz de um servidor em comum)
# e ela já cai na janela de compartilhar tela. Mesmos limites do convite de jogo.


async def stream_channel(me_id: int, target: int) -> dict | None:
    for cid in (hub.user_voice.get(target), hub.user_voice.get(me_id)):
        if not cid:
            continue
        a = await can_access_channel(me_id, cid)
        b = await can_access_channel(target, cid)
        if a and b and a["type"] == "voice" and a.get("server_id") is not None:
            return a
    rows = await pool().fetch(
        """
        SELECT c.id FROM channels c
        JOIN members a ON a.server_id = c.server_id AND a.user_id = $1
        JOIN members b ON b.server_id = c.server_id AND b.user_id = $2
        WHERE c.type = 'voice'
        ORDER BY c.server_id, c.position, c.id
        LIMIT 30
        """,
        me_id,
        target,
    )
    for r in rows:
        a = await can_access_channel(me_id, r["id"])
        if a and await can_access_channel(target, r["id"]):
            return a
    return None


@router.post("/users/{user_id}/stream-invite")
async def stream_invite(user_id: str, me: Auth = CurrentUser) -> dict:
    target = parse_id(user_id)
    if target == me.id:
        raise err(400, "Não dá para se convidar.")
    if me.id not in await hub.audience_of(target):
        raise err(404, "Pessoa não encontrada.")
    status = await pool().fetchval("SELECT status FROM users WHERE id = $1", target)
    if not hub.sockets.get(target) or status == "invisible":
        raise err(409, "Essa pessoa não está online agora.")
    if status == "dnd":
        raise err(409, "Essa pessoa está em não perturbe.")
    now = time.monotonic()
    wait = invite_wait(me.id, target, now)
    if wait:
        raise err(429, f"Calma: dá para chamar de novo em {wait} s.")
    ch = await stream_channel(me.id, target)
    if not ch:
        raise err(400, "Vocês não têm um canal de voz em comum.")
    _note_invite(me.id, target, now)
    user = await fetch_user(me.id)
    assert user
    data: dict[str, Any] = {
        "id": sid(me.id) + "-t" + str(int(now * 1000)),
        "by": user_out(user),
        "channel_id": sid(ch["id"]),
        "channel_name": ch["name"],
        "server_id": sid(ch["server_id"]),
    }
    _invites[data["id"]] = {"from": me.id, "to": target, "game": "", "at": now, "kind": "tela", **{k: data[k] for k in ("channel_id", "channel_name", "server_id")}}
    await hub.send([target], "tela_convite", data)
    return {"ok": True, "channel_name": ch["name"]}
