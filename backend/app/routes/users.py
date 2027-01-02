"""Perfil, amizades e conversas diretas."""

from __future__ import annotations

import json
import re
import time
from datetime import datetime, timezone
from typing import Any, Literal

import asyncpg
from fastapi import APIRouter, Response, UploadFile
from pydantic import BaseModel

from ..core import (
    USER_COLUMNS, USER_JOINS, Auth, CurrentUser, check_password, err, fetch_user, file_url, new_id, parse_id, pool, settings, sid,
    user_out,
)
from ..descarte import retire, sweep
from ..files import save_upload
from ..realtime import hub
from .auth import validate_username

router = APIRouter()

STATUSES = {"online", "idle", "dnd", "invisible"}
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


async def public_user(user_id: int) -> dict[str, Any]:
    row = await fetch_user(user_id)
    if not row:
        raise err(404, "Pessoa não encontrada.")
    return user_out(row, presence=hub.presence(user_id, row["status"]))


async def me_out(user_id: int) -> dict[str, Any]:
    row = await fetch_user(user_id)
    assert row
    extra = await pool().fetchrow("SELECT email, password_hash IS NOT NULL AS has_password, google_sub IS NOT NULL AS has_google, share_playing, share_games, count_songs, privacy_version, laugh_ok FROM users WHERE id = $1", user_id)
    out = user_out(row)
    out.update({"email": extra["email"], "has_password": extra["has_password"], "has_google": extra["has_google"], "share_playing": extra["share_playing"], "share_games": extra["share_games"], "count_songs": extra["count_songs"],
                "privacy_version": extra["privacy_version"], "laugh_ok": extra["laugh_ok"]})
    from .uso import is_platform_admin

    out["platform_admin"] = is_platform_admin(user_id)
    return out


async def announce_user(user_id: int) -> None:
    await hub.to_audience(user_id, "user_update", await public_user(user_id))


@router.get("/me")
async def get_me(me: Auth = CurrentUser) -> dict:
    return await me_out(me.id)


class ShowcaseIn(BaseModel):
    plate: str
    mode: Literal["placa", "selo", "destaque"]


class BannerFxIn(BaseModel):
    style: Literal["", "pontos", "letras"] = ""
    tint: str = ""
    pulse: bool = False


class MeIn(BaseModel):
    display_name: str | None = None
    username: str | None = None
    bio: str | None = None
    accent: str | None = None
    status: str | None = None
    custom_status: str | None = None
    pronouns: str | None = None
    name_color: str | None = None
    theme: list[str] | None = None
    theme_style: str | None = None
    # efeito do banner (estilo vazio = a imagem normal)
    banner_fx: BannerFxIn | None = None
    # link do YouTube ("" tira); o início vem do próprio link (?t=) ou de theme_song_start
    theme_song: str | None = None
    theme_song_start: int | None = None
    badges: list[str] | None = None
    # enfeites de conquista: {"name": "rgb", "plate": "founder", ...}; vazio tira
    flair: dict[str, str] | None = None
    # código de uma conquista secreta já encontrada ("" tira o selo)
    secret_badge: str | None = None
    # as conquistas no perfil: até 3 em destaque, a placa escrita e a insígnia ao lado do nome
    showcase: list[ShowcaseIn] | None = None
    # avisar os amigos quando começar um jogo no PC
    share_playing: bool | None = None
    # guardar os jogos que eu abro, para o "Jogos em comum" do perfil
    share_games: bool | None = None
    # contar as músicas que ouço nas calls (só eu vejo); desligar apaga a conta
    count_songs: bool | None = None
    # deixa a própria voz e a própria tela entrarem nos clipes da call, inclusive o de risada
    laugh_ok: bool | None = None


# insígnias que dá para escolher (o site tem a mesma lista em lib/badges.ts)
BADGES = {
    "gamer", "otaku", "dj", "artista", "streamer", "coruja", "cafe", "pizza",
    "boss", "sono", "carry", "noob", "cozinha", "cinema", "leitura", "pet",
}
MAX_BADGES = 4
THEME_STYLES = ("", "cheio", "imagem", "transparente")


@router.get("/usernames/check")
async def check_username(u: str, me: Auth = CurrentUser) -> dict:
    try:
        name = validate_username(u)
    except Exception as e:  # formato inválido
        return {"ok": False, "reason": getattr(e, "detail", "Nome inválido.")}
    row = await pool().fetchrow("SELECT id FROM users WHERE lower(username) = $1", name.lower())
    if row and row["id"] != me.id:
        return {"ok": False, "reason": "Já tem alguém com esse @."}
    return {"ok": True, "username": name}


@router.patch("/me")
async def update_me(body: MeIn, me: Auth = CurrentUser) -> dict:
    sets: dict[str, Any] = {}
    if body.display_name is not None:
        name = body.display_name.strip()[:32]
        if not name:
            raise err(400, "O nome não pode ficar vazio.")
        sets["display_name"] = name
    if body.username is not None:
        sets["username"] = validate_username(body.username)
    if body.bio is not None:
        sets["bio"] = body.bio.strip()[:300]
    if body.accent is not None:
        if not HEX_RE.match(body.accent):
            raise err(400, "Cor inválida.")
        sets["accent"] = body.accent.lower()
    if body.status is not None:
        if body.status not in STATUSES:
            raise err(400, "Status inválido.")
        sets["status"] = body.status
    if body.custom_status is not None:
        sets["custom_status"] = body.custom_status.strip()[:80]
    if body.pronouns is not None:
        sets["pronouns"] = body.pronouns.strip()[:24]
    if body.name_color is not None:
        if body.name_color and not HEX_RE.match(body.name_color):
            raise err(400, "Cor inválida.")
        sets["name_color"] = body.name_color.lower()
    if body.theme is not None:
        if len(body.theme) not in (0, 2) or not all(HEX_RE.match(c) for c in body.theme):
            raise err(400, "O tema precisa de duas cores.")
        sets["theme"] = [c.lower() for c in body.theme]
    if body.theme_style is not None:
        if body.theme_style not in THEME_STYLES:
            raise err(400, "Estilo de cartão inválido.")
        sets["theme_style"] = body.theme_style
    if body.banner_fx is not None:
        fx = body.banner_fx
        if fx.tint and not HEX_RE.match(fx.tint):
            raise err(400, "Cor inválida.")
        sets["banner_fx"] = json.dumps({"style": fx.style, "tint": fx.tint.lower(), "pulse": fx.pulse}) if fx.style else ""
    if body.theme_song is not None:
        if not body.theme_song.strip():
            sets.update(theme_song="", theme_song_start=0, theme_song_title="")
        else:
            from .extras import parse_youtube, youtube_info  # noqa: PLC0415

            got = parse_youtube(body.theme_song)
            if not got:
                raise err(400, "Cole um link do YouTube.")
            vid, start = got
            title, _author = await youtube_info(vid)
            sets.update(theme_song=vid, theme_song_start=start, theme_song_title=title[:120])
    if body.theme_song_start is not None:
        sets["theme_song_start"] = max(0, min(body.theme_song_start, 6 * 3600))
    if body.badges is not None:
        picked = list(dict.fromkeys(body.badges))
        if len(picked) > MAX_BADGES or any(b not in BADGES for b in picked):
            raise err(400, f"Escolha até {MAX_BADGES} insígnias da lista.")
        sets["badges"] = picked
    if body.flair is not None:
        from ..conquistas import SLOTS, clean_flair, unlocked_for

        unlocked = await unlocked_for(me.id)
        wanted = {k: v for k, v in body.flair.items() if k in SLOTS and v}
        kept = clean_flair(wanted, unlocked)
        if kept != wanted:
            raise err(400, "Esse enfeite ainda não foi liberado.")
        current = await pool().fetchval("SELECT flair FROM users WHERE id = $1", me.id)
        from ..conquistas import parse_flair

        merged = {**parse_flair(current), **{k: v for k, v in body.flair.items() if k in SLOTS}}
        sets["flair"] = json.dumps(clean_flair(merged, unlocked))
    if body.share_playing is not None:
        sets["share_playing"] = body.share_playing
    if body.share_games is not None:
        sets["share_games"] = body.share_games
    if body.count_songs is not None:
        sets["count_songs"] = body.count_songs
    if body.laugh_ok is not None:
        sets["laugh_ok"] = body.laugh_ok
    if body.secret_badge is not None:
        from ..conquistas import badge_of

        sets["secret_badge"] = await badge_of(me.id, body.secret_badge)
    if body.showcase is not None:
        from ..conquistas import parse_flair, showcase_of, unlocked_for

        sets["showcase"] = await showcase_of(me.id, [(x.plate, x.mode) for x in body.showcase], await unlocked_for(me.id))
        flair = parse_flair(sets.get("flair") or await pool().fetchval("SELECT flair FROM users WHERE id = $1", me.id))
        flair.pop("plate", None)
        sets.update(secret_badge="", flair=json.dumps(flair))
    if sets:
        from .jogos_comum import forget  # noqa: PLC0415

        cols = ", ".join(f"{k} = ${i + 2}" for i, k in enumerate(sets))
        try:
            # tudo já foi conferido acima; se o banco ainda recusar (nome em uso), nada fica gravado pela metade
            async with pool().acquire() as con, con.transaction():
                await con.execute(f"UPDATE users SET {cols} WHERE id = $1", me.id, *sets.values())
                if body.count_songs is False:
                    await con.execute("DELETE FROM music_heard WHERE user_id = $1", me.id)
                if body.share_games is False:
                    await forget(con, me.id)
        except asyncpg.UniqueViolationError:
            raise err(409, "Esse nome de usuário já está em uso.")
        if body.laugh_ok is False:
            await hub.laugh_off(me.id)  # vale já, mesmo que a call esteja em outro aparelho
        await announce_user(me.id)
        if "status" in sets or "custom_status" in sets:
            await hub.broadcast_presence(me.id)
        if "status" in sets:
            # entrar ou sair do invisível esconde ou mostra de novo o jogo e a música
            await hub.update_game(me.id)
            await hub.update_listening(me.id)
    return await me_out(me.id)


# a mesma de lib/consentimento.ts: subiu, todo mundo vê a tela de consentimento de novo
PRIVACY_VERSION = 1


class PrivacyIn(BaseModel):
    version: int
    laugh_ok: bool


@router.post("/me/privacidade")
async def accept_privacy(body: PrivacyIn, me: Auth = CurrentUser) -> dict:
    """A pessoa leu a tela de consentimento e aceitou. Fica guardado o que ela viu (a versão) e quando."""
    if body.version != PRIVACY_VERSION:
        raise err(409, "Esta tela mudou. Recarregue a página para ver a versão nova.")
    await pool().execute("UPDATE users SET privacy_version = $2, privacy_at = now(), laugh_ok = $3 WHERE id = $1", me.id, body.version, body.laugh_ok)
    if not body.laugh_ok:
        await hub.laugh_off(me.id)
    return await me_out(me.id)


async def _set_media(me: Auth, column: str, file: UploadFile | None, kind: str) -> dict:
    file_id = None
    if file is not None:
        saved = await save_upload(file, kind, me.id)
        file_id = int(saved["id"])
    await pool().execute(f"UPDATE users SET {column} = $1 WHERE id = $2", file_id, me.id)
    await announce_user(me.id)
    return await me_out(me.id)


@router.post("/me/avatar")
async def set_avatar(file: UploadFile, me: Auth = CurrentUser) -> dict:
    return await _set_media(me, "avatar_id", file, "avatar")


@router.delete("/me/avatar")
async def clear_avatar(me: Auth = CurrentUser) -> dict:
    return await _set_media(me, "avatar_id", None, "avatar")


@router.post("/me/banner")
async def set_banner(file: UploadFile, me: Auth = CurrentUser) -> dict:
    return await _set_media(me, "banner_id", file, "banner")


@router.delete("/me/banner")
async def clear_banner(me: Auth = CurrentUser) -> dict:
    return await _set_media(me, "banner_id", None, "banner")


@router.post("/me/join-sound")
async def set_join_sound(file: UploadFile, me: Auth = CurrentUser) -> dict:
    return await _set_media(me, "join_sound_id", file, "sound")


@router.delete("/me/join-sound")
async def clear_join_sound(me: Auth = CurrentUser) -> dict:
    return await _set_media(me, "join_sound_id", None, "sound")


@router.get("/users/{user_id}")
async def get_user(user_id: str, me: Auth = CurrentUser) -> dict:
    uid = parse_id(user_id)
    out = await public_user(uid)
    # servidores em comum, para o cartão de perfil
    rows = await pool().fetch(
        """SELECT s.id, s.name FROM servers s
           JOIN members a ON a.server_id = s.id AND a.user_id = $1
           JOIN members b ON b.server_id = s.id AND b.user_id = $2""",
        me.id, uid,
    )
    out["mutual_servers"] = [{"id": sid(r["id"]), "name": r["name"]} for r in rows]
    # troféus de zoeira do Fantasy, só dos servidores que vocês dividem
    from ..fantasy.social import trophies  # noqa: PLC0415

    out["fantasy_trophies"] = await trophies(pool(), uid, [r["id"] for r in rows])
    rel = await relation(me.id, uid)
    out["relation"] = rel
    from .pessoal import note_of  # noqa: PLC0415

    out["note"] = await note_of(me.id, uid)
    from ..selos import badges_of  # noqa: PLC0415

    out["event_badges"] = await badges_of(uid)
    from .jogos_comum import in_common  # noqa: PLC0415

    out["common_games"] = await in_common(me.id, uid) if rel == "friends" else []
    return out


# ------------------------------------------------------------------ amizades
async def relation(me: int, other: int) -> str:
    """none | friends | outgoing | incoming | self"""
    if me == other:
        return "self"
    row = await pool().fetchrow(
        "SELECT requester_id, status FROM friendships WHERE (requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1)",
        me, other,
    )
    if not row:
        return "none"
    if row["status"] == "accepted":
        return "friends"
    return "outgoing" if row["requester_id"] == me else "incoming"


async def friends_of(user_id: int) -> list[dict]:
    rows = await pool().fetch(
        f"""
        SELECT {USER_COLUMNS}, f.status AS rel_status, (f.requester_id = $1) AS outgoing
        FROM friendships f
        JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
        {USER_JOINS}
        WHERE f.requester_id = $1 OR f.addressee_id = $1
        ORDER BY u.display_name
        """,
        user_id,
    )
    out = []
    for r in rows:
        rel = "friends" if r["rel_status"] == "accepted" else ("outgoing" if r["outgoing"] else "incoming")
        out.append({"user": user_out(r, presence=hub.presence(r["id"], r["status"])), "relation": rel})
    return out


@router.get("/friends")
async def list_friends(me: Auth = CurrentUser) -> list[dict]:
    return await friends_of(me.id)


class FriendIn(BaseModel):
    username: str


async def _notify_friend_change(a: int, b: int) -> None:
    for x, y in ((a, b), (b, a)):
        await hub.send([x], "relation", {"user": await public_user(y), "relation": await relation(x, y)})


@router.post("/friends")
async def add_friend(body: FriendIn, me: Auth = CurrentUser) -> dict:
    target = await pool().fetchrow("SELECT id FROM users WHERE lower(username) = $1", body.username.strip().lower().lstrip("@"))
    if not target:
        raise err(404, "Não achei ninguém com esse usuário. Confira o @.")
    other = target["id"]
    if other == me.id:
        raise err(400, "Você já é seu melhor amigo. 🙂")
    rel = await relation(me.id, other)
    if rel == "friends":
        raise err(409, "Vocês já são amigos.")
    if rel == "incoming":
        await pool().execute("UPDATE friendships SET status='accepted' WHERE requester_id=$1 AND addressee_id=$2", other, me.id)
    elif rel == "none":
        await pool().execute("INSERT INTO friendships (requester_id, addressee_id) VALUES ($1, $2)", me.id, other)
    await _notify_friend_change(me.id, other)
    return {"relation": await relation(me.id, other)}


@router.post("/friends/{user_id}/accept")
async def accept_friend(user_id: str, me: Auth = CurrentUser) -> dict:
    other = parse_id(user_id)
    res = await pool().execute(
        "UPDATE friendships SET status='accepted' WHERE requester_id=$1 AND addressee_id=$2 AND status='pending'", other, me.id
    )
    if res.endswith(" 0"):
        raise err(404, "Pedido não encontrado.")
    await _notify_friend_change(me.id, other)
    return {"relation": "friends"}


@router.delete("/friends/{user_id}")
async def remove_friend(user_id: str, me: Auth = CurrentUser) -> dict:
    other = parse_id(user_id)
    await pool().execute(
        "DELETE FROM friendships WHERE (requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1)", me.id, other
    )
    await _notify_friend_change(me.id, other)
    return {"relation": "none"}


# ------------------------------------------------------------------ conversas diretas
async def dm_out(channel_id: int, viewer: int) -> dict:
    row = await pool().fetchrow("SELECT id, last_message_id, created_at FROM channels WHERE id = $1", channel_id)
    rows = await pool().fetch("SELECT user_id, pinned FROM dm_participants WHERE channel_id = $1", channel_id)
    others = [r["user_id"] for r in rows if r["user_id"] != viewer]
    users = [await public_user(u) for u in others]
    return {
        "id": sid(channel_id),
        "type": "dm",
        "recipients": users,
        "last_message_id": sid(row["last_message_id"]) if row else None,
        # fixada no topo por quem está vendo (a outra pessoa não fica sabendo)
        "pinned": any(r["pinned"] for r in rows if r["user_id"] == viewer),
    }


async def list_dms(user_id: int) -> list[dict]:
    rows = await pool().fetch(
        """SELECT c.id FROM channels c JOIN dm_participants d ON d.channel_id = c.id
           WHERE d.user_id = $1 ORDER BY COALESCE(c.last_message_id, c.id) DESC""",
        user_id,
    )
    return [await dm_out(r["id"], user_id) for r in rows]


@router.get("/dms")
async def get_dms(me: Auth = CurrentUser) -> list[dict]:
    return await list_dms(me.id)


class DmIn(BaseModel):
    user_id: str


@router.post("/dms")
async def open_dm(body: DmIn, me: Auth = CurrentUser) -> dict:
    other = parse_id(body.user_id)
    if other == me.id:
        raise err(400, "Escolha outra pessoa.")
    if not await pool().fetchval("SELECT 1 FROM users WHERE id = $1", other):
        raise err(404, "Pessoa não encontrada.")
    existing = await pool().fetchval(
        """SELECT a.channel_id FROM dm_participants a
           JOIN dm_participants b ON b.channel_id = a.channel_id AND b.user_id = $2
           WHERE a.user_id = $1
           AND (SELECT count(*) FROM dm_participants c WHERE c.channel_id = a.channel_id) = 2
           LIMIT 1""",
        me.id, other,
    )
    if existing:
        return await dm_out(existing, me.id)
    cid = new_id()
    async with pool().acquire() as con, con.transaction():
        await con.execute("INSERT INTO channels (id, type) VALUES ($1, 'dm')", cid)
        await con.executemany("INSERT INTO dm_participants (channel_id, user_id) VALUES ($1, $2)", [(cid, me.id), (cid, other)])
    for u in (me.id, other):
        await hub.send([u], "dm_create", await dm_out(cid, u))
    return await dm_out(cid, me.id)



# ------------------------------------------------------------------ seus dados: exportar e apagar a conta
EXPORT_EVERY = 600  # uma exportação a cada 10 minutos por pessoa (junta todas as mensagens)
EXPORT_MESSAGES = 200_000
_last_export: dict[int, float] = {}
_delete_fails: dict[int, list[float]] = {}


def export_wait(user_id: int, now: float) -> int:
    """Segundos até poder exportar de novo (0 = pode)."""
    last = _last_export.get(user_id)
    return 0 if last is None or now - last >= EXPORT_EVERY else int(EXPORT_EVERY - (now - last)) + 1


def _iso(v: Any) -> str | None:
    return v.isoformat() if isinstance(v, datetime) else None


@router.get("/me/export")
async def export_me(me: Auth = CurrentUser) -> Response:
    """Tudo que o Call dos Games guarda sobre a pessoa, num arquivo JSON para baixar."""
    now = time.monotonic()
    wait = export_wait(me.id, now)
    if wait:
        raise err(429, f"Você acabou de exportar. Dá para pedir de novo em {max(1, wait // 60)} min.")
    _last_export[me.id] = now
    db = pool()
    u = await db.fetchrow(
        "SELECT username, display_name, email, bio, pronouns, accent, status, custom_status, created_at, "
        "password_hash IS NOT NULL AS has_password, google_sub IS NOT NULL AS has_google, avatar_id, banner_id, join_sound_id "
        "FROM users WHERE id = $1",
        me.id,
    )
    sessions = await db.fetch("SELECT user_agent, created_at, last_seen FROM sessions WHERE user_id = $1 ORDER BY created_at", me.id)
    servers = await db.fetch(
        "SELECT s.id, s.name, m.role, m.nickname, m.joined_at FROM members m JOIN servers s ON s.id = m.server_id WHERE m.user_id = $1 ORDER BY m.joined_at",
        me.id,
    )
    friends = await db.fetch(
        """SELECT u.username, f.status, f.created_at, f.requester_id = $1 AS sent
           FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
           WHERE f.requester_id = $1 OR f.addressee_id = $1 ORDER BY f.created_at""",
        me.id,
    )
    messages = await db.fetch(
        """SELECT m.id, m.content, m.forward_text, m.attachments, m.created_at, m.edited_at, c.name AS channel, c.type AS channel_type, s.name AS server
           FROM messages m JOIN channels c ON c.id = m.channel_id LEFT JOIN servers s ON s.id = c.server_id
           WHERE m.author_id = $1 AND m.kind = 'default' ORDER BY m.id LIMIT $2""",
        me.id,
        EXPORT_MESSAGES,
    )
    stickers = await db.fetch("SELECT name, file_id, created_at FROM stickers WHERE user_id = $1 ORDER BY created_at", me.id)
    emojis = await db.fetch("SELECT name, file_id, created_at FROM user_emojis WHERE user_id = $1 ORDER BY created_at", me.id)

    from .guardar import saved_ids  # aqui para não dar ciclo

    saved = await saved_ids(me.id)

    notes = await db.fetch(
        "SELECT u.username, n.text, n.updated_at FROM user_notes n JOIN users u ON u.id = n.target_id WHERE n.user_id = $1 ORDER BY n.updated_at", me.id
    )

    games = await db.fetch("SELECT name, last_at FROM played_games WHERE user_id = $1 ORDER BY last_at", me.id)
    gifs = await db.fetch("SELECT title, url FROM favorite_gifs WHERE user_id = $1 ORDER BY saved_at", me.id)

    selos = await db.fetch("SELECT event, year, earned_at FROM event_badges WHERE user_id = $1 AND earned_at IS NOT NULL ORDER BY year, event", me.id)

    from ..meus_dados import extras  # o resto: uso, preferências, coleção, Fantasy

    more = await extras(db, me.id, EXPORT_MESSAGES)

    def attachments(raw: Any) -> list[dict]:
        items = json.loads(raw) if isinstance(raw, str) else (raw or [])
        return [{"nome": a.get("name"), "url": file_url(int(a["id"])) if str(a.get("id", "")).isdigit() else a.get("url")} for a in items if isinstance(a, dict)]

    data = {
        "gerado_em": datetime.now(timezone.utc).isoformat(),
        "conta": {
            "id": sid(me.id),
            "usuario": u["username"],
            "nome": u["display_name"],
            "email": u["email"],
            "bio": u["bio"],
            "pronomes": u["pronouns"],
            "cor": u["accent"],
            "status": u["status"],
            "status_personalizado": u["custom_status"],
            "entra_com_senha": u["has_password"],
            "entra_com_google": u["has_google"],
            "criada_em": _iso(u["created_at"]),
            "foto": file_url(u["avatar_id"]),
            "banner": file_url(u["banner_id"]),
            "som_de_entrada": file_url(u["join_sound_id"]),
        },
        "sessoes": [{"aparelho": r["user_agent"], "desde": _iso(r["created_at"]), "visto_por_ultimo": _iso(r["last_seen"])} for r in sessions],
        "servidores": [{"id": sid(r["id"]), "nome": r["name"], "papel": r["role"], "apelido": r["nickname"], "entrou_em": _iso(r["joined_at"])} for r in servers],
        "amizades": [{"usuario": r["username"], "situacao": r["status"], "pedido_seu": r["sent"], "desde": _iso(r["created_at"])} for r in friends],
        "mensagens": [
            {
                "id": sid(r["id"]),
                "onde": f"{r['server']} / #{r['channel']}" if r["server"] else "conversa direta",
                "texto": r["content"],
                **({"encaminhada": r["forward_text"]} if r["forward_text"] is not None else {}),
                "anexos": attachments(r["attachments"]),
                "enviada_em": _iso(r["created_at"]),
                "editada_em": _iso(r["edited_at"]),
            }
            for r in messages
        ],
        "jogos": [{"nome": r["name"], "ultima_vez": _iso(r["last_at"])} for r in games],
        "gifs_favoritos": [{"titulo": r["title"], "url": r["url"]} for r in gifs],
        "selos_de_eventos": [{"evento": r["event"], "ano": r["year"], "em": _iso(r["earned_at"])} for r in selos],
        "anotacoes": [{"sobre": r["username"], "texto": r["text"], "em": _iso(r["updated_at"])} for r in notes],
        # só o número da mensagem: o texto é de quem escreveu
        "mensagens_salvas": [sid(m) for m in saved],
        "figurinhas": [{"nome": r["name"], "url": file_url(r["file_id"]), "desde": _iso(r["created_at"])} for r in stickers],
        "emojis": [{"nome": r["name"], "url": file_url(r["file_id"]), "desde": _iso(r["created_at"])} for r in emojis],
        **more,
    }
    if len(messages) == EXPORT_MESSAGES:
        data["aviso"] = f"Só as primeiras {EXPORT_MESSAGES} mensagens entraram no arquivo."
    body = json.dumps(data, ensure_ascii=False, indent=1)
    return Response(
        body,
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="call-dos-games-meus-dados.json"', "Cache-Control": "no-store"},
    )


class DeleteMeIn(BaseModel):
    password: str = ""
    # para conta sem senha (só Google): o nome de usuário, digitado
    confirm: str = ""


@router.post("/me/delete")
async def delete_me(body: DeleteMeIn, response: Response, me: Auth = CurrentUser) -> dict:
    """Apaga a conta de vez. Mensagens ficam nas conversas como "conta apagada"; perfil, amizades e coleção somem."""
    row = await pool().fetchrow("SELECT username, password_hash, avatar_id, banner_id, join_sound_id FROM users WHERE id = $1", me.id)
    if not row:
        raise err(404, "Conta não encontrada.")
    fails = [t for t in _delete_fails.get(me.id, []) if time.monotonic() - t < EXPORT_EVERY]
    if len(fails) >= 5:
        raise err(429, "Muitas tentativas. Espere uns minutos e tente de novo.")
    if row["password_hash"]:
        if not body.password or not check_password(row["password_hash"], body.password):
            _delete_fails[me.id] = [*fails, time.monotonic()]
            raise err(403, "Senha errada.")
    elif body.confirm.strip().lower() != row["username"].lower():
        raise err(400, "Digite seu nome de usuário para confirmar.")
    owned = [r["name"] for r in await pool().fetch("SELECT name FROM servers WHERE owner_id = $1 ORDER BY name", me.id)]
    if owned:
        # o banco apagaria o servidor junto com a conta: a pessoa decide antes o que fazer com ele
        raise err(409, "Antes de apagar a conta, passe a posse ou apague seus servidores: " + ", ".join(owned[:5]) + ("…" if len(owned) > 5 else "") + ".")
    personal = [f for f in (row["avatar_id"], row["banner_id"], row["join_sound_id"]) if f]
    async with pool().acquire() as con, con.transaction():
        await con.execute("DELETE FROM users WHERE id = $1", me.id)
        gone = await retire(con, personal)
    await sweep(gone)
    # derruba as conexões abertas da conta (o finally do gateway cuida da call e da presença)
    for ws in list(hub.sockets.get(me.id, ())):
        try:
            await ws.close(code=4001, reason="conta apagada")
        except Exception:
            pass
    _last_export.pop(me.id, None)
    response.delete_cookie("cdg_session", path="/", secure=settings.public_url.startswith("https://"), httponly=True, samesite="lax")
    return {"ok": True}
