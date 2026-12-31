"""Avisos de call, de minijogo e de amigo jogando: "Fulano entrou em Jogando", "Fulano começou um Stop", "Fulano está jogando X".

- Só avisa quando a call estava vazia (a primeira pessoa entra) e quando um minijogo começa.
- No máximo um aviso de cada tipo por call a cada 10 minutos, e nunca para quem já está nela ou não vê o canal.
- Amigo jogando: só para amigos, uma vez por jogo a cada 3 horas, e só se o jogo continuar aberto depois de uns segundos.
- Com o app aberto, vai pelo WebSocket (o app decide se mostra, conforme os silêncios do aparelho);
  nos aparelhos em que o app está fechado, vai por Web Push para quem ativou, respeitando os silêncios de cada um
  (com o PC aberto e o celular no bolso, chega nos dois).
"""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
import time
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..core import SESSION_DAYS, Auth, CurrentUser, err, fetch_user, parse_id, pool, settings, sid, user_out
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


async def recipients(cid: int, by: int, *, inside: bool = False) -> tuple[Any, list[int]]:
    """Canal (com nome do servidor) e quem pode ver o canal, tirando quem começou e quem já está na call
    (com inside=True, quem está na call também conta: é o caso da mensagem)."""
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
    in_call = set() if inside else set(hub.voice.get(cid, {}))
    view = set(ch["view_roles"] or [])
    out = [
        r["user_id"] for r in rows
        if r["user_id"] != by and r["user_id"] not in in_call and (not view or r["role"] != "member" or view & set(r["roles"]))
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
    if webpush.public_key():
        await _push(uids, data)
    return len(uids)


def face(user: dict) -> dict:
    """Quem aparece na foto do aviso (o aparelho desenha: foto redonda ou a inicial na cor da pessoa)."""
    return {"name": user["display_name"], "avatar": (user.get("avatar") or {}).get("still"), "accent": user.get("accent")}


def mute_button(channel_id: int | str, what: str = "canal") -> dict:
    """O botão Silenciar: qual canal e com quem falar (o service worker não sabe o endereço da API)."""
    return {"id": str(channel_id), "what": what, "api": settings.public_url}


async def _push(uids: list[int], data: dict) -> None:
    who = data["by"]["display_name"]
    title = f"🎮 {who} começou {data['game']}" if data["kind"] == "game" else f"🔊 {who} entrou em {data['channel_name']}"
    body = f"Na call {data['channel_name']} · {data['server_name']}" if data["kind"] == "game" else f"A call abriu em {data['server_name']}. Bora?"
    payload = json.dumps({"title": title, "body": body, "tag": f"call-{data['channel_id']}", "url": f"/app/s/{data['server_id']}/{data['channel_id']}",
                          "from": face(data["by"]), "mute": mute_button(data["channel_id"])}).encode()
    s, c = int(data["server_id"]), int(data["channel_id"])
    subs = await pool().fetch(
        f"""SELECT p.endpoint, p.p256dh, p.auth FROM push_subscriptions p JOIN users u ON u.id = p.user_id
           WHERE p.user_id = ANY($1::bigint[]) AND p.calls AND u.status <> 'dnd' AND {_CLOSED}
             AND NOT {muted_sql('muted_servers', 3)} AND NOT {muted_sql('muted_channels', 4)}""",
        uids, _open_now(), s, c,
    )
    await _deliver(subs, payload)


# só aparelho com sessão que ainda vale e com o app fechado (aberto, já recebe pelo WebSocket). Inscrição antiga, sem sessão,
# não diz quem autorizou: fica de fora até a pessoa ligar de novo
_CLOSED = f"""p.session_id <> ALL($2::bigint[]) AND EXISTS (
    SELECT 1 FROM sessions se WHERE se.id = p.session_id AND se.user_id = p.user_id
      AND se.created_at > now() - make_interval(days => {int(SESSION_DAYS)}))"""


def muted_sql(column: str, n: int) -> str:
    """O id do parâmetro n está em silêncio neste aparelho? Com hora marcada em mute_until (ms), só até ela."""
    return (
        f"(${n}::bigint = ANY(p.{column}) AND COALESCE((p.mute_until->>(${n}::bigint)::text)::bigint, 9223372036854775807)"
        " > (extract(epoch FROM now()) * 1000)::bigint)"
    )


def _open_now() -> list[int]:
    """Sessões com o app aberto."""
    return list(set(hub.session_of.values()))


async def _deliver(subs: list[Any], payload: bytes, ttl: int = 600) -> None:
    gate = asyncio.Semaphore(PUSH_PARALLEL)

    async def one(r: Any) -> int:
        async with gate:
            return await webpush.send(r["endpoint"], r["p256dh"], r["auth"], payload, ttl)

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


# ------------------------------------------------------------------ amigo começou um jogo no PC
PLAY_COOLDOWN = 3 * 3600  # o mesmo jogo da mesma pessoa
PLAY_SETTLE = 20.0  # abriu e fechou, ou trocou logo em seguida: não avisa
PLAY_QUIET_START = 300.0  # a API reiniciou: os apps contam de novo o jogo que já estava aberto
_started = time.monotonic()
_played: dict[tuple[int, str], float] = {}


def _play_ok(uid: int, game: str, now: float | None = None) -> bool:
    now = time.monotonic() if now is None else now
    key = (uid, game.lower())
    recent = now - _played.get(key, -1e9) < PLAY_COOLDOWN
    if recent:
        return False
    _played[key] = now
    if len(_played) > 5000:
        for k in [k for k, t in _played.items() if now - t > PLAY_COOLDOWN]:
            _played.pop(k, None)
    return now - _started >= PLAY_QUIET_START


async def friend_playing(uid: int, game: str) -> int:
    """Avisa os amigos. Devolve quantos foram avisados."""
    now = hub.games.get(uid)
    if not now or now.get("name") != game or not _play_ok(uid, game):
        return 0
    if not await pool().fetchval("SELECT share_playing FROM users WHERE id = $1", uid):
        return 0
    rows = await pool().fetch(
        """SELECT addressee_id AS id FROM friendships WHERE requester_id = $1 AND status = 'accepted'
           UNION SELECT requester_id FROM friendships WHERE addressee_id = $1 AND status = 'accepted'""",
        uid,
    )
    # quem está em "não perturbe" automático (jogando em tela cheia) também não recebe
    uids = [r["id"] for r in rows if hub.auto_status.get(r["id"]) != "dnd"]
    user = await fetch_user(uid) if uids else None
    if not user:
        return 0
    by = user_out(user)
    await hub.send([u for u in uids if hub.online(u)], "friend_playing", {"game": game, "by": by})
    if webpush.public_key():
        payload = json.dumps({"title": f"🎮 {by['display_name']} está jogando {game}", "body": "Chama para jogar junto?", "tag": f"jogo-{uid}", "url": "/app", "from": face(by)}).encode()
        subs = await pool().fetch(
            f"""SELECT p.endpoint, p.p256dh, p.auth FROM push_subscriptions p JOIN users u ON u.id = p.user_id
               WHERE p.user_id = ANY($1::bigint[]) AND p.friends AND u.status <> 'dnd' AND {_CLOSED}""",
            uids, _open_now(),
        )
        await _deliver(subs, payload)
    return len(uids)


def _game_started(uid: int, game: str) -> None:
    async def run() -> None:
        try:
            await asyncio.sleep(PLAY_SETTLE)
            if (hub.games.get(uid) or {}).get("name") == game:
                from .jogos_comum import remember  # noqa: PLC0415

                await remember(uid, game)
            await friend_playing(uid, game)
        except Exception:  # noqa: BLE001 — aviso nunca derruba o "jogando agora"
            log.exception("aviso de amigo jogando falhou")

    t = asyncio.create_task(run())
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


hub.on_game_start = _game_started


# ------------------------------------------------------------------ inscrição do aparelho
@router.get("/push/chave")
async def push_key() -> dict:
    return {"key": webpush.public_key()}


class SubIn(BaseModel):
    endpoint: str
    p256dh: str
    auth: str
    calls: bool = True
    friends: bool = True
    muted_servers: list[str] = []
    muted_channels: list[str] = []
    # id -> até quando (ms); quem não está aqui fica em silêncio até a pessoa tirar
    mute_until: dict[str, int] = {}
    # app antigo não manda: só liga a mensagem quando o aparelho sabe mostrar
    messages: bool = False
    mentions: bool = False
    hide_text: bool = False
    # a pessoa ligou os avisos agora, nesta conta. Sem isto, só atualiza o que a própria conta já autorizou
    opt_in: bool = False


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
    quiet = {str(i) for i in (*servers, *channels)}
    until = {k: v for k, v in body.mute_until.items() if k in quiet and 0 < v < 2**53}
    async with pool().acquire() as con, con.transaction():
        # trava a linha: ninguém troca o dono nem apaga entre conferir e gravar
        mine = await con.fetchval(
            "SELECT user_id = $2 AND session_id IS NOT NULL FROM push_subscriptions WHERE endpoint = $1 FOR UPDATE", body.endpoint, me.id
        )
        if not body.opt_in and not mine:
            return {"ok": True, "linked": False}
        if await con.fetchval("SELECT count(*) FROM push_subscriptions WHERE user_id = $1 AND endpoint <> $2", me.id, body.endpoint) >= 10:
            await con.execute(
                """DELETE FROM push_subscriptions WHERE endpoint =
                     (SELECT endpoint FROM push_subscriptions WHERE user_id = $1 AND endpoint <> $2 ORDER BY created_at LIMIT 1)""",
                me.id, body.endpoint,
            )
        await con.execute(
            """INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, calls, muted_servers, muted_channels, session_id, friends,
                 mute_until, messages, mentions, hide_text)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13)
               ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
                 calls = EXCLUDED.calls, muted_servers = EXCLUDED.muted_servers, muted_channels = EXCLUDED.muted_channels,
                 session_id = EXCLUDED.session_id, friends = EXCLUDED.friends, mute_until = EXCLUDED.mute_until,
                 messages = EXCLUDED.messages, mentions = EXCLUDED.mentions, hide_text = EXCLUDED.hide_text""",
            body.endpoint, me.id, body.p256dh, body.auth, body.calls, servers, channels, me.session_id, body.friends,
            json.dumps(until), body.messages, body.mentions, body.hide_text,
        )
    return {"ok": True, "linked": True}


MUTE_HOURS = 8  # o mesmo número de public/sw.js


class SilenceIn(BaseModel):
    endpoint: str = Field(max_length=1000)
    auth: str = Field(max_length=100)
    channel_id: str


@router.post("/push/silenciar")
async def silence(body: SilenceIn) -> dict:
    """Botão Silenciar do aviso, com o app fechado: ali não existe login. Quem prova que é o aparelho é o segredo
    da inscrição, que só ele e este servidor têm, e ele só serve para silenciar um canal neste aparelho."""
    cid = parse_id(body.channel_id)
    until = int((time.time() + MUTE_HOURS * 3600) * 1000)
    async with pool().acquire() as con, con.transaction():
        row = await con.fetchrow(
            "SELECT auth, muted_channels, mute_until FROM push_subscriptions WHERE endpoint = $1 AND session_id IS NOT NULL FOR UPDATE", body.endpoint
        )
        if not row or not hmac.compare_digest(row["auth"].encode(), body.auth.encode()):
            raise err(404, "Este aparelho não está inscrito nos avisos.")
        channels = list(row["muted_channels"])
        times = json.loads(row["mute_until"]) if isinstance(row["mute_until"], str) else dict(row["mute_until"])
        if cid in channels:
            now = times.get(str(cid))
            if now is None or now >= until:  # já está em silêncio por mais tempo: não encurta
                return {"ok": True, "until": now}
        elif len(channels) >= 2000:
            raise err(400, "Este aparelho já tem silêncios demais.")
        else:
            channels.append(cid)
        times[str(cid)] = until
        await con.execute(
            "UPDATE push_subscriptions SET muted_channels = $2, mute_until = $3::jsonb WHERE endpoint = $1", body.endpoint, channels, json.dumps(times)
        )
    return {"ok": True, "until": until}


class UnsubIn(BaseModel):
    endpoint: str


@router.post("/push/cancelar")
async def unsubscribe(body: UnsubIn, me: Auth = CurrentUser) -> dict:
    await pool().execute("DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2", body.endpoint, me.id)
    return {"ok": True}
