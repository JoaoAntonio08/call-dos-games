"""Gateway em tempo real (WebSocket): presença, mensagens novas, quem está em cada canal de voz.

Tudo em memória, num processo só. Para um grupo de amigos isso sobra; rode o uvicorn com 1 worker.
"""

from __future__ import annotations

import asyncio
import itertools
import json
import logging
import time
from typing import Any, Awaitable, Callable, Iterable

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from .core import parse_id, pool, settings, sid, user_from_token

log = logging.getLogger("realtime")
router = APIRouter()


CLIENT_KINDS = ("desktop", "web", "mobile")
# música, jogo do app e status automático são renovados pelos clientes a cada 2 minutos;
# sem renovação por mais que isso, o estado é velho (app travou, conexão caiu sem aviso) e some
ACTIVITY_TTL = 300


def client_kind(raw: object) -> str:
    """O que o app disse que é; qualquer outra coisa conta como site."""
    return raw if isinstance(raw, str) and raw in CLIENT_KINDS else "web"


class Hub:
    def __init__(self) -> None:
        self.sockets: dict[int, set[WebSocket]] = {}
        # de onde cada conexão veio: "desktop" (app de PC), "web" (site) ou "mobile" (celular)
        self.clients: dict[WebSocket, str] = {}
        # sessão de cada conexão: sessão encerrada derruba a conexão (drop_revoked_sessions)
        self.session_of: dict[WebSocket, int] = {}
        # canal de voz -> {usuário -> estado}
        self.voice: dict[int, dict[int, dict[str, Any]]] = {}
        # versão do acordo de clipe de cada call: muda a cada entrada, saída ou mudança de ideia (app/clipes.py)
        self.clip_turn: dict[int, int] = {}
        self._turns = itertools.count(1)
        self._clip_locks: dict[int, asyncio.Lock] = {}
        # o que o "DJ" está tocando em cada call (aparece como um participante a mais)
        self.music: dict[int, dict[str, Any]] = {}
        # controlador efetivo e autoria esperada de um item retirado da fila.
        # Esses metadados nunca são enviados aos clientes.
        self.music_controllers: dict[int, int] = {}
        self.music_expected: dict[int, tuple[str, int, float]] = {}
        self.user_voice: dict[int, int] = {}
        # o que cada um está jogando agora: a Steam tem preferência, depois o jogo que o app de Windows achou
        self.games: dict[int, dict[str, Any]] = {}
        self.steam_games: dict[int, dict[str, Any]] = {}
        # chamado quando alguém começa um jogo diferente (routes/avisos_call.py avisa os amigos)
        self.on_game_start: Callable[[int, str], None] | None = None
        self.app_games: dict[int, dict[str, Any]] = {}
        # o que cada um está ouvindo agora: a conta do Spotify ligada tem preferência, depois o app de Windows
        self.listening: dict[int, dict[str, Any]] = {}
        self.spotify_now: dict[int, dict[str, Any]] = {}
        self.app_music: dict[int, dict[str, Any]] = {}
        # status automático (ausente por estar parado, não perturbe jogando em tela cheia): só na memória
        self.auto_status: dict[int, str] = {}
        # o que cada conexão acha (mexendo aqui = None): a conexão caiu, a opinião dela sai junto
        self.auto_wants: dict[int, dict[Any, str | None]] = {}
        self.seen: dict[tuple[str, int], float] = {}

    def touch(self, kind: str, user_id: int) -> None:
        self.seen[(kind, user_id)] = time.time()

    async def expire_activity(self, now: float | None = None) -> None:
        """Tira música, jogo do app e status automático que pararam de ser renovados."""
        now = time.time() if now is None else now
        for (kind, uid), at in list(self.seen.items()):
            if now - at <= ACTIVITY_TTL:
                continue
            self.seen.pop((kind, uid), None)
            if kind == "app_music" and self.app_music.pop(uid, None):
                await self.update_listening(uid)
            elif kind == "app_games" and self.app_games.pop(uid, None):
                await self.update_game(uid)
            elif kind == "auto_status":
                self.auto_wants.pop(uid, None)
                if self.auto_status.pop(uid, None):
                    await self.broadcast_presence(uid)

    async def set_auto_want(self, user_id: int, ws: Any, want: str | None, *, gone: bool = False) -> None:
        """Junta o que cada conexão diz: não perturbe se alguma está em tela cheia; ausente só se todas estão paradas."""
        wants = self.auto_wants.setdefault(user_id, {})
        if gone:
            wants.pop(ws, None)
        else:
            wants[ws] = want
            self.touch("auto_status", user_id)
        values = list(wants.values())
        final = "dnd" if "dnd" in values else ("idle" if values and all(v == "idle" for v in values) else None)
        if not wants:
            self.auto_wants.pop(user_id, None)
            self.seen.pop(("auto_status", user_id), None)
        if self.auto_status.get(user_id) != final:
            if final:
                self.auto_status[user_id] = final
            else:
                self.auto_status.pop(user_id, None)
            if self.online(user_id):
                await self.broadcast_presence(user_id)

    async def drop_desktop_activity(self, user_id: int) -> None:
        """Música e jogo vêm só do app de PC: sem nenhuma conexão dele, somem."""
        self.seen.pop(("app_games", user_id), None)
        self.seen.pop(("app_music", user_id), None)
        if self.app_games.pop(user_id, None):
            await self.update_game(user_id)
        if self.app_music.pop(user_id, None):
            await self.update_listening(user_id)

    async def update_game(self, user_id: int) -> None:
        """Recalcula o "jogando agora" da pessoa e avisa quem conhece ela, se mudou."""
        g = self.steam_games.get(user_id) or self.app_games.get(user_id)
        # invisível não conta o que está jogando (some para todos e volta ao sair do invisível)
        if g and await self.invisible_among([user_id]):
            g = None
        prev = self.games.get(user_id)
        if isinstance(g, dict) and isinstance(prev, dict):
            # mesmo jogo de antes: mantém a hora em que começou (o "há 2 h" do Ativo agora)
            if {k: v for k, v in prev.items() if k != "since"} == g:
                return
        elif g == prev:
            return
        if isinstance(g, dict):
            g = {**g, "since": int(time.time() * 1000)}
        if g:
            self.games[user_id] = g
        else:
            self.games.pop(user_id, None)
        await self.to_audience(user_id, "game", {"user_id": sid(user_id), "game": g})
        name = g.get("name") if isinstance(g, dict) else ""
        if name and self.on_game_start and name != (prev or {}).get("name"):
            self.on_game_start(user_id, name)

    async def update_listening(self, user_id: int) -> None:
        """Recalcula o "ouvindo agora" da pessoa e avisa quem conhece ela, se mudou."""
        m = self.spotify_now.get(user_id) or self.app_music.get(user_id)
        # invisível não conta o que está ouvindo (some para todos e volta ao sair do invisível)
        if m and await self.invisible_among([user_id]):
            m = None
        if m == self.listening.get(user_id):
            return
        if m:
            self.listening[user_id] = m
        else:
            self.listening.pop(user_id, None)
        await self.to_audience(user_id, "listening", {"user_id": sid(user_id), "listening": m})

    # ---------------- presença
    def online(self, user_id: int) -> bool:
        return bool(self.sockets.get(user_id))

    def client_of(self, user_id: int) -> str | None:
        """Por onde a pessoa está: app de PC ganha do site, que ganha do celular (o celular só aparece se for o único)."""
        kinds = {self.clients.get(ws, "web") for ws in self.sockets.get(user_id, ())}
        for k in CLIENT_KINDS:
            if k in kinds:
                return k
        return None

    def public_client(self, user_id: int, status: str) -> str | None:
        """Por onde a pessoa está, como os outros podem ver: quem está invisível não conta (nem que está on)."""
        return None if status == "invisible" else self.client_of(user_id)

    async def invisible_among(self, user_ids: list[int]) -> set[int]:
        if not user_ids:
            return set()
        rows = await pool().fetch("SELECT id FROM users WHERE id = ANY($1::bigint[]) AND status = 'invisible'", user_ids)
        return {r["id"] for r in rows}

    async def visible_clients(self, user_id: int) -> dict[str, str]:
        """Foto inicial do hello: mesma regra dos eventos de presença (invisível fica de fora, menos você mesmo)."""
        audience = await self.audience_of(user_id)
        online = {uid: c for uid in audience if (c := self.client_of(uid))}
        hidden = await self.invisible_among([uid for uid in online if uid != user_id])
        return {sid(uid): c for uid, c in online.items() if uid not in hidden}

    def presence(self, user_id: int, chosen: str) -> str:
        if not self.online(user_id) or chosen == "invisible":
            return "offline"
        # o automático só vale para quem está "online"; quem escolheu ausente/não perturbe fica como escolheu
        if chosen == "online" and (auto := self.auto_status.get(user_id)):
            return auto
        return chosen

    # ---------------- envio
    async def send(self, user_ids: Iterable[int], event: str, data: Any) -> None:
        msg = json.dumps({"t": event, "d": data}, default=str)
        dead: list[tuple[int, WebSocket]] = []
        for uid in set(user_ids):
            for ws in list(self.sockets.get(uid, ())):
                try:
                    await ws.send_text(msg)
                except Exception:
                    dead.append((uid, ws))
        for uid, ws in dead:
            self.sockets.get(uid, set()).discard(ws)

    async def drop_revoked_sessions(self) -> int:
        """Fecha as conexões de sessões encerradas. A checagem a cada mensagem não pega quem só escuta."""
        open_now = dict(self.session_of)
        if not open_now:
            return 0
        rows = await pool().fetch("SELECT id FROM sessions WHERE id = ANY($1::bigint[])", list(set(open_now.values())))
        alive = {r["id"] for r in rows}
        dead = [ws for ws, session in open_now.items() if session not in alive]
        # para de entregar já, antes de fechar: fechar pode demorar ou falhar
        for people in self.sockets.values():
            people.difference_update(dead)

        async def close(ws: WebSocket) -> None:
            try:
                await asyncio.wait_for(ws.close(code=4001, reason="auth"), timeout=5)
            except Exception:  # noqa: BLE001 — já tinha caído
                pass

        await asyncio.gather(*(close(ws) for ws in dead))
        for ws in dead:
            self.session_of.pop(ws, None)
        return len(dead)

    async def to_server(self, server_id: int, event: str, data: Any) -> None:
        rows = await pool().fetch("SELECT user_id FROM members WHERE server_id = $1", server_id)
        await self.send((r["user_id"] for r in rows), event, data)

    async def to_channel(self, channel_id: int, event: str, data: Any) -> None:
        row = await pool().fetchrow("SELECT server_id FROM channels WHERE id = $1", channel_id)
        if not row:
            return
        if row["server_id"] is not None:
            from .perms import channel_viewers  # noqa: PLC0415

            viewers = await channel_viewers(channel_id)
            if viewers is None:
                await self.to_server(row["server_id"], event, data)
            else:
                await self.send(viewers, event, data)
        else:
            rows = await pool().fetch("SELECT user_id FROM dm_participants WHERE channel_id = $1", channel_id)
            await self.send((r["user_id"] for r in rows), event, data)

    async def audience_of(self, user_id: int) -> set[int]:
        """Quem enxerga esse usuário: colegas de servidor, amigos e conversas diretas."""
        rows = await pool().fetch(
            """
            SELECT m2.user_id AS id FROM members m1 JOIN members m2 ON m2.server_id = m1.server_id WHERE m1.user_id = $1
            UNION SELECT addressee_id FROM friendships WHERE requester_id = $1 AND status = 'accepted'
            UNION SELECT requester_id FROM friendships WHERE addressee_id = $1 AND status = 'accepted'
            UNION SELECT d2.user_id FROM dm_participants d1 JOIN dm_participants d2 ON d2.channel_id = d1.channel_id WHERE d1.user_id = $1
            """,
            user_id,
        )
        out = {r["id"] for r in rows}
        out.add(user_id)
        return out

    async def to_audience(self, user_id: int, event: str, data: Any) -> None:
        await self.send(await self.audience_of(user_id), event, data)

    async def visible_games(self, user_id: int) -> dict[str, dict[str, Any]]:
        audience = await self.audience_of(user_id)
        return {sid(uid): game for uid, game in self.games.items() if uid in audience}

    async def visible_listening(self, user_id: int) -> dict[str, dict[str, Any]]:
        audience = await self.audience_of(user_id)
        return {sid(uid): m for uid, m in self.listening.items() if uid in audience}

    async def broadcast_presence(self, user_id: int) -> None:
        row = await pool().fetchrow("SELECT status, custom_status FROM users WHERE id = $1", user_id)
        if not row:
            return
        await self.to_audience(
            user_id,
            "presence",
            {
                "user_id": sid(user_id),
                "status": self.presence(user_id, row["status"]),
                "custom_status": row["custom_status"],
                # quem está invisível não conta por onde está
                "client": self.public_client(user_id, row["status"]),
            },
        )

    # ---------------- voz
    def clip_lock(self, channel_id: int) -> asyncio.Lock:
        """Publicar um clipe e mexer em quem está na call (ou no que aceitou) nunca acontecem ao mesmo tempo."""
        if len(self._clip_locks) > 500:
            for cid in [c for c, k in self._clip_locks.items() if not k.locked() and c not in self.voice and c != channel_id]:
                del self._clip_locks[cid]
        return self._clip_locks.setdefault(channel_id, asyncio.Lock())

    def clip_busy(self, channel_id: int) -> bool:
        """Tem um clipe desta call sendo gravado agora?"""
        k = self._clip_locks.get(channel_id)
        return bool(k and k.locked())

    def clip_changed(self, channel_id: int) -> None:
        self.clip_turn[channel_id] = next(self._turns)

    def voice_snapshot(self, channel_ids: Iterable[int] | None = None) -> dict[str, list[dict[str, Any]]]:
        ids = self.voice.keys() if channel_ids is None else channel_ids
        return {
            str(cid): [{"user_id": sid(uid), **st} for uid, st in self.voice.get(cid, {}).items()]
            for cid in ids
            if self.voice.get(cid)
        }

    def music_snapshot(self, channel_ids: Iterable[int] | None = None) -> dict[str, dict[str, Any]]:
        ids = self.music.keys() if channel_ids is None else channel_ids
        return {str(cid): self.music[cid] for cid in ids if cid in self.music}

    def expect_music(self, channel_id: int, video_id: str, owner_id: int) -> None:
        """Registra por pouco tempo a autoria confiável de um item iniciado pela fila."""
        self.music_expected[channel_id] = (video_id, owner_id, time.monotonic() + 30)

    def consume_expected_music(self, channel_id: int, video_id: str) -> int | None:
        expected = self.music_expected.get(channel_id)
        if not expected:
            return None
        expected_video, owner_id, expires_at = expected
        if expires_at < time.monotonic():
            self.music_expected.pop(channel_id, None)
            return None
        if expected_video != video_id:
            return None
        self.music_expected.pop(channel_id, None)
        return owner_id

    async def set_music(self, channel_id: int, music: dict[str, Any] | None) -> None:
        if music is None:
            self.music_controllers.pop(channel_id, None)
            self.music_expected.pop(channel_id, None)
            if self.music.pop(channel_id, None) is None:
                return
        else:
            self.music[channel_id] = music
        await self.to_channel(channel_id, "music_state", {"channel_id": sid(channel_id), "music": music})

    async def set_voice(self, user_id: int, channel_id: int | None, state: dict[str, Any]) -> None:
        old = self.user_voice.get(user_id)
        if old is not None and old != channel_id:
            async with self.clip_lock(old):
                if self.voice.get(old, {}).pop(user_id, None) is not None:
                    self.clip_changed(old)
            if not self.voice.get(old):
                self.voice.pop(old, None)
                self.clip_turn.pop(old, None)
                await self.set_music(old, None)  # call vazia: o DJ sai junto
                from .routes import radio  # aqui para não dar ciclo

                radio.reset(old)  # e o rádio recomeça do zero (e ligado) na próxima
            await self._announce_voice(old)
            self.user_voice.pop(user_id, None)
        if channel_id is not None:
            # primeira pessoa numa call vazia: avisa a turma (com limite; quem cuida é avisos_call)
            opened = old != channel_id and not self.voice.get(channel_id)
            mods = await self._mods(channel_id, user_id)
            prev = self.voice.setdefault(channel_id, {}).get(user_id, {})
            new = {
                # mutado/ensurdecido por um admin e volume para todos
                "smute": mods["mute"],
                "sdeaf": mods["deaf"],
                "gain": mods["gain"],
                # sem poder transmitir tela/câmera (passou do limite ou foi restringido)
                "noshare": mods.get("noshare", False),
                "mic": bool(state.get("mic", True)) and not mods["mute"],
                "deaf": bool(state.get("deaf", False)) or mods["deaf"],
                "video": bool(state.get("video", False)),
                "stream": bool(state.get("stream", False)),
                # aceita entrar nos clipes, inclusive o de risada (quem não aceita fica de fora deles)
                "laugh": bool(state.get("laugh", False)),
                # "já volto": saiu um instante (volta sozinho quando a pessoa fala)
                "away": bool(state.get("away", False)),
                # "só escutando": está ali ouvindo, sem falar (fone no quadro)
                "listen": bool(state.get("listen", False)),
                "since": prev.get("since", int(time.time() * 1000)),
            }
            if prev.get("laugh") == new["laugh"]:
                self.voice[channel_id][user_id] = new
            else:  # entrou agora ou mudou de ideia sobre o clipe
                async with self.clip_lock(channel_id):
                    self.voice.setdefault(channel_id, {})[user_id] = new
                    self.clip_changed(channel_id)
            self.user_voice[user_id] = channel_id
            await self._announce_voice(channel_id)
            if opened:
                from .routes import avisos_call  # noqa: PLC0415 — aqui para não dar ciclo

                avisos_call.schedule("call", channel_id, user_id)

    async def laugh_off(self, user_id: int) -> None:
        """Não quer mais entrar nos clipes: a call em que a pessoa está fica sabendo na hora."""
        cid = self.user_voice.get(user_id)
        st = self.voice.get(cid, {}).get(user_id) if cid is not None else None
        if st and st.get("laugh"):
            await self.set_voice(user_id, cid, {**st, "laugh": False})

    async def _mods(self, channel_id: int, user_id: int) -> dict[str, Any]:
        from .routes.voz import mods_of  # noqa: PLC0415

        return await mods_of(await pool().fetchval("SELECT server_id FROM channels WHERE id = $1", channel_id), user_id)

    async def refresh_mods(self, channel_id: int, user_id: int, mods: dict[str, Any]) -> None:
        st = self.voice.get(channel_id, {}).get(user_id)
        if st is None:
            return
        st.update({"smute": mods["mute"], "sdeaf": mods["deaf"], "gain": mods["gain"], "noshare": mods.get("noshare", False)})
        if mods.get("noshare"):
            st["video"] = False
            st["stream"] = False
        if mods["mute"]:
            st["mic"] = False
        if mods["deaf"]:
            st["deaf"] = True
        await self._announce_voice(channel_id)

    async def _announce_voice(self, channel_id: int) -> None:
        members = [{"user_id": sid(uid), **st} for uid, st in self.voice.get(channel_id, {}).items()]
        await self.to_channel(channel_id, "voice_state", {"channel_id": sid(channel_id), "members": members})


hub = Hub()


def websocket_origin_allowed(origin: str | None) -> bool:
    # Clientes nativos não enviam Origin. Navegadores sempre enviam e precisam estar na allowlist.
    return not origin or origin.rstrip("/") in settings.ws_origins


async def websocket_session_valid(token: str, user_id: int) -> bool:
    """A revogação de uma sessão também encerra o gateway já conectado."""
    found = await user_from_token(token)
    return bool(found and found[0] == user_id)


async def can_access_channel(user_id: int, channel_id: int) -> dict | None:
    row = await pool().fetchrow(
        """
        SELECT c.id, c.server_id, c.type, c.name, c.send_roles, c.slow_seconds,
               (c.server_id IS NULL OR cardinality(c.send_roles) = 0
                OR EXISTS (SELECT 1 FROM members m WHERE m.server_id = c.server_id AND m.user_id = $2 AND m.role IN ('owner', 'admin'))
                OR EXISTS (SELECT 1 FROM member_roles mr WHERE mr.server_id = c.server_id AND mr.user_id = $2 AND mr.role_id = ANY(c.send_roles))
               ) AS can_send
        FROM channels c
        WHERE c.id = $1 AND (
            (c.server_id IS NOT NULL AND EXISTS (SELECT 1 FROM members m WHERE m.server_id = c.server_id AND m.user_id = $2)
             AND (cardinality(c.view_roles) = 0
                  OR EXISTS (SELECT 1 FROM members m WHERE m.server_id = c.server_id AND m.user_id = $2 AND m.role IN ('owner', 'admin'))
                  OR EXISTS (SELECT 1 FROM member_roles mr WHERE mr.server_id = c.server_id AND mr.user_id = $2 AND mr.role_id = ANY(c.view_roles))))
            OR (c.server_id IS NULL AND EXISTS (SELECT 1 FROM dm_participants d WHERE d.channel_id = c.id AND d.user_id = $2))
        )
        """,
        channel_id,
        user_id,
    )
    return dict(row) if row else None


async def _cleanup(step: Awaitable[Any]) -> None:
    """Um passo da limpeza que falha (banco fora do ar) não impede os seguintes."""
    try:
        await step
    except Exception as e:  # noqa: BLE001
        log.warning("limpeza da conexão: um passo falhou (%s)", type(e).__name__)


@router.websocket("/gateway")
async def gateway(ws: WebSocket) -> None:
    if not websocket_origin_allowed(ws.headers.get("origin")):
        await ws.close(code=1008, reason="origin")
        return
    await ws.accept()
    # 1ª mensagem precisa ser {"op": "auth", "token": "..."} (o token não vai na URL para não cair em log)
    try:
        first = json.loads(await asyncio.wait_for(ws.receive_text(), timeout=10))
        auth_token = str(first.get("token", "")) if first.get("op") == "auth" else ""
        found = await user_from_token(auth_token) if auth_token else None
    except Exception:
        found = None
    if not found:
        try:
            await ws.close(code=4001, reason="auth")
        except (WebSocketDisconnect, RuntimeError):
            pass
        return
    user_id, session_id = found
    was_online = hub.online(user_id)
    was_client = hub.client_of(user_id)
    hub.clients[ws] = client_kind(first.get("client"))
    hub.session_of[ws] = session_id
    hub.sockets.setdefault(user_id, set()).add(ws)
    # daqui em diante a conexão está registrada: qualquer saída, até no meio do hello, passa pela limpeza
    try:
        await pool().execute("UPDATE sessions SET client = $1, last_seen = now() WHERE id = $2", hub.clients[ws], session_id)
        # o hello já leva quem está em call: o que mudou entre o /bootstrap e a conexão não se perde
        rows = await pool().fetch(
            """SELECT c.id FROM channels c JOIN members m ON m.server_id = c.server_id
               WHERE m.user_id = $1 AND c.type = 'voice'
               UNION SELECT channel_id FROM dm_participants WHERE user_id = $1""",
            user_id,
        )
        visible_channels = []
        for row in rows:
            cid = int(row["id"])
            if await can_access_channel(user_id, cid):
                visible_channels.append(cid)
        voice = hub.voice_snapshot(visible_channels)
        games = await hub.visible_games(user_id)
        listening = await hub.visible_listening(user_id)
        music = hub.music_snapshot(visible_channels)
        from .routes.discord import discord_voice_snapshot  # noqa: PLC0415 (evita import circular)

        dvoice = discord_voice_snapshot(visible_channels)
        clients = await hub.visible_clients(user_id)
        await ws.send_text(
            json.dumps(
                {"t": "hello", "d": {"user_id": sid(user_id), "voice": voice, "music": music, "games": games, "listening": listening, "discord_voice": dvoice, "clients": clients}}
            )
        )
        if not was_online or hub.client_of(user_id) != was_client:
            await hub.broadcast_presence(user_id)

        while True:
            raw_text = await ws.receive_text()
            if not await websocket_session_valid(auth_token, user_id):
                await ws.close(code=4001, reason="auth")
                break
            try:
                await handle(user_id, ws, json.loads(raw_text))
            except WebSocketDisconnect:
                raise
            except Exception:
                continue  # mensagem ruim não derruba a conexão
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        before = hub.client_of(user_id)
        listed = ws in hub.sockets.get(user_id, ())  # sessão encerrada ou envio que falhou já tirou da lista
        hub.sockets.get(user_id, set()).discard(ws)
        hub.clients.pop(ws, None)
        hub.session_of.pop(ws, None)
        if hub.online(user_id) and (not listed or hub.client_of(user_id) != before):
            await _cleanup(hub.broadcast_presence(user_id))
        # o status automático que esta conexão pedia sai com ela
        if ws in hub.auto_wants.get(user_id, {}):
            await _cleanup(hub.set_auto_want(user_id, ws, None, gone=True))
        # música e jogo pertencem ao app de PC: o último dele saiu, eles saem junto
        if hub.online(user_id) and not any(hub.clients.get(s) == "desktop" for s in hub.sockets.get(user_id, ())):
            await _cleanup(hub.drop_desktop_activity(user_id))
        if not hub.online(user_id):
            hub.sockets.pop(user_id, None)
            hub.auto_status.pop(user_id, None)
            hub.auto_wants.pop(user_id, None)
            hub.seen.pop(("auto_status", user_id), None)
            await _cleanup(hub.set_voice(user_id, None, {}))
            await _cleanup(hub.broadcast_presence(user_id))
            # jogo e música do app só valem enquanto o app está conectado; a do Spotify some sozinha
            await _cleanup(hub.drop_desktop_activity(user_id))


async def handle(user_id: int, ws: WebSocket, msg: dict) -> None:
    op = msg.get("op")
    if op == "ping":
        await ws.send_text('{"t":"pong","d":null}')
    elif op == "auto_status":
        want = msg.get("status")
        want = want if want in ("idle", "dnd") else None
        await hub.set_auto_want(user_id, ws, want)
    elif op == "typing":
        cid = parse_id(msg.get("channel_id"))
        if await can_access_channel(user_id, cid):
            await hub.to_channel(cid, "typing", {"channel_id": sid(cid), "user_id": sid(user_id)})
    elif op == "voice":
        raw = msg.get("channel_id")
        if raw is None:
            await hub.set_voice(user_id, None, {})
        else:
            cid = parse_id(raw)
            ch = await can_access_channel(user_id, cid)
            if ch and ch["type"] in ("voice", "dm"):
                # o aceite que vale é o da conta, não o que o aparelho diz
                laugh = bool(msg.get("laugh")) and bool(await pool().fetchval("SELECT laugh_ok FROM users WHERE id = $1", user_id))
                await hub.set_voice(user_id, cid, {**msg, "laugh": laugh})


async def activity_loop() -> None:
    """De minuto em minuto, apaga atividade que ninguém renovou."""
    while True:
        await asyncio.sleep(60)
        try:
            await hub.drop_revoked_sessions()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001
            pass
        try:
            await hub.expire_activity()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001
            pass
