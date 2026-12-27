"""Ouvindo agora: a música que a pessoa está ouvindo aparece para a turma (lista de membros e perfil).

Duas fontes, como o "jogando agora":
- o app de Windows lê a sessão de mídia do sistema (Spotify, Deezer, Apple Music, TIDAL, Amazon Music,
  YouTube Music ou SoundCloud no navegador) e manda aqui só título, artista e o nome do app;
- a conta do Spotify ligada (opcional, funciona também no celular): o servidor consulta a música atual.
Nada disso é gravado: fica só na memória enquanto toca.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import math
import re
import secrets
import time
from email.utils import parsedate_to_datetime
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Cookie
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from ..cofre import seal, unseal
from ..core import Auth, CurrentUser, err, pool, settings, user_from_token
from ..realtime import hub

router = APIRouter()

APPS = ("Spotify", "Deezer", "Apple Music", "TIDAL", "Amazon Music", "YouTube Music", "SoundCloud", "Media Player", "")
SPOTIFY_POLL = 30
SPOTIFY_SCOPE = "user-read-currently-playing"
STATE_TTL = 600
TOKEN_LABEL = "spotify-refresh"
PAUSE_MAX = 3600


def _clean(text: str | None, size: int) -> str:
    return re.sub(r"\s+", " ", text or "").strip()[:size]


# ------------------------------------------------------------------ app de Windows
class MusicIn(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    artist: str | None = Field(default=None, max_length=200)
    app: str | None = Field(default=None, max_length=30)


@router.put("/me/ouvindo")
async def set_app_music(body: MusicIn, me: Auth = CurrentUser) -> dict:
    """O app de Windows avisa a música que está tocando no PC (some quando o app desconecta ou a música para)."""
    title = _clean(body.title, 100)
    if title:
        app = body.app if body.app in APPS else ""
        hub.app_music[me.id] = {"title": title, "artist": _clean(body.artist, 100), "app": app, "source": "app"}
        hub.touch("app_music", me.id)
    else:
        hub.app_music.pop(me.id, None)
        hub.seen.pop(("app_music", me.id), None)
    await hub.update_listening(me.id)
    return {"listening": hub.listening.get(me.id)}


# ------------------------------------------------------------------ conta do Spotify (opcional)
def _redirect_uri() -> str:
    return f"{settings.public_url}/spotify/callback"


def _state_for(user_id: int) -> str:
    """Estado assinado do OAuth: diz de quem é o pedido e vence em 10 minutos (vale com vários processos)."""
    body = f"{user_id}.{int(time.time()) + STATE_TTL}.{secrets.token_urlsafe(8)}"
    mac = hmac.new(settings.jwt_secret.encode(), f"spotify:{body}".encode(), hashlib.sha256).hexdigest()[:32]
    return f"{body}.{mac}"


def _user_of_state(state: str) -> int | None:
    try:
        uid, exp, nonce, mac = state.split(".")
        good = hmac.new(settings.jwt_secret.encode(), f"spotify:{uid}.{exp}.{nonce}".encode(), hashlib.sha256).hexdigest()[:32]
        if not hmac.compare_digest(good, mac) or int(exp) < time.time():
            return None
        return int(uid)
    except ValueError:
        return None


def _basic() -> str:
    raw = f"{settings.spotify_client_id}:{settings.spotify_client_secret}".encode()
    return "Basic " + base64.b64encode(raw).decode()


@router.get("/me/spotify")
async def spotify_status(me: Auth = CurrentUser) -> dict:
    linked = await pool().fetchval("SELECT 1 FROM spotify_links WHERE user_id = $1", me.id)
    return {"available": bool(settings.spotify_client_id and settings.spotify_client_secret), "linked": bool(linked)}


@router.post("/me/spotify/link")
async def spotify_link(me: Auth = CurrentUser) -> dict:
    if not (settings.spotify_client_id and settings.spotify_client_secret):
        raise err(503, "O Spotify ainda não foi configurado neste servidor.")
    q = urlencode(
        {
            "client_id": settings.spotify_client_id,
            "response_type": "code",
            "redirect_uri": _redirect_uri(),
            "scope": SPOTIFY_SCOPE,
            "state": _state_for(me.id),
        }
    )
    return {"url": f"https://accounts.spotify.com/authorize?{q}"}


@router.get("/spotify/callback")
async def spotify_callback(
    code: str = "", state: str = "", error: str = "", cdg_session: str | None = Cookie(default=None)
) -> RedirectResponse:
    back = f"{settings.frontend_url}/app"
    uid = _user_of_state(state)
    # link de vinculação mandado por outra pessoa: se este navegador está logado em outra conta, recusa.
    # Sem cookie segue valendo, porque o app de PC abre o Spotify no navegador comum.
    who = await user_from_token(cdg_session) if isinstance(cdg_session, str) and cdg_session else None
    if uid is not None and who and who[0] != uid:
        uid = None
    if error or not code or uid is None:
        return RedirectResponse(f"{back}?spotify=erro", status_code=303)
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.post(
                "https://accounts.spotify.com/api/token",
                data={"grant_type": "authorization_code", "code": code, "redirect_uri": _redirect_uri()},
                headers={"Authorization": _basic()},
            )
        refresh = r.json().get("refresh_token") if r.status_code == 200 else None
    except Exception:
        refresh = None
    if not refresh:
        return RedirectResponse(f"{back}?spotify=erro", status_code=303)
    await pool().execute(
        """INSERT INTO spotify_links (user_id, refresh_token) VALUES ($1, $2)
           ON CONFLICT (user_id) DO UPDATE SET refresh_token = EXCLUDED.refresh_token, linked_at = now()""",
        uid,
        seal(refresh, TOKEN_LABEL),
    )
    _tokens.pop(uid, None)
    return RedirectResponse(f"{back}?spotify=ok", status_code=303)


@router.delete("/me/spotify")
async def spotify_unlink(me: Auth = CurrentUser) -> dict:
    # mesma trava da renovação: nada renovado no meio do caminho ressuscita o vínculo
    async with _lock(me.id):
        await pool().execute("DELETE FROM spotify_links WHERE user_id = $1", me.id)
        _tokens.pop(me.id, None)
        if hub.spotify_now.pop(me.id, None):
            await hub.update_listening(me.id)
    return {"ok": True}


# token de acesso de cada um (vale 1 hora) e quando dá para perguntar de novo depois de um 429
_tokens: dict[int, tuple[str, float]] = {}
_pause = {"until": 0.0}
_locks: dict[int, asyncio.Lock] = {}


def _lock(uid: int) -> asyncio.Lock:
    return _locks.setdefault(uid, asyncio.Lock())


def _wait_for(value: str | None) -> float:
    """Retry-After do Spotify em segundos (aceita número ou data HTTP; padrão 60, entre 1 s e 1 hora)."""
    raw = (value or "").strip()
    secs: float | None = None
    if raw:
        try:
            secs = float(raw)
        except ValueError:
            try:
                when = parsedate_to_datetime(raw)
                secs = when.timestamp() - time.time() if when.tzinfo else None
            except (TypeError, ValueError, IndexError, OverflowError):
                secs = None
    if secs is None or not math.isfinite(secs):
        return 60.0
    return min(max(secs, 1.0), float(PAUSE_MAX))


class Revoked(Exception):
    """A pessoa tirou o acesso lá no Spotify (ou o token guardado não abre mais). Leva o valor guardado agora."""

    def __init__(self, stored: str) -> None:
        super().__init__("revogado")
        self.stored = stored


async def _forget(uid: int, stored: str) -> None:
    # só apaga o vínculo que estava sendo usado: se a pessoa ligou de novo nesse meio tempo, fica o novo
    await pool().execute("DELETE FROM spotify_links WHERE user_id = $1 AND refresh_token = $2", uid, stored)
    _tokens.pop(uid, None)


async def _access(c: httpx.AsyncClient, uid: int, stored: str) -> str | None:
    """Token de acesso válido. Revoked = desfazer o vínculo; None = falha passageira (tenta na próxima)."""
    tok = _tokens.get(uid)
    if tok and tok[1] > time.time() + 30:
        return tok[0]
    refresh, legacy = unseal(stored, TOKEN_LABEL)
    if refresh is None:
        raise Revoked(stored)
    if legacy:
        # gravado antes da cifra: guarda cifrado agora (se a linha mudou nesse meio tempo, não mexe)
        sealed = seal(refresh, TOKEN_LABEL)
        done = await pool().execute("UPDATE spotify_links SET refresh_token = $1 WHERE user_id = $2 AND refresh_token = $3", sealed, uid, stored)
        if str(done).endswith(" 1"):
            stored = sealed
    r = await c.post("https://accounts.spotify.com/api/token", data={"grant_type": "refresh_token", "refresh_token": refresh}, headers={"Authorization": _basic()})
    if r.status_code == 429:
        _pause["until"] = time.time() + _wait_for(r.headers.get("Retry-After"))
        return None
    if r.status_code == 400:
        try:
            code = r.json().get("error")
        except ValueError:
            code = None
        # só "invalid_grant" quer dizer acesso revogado; outro 400 (cliente mal configurado etc.) não apaga nada
        if code == "invalid_grant":
            raise Revoked(stored)
        return None
    if r.status_code != 200:
        return None
    data = r.json()
    if data.get("refresh_token") and data["refresh_token"] != refresh:
        await pool().execute(
            "UPDATE spotify_links SET refresh_token = $1 WHERE user_id = $2 AND refresh_token = $3", seal(data["refresh_token"], TOKEN_LABEL), uid, stored,
        )
    _tokens[uid] = (data["access_token"], time.time() + int(data.get("expires_in", 3600)))
    return data["access_token"]


def now_of(data: dict[str, Any]) -> dict[str, Any] | None:
    """Resposta do "currently-playing" do Spotify -> o que mostrar (None se nada está tocando)."""
    item = data.get("item") or {}
    if not data.get("is_playing") or data.get("currently_playing_type") not in ("track", "episode") or not item.get("name"):
        return None
    artists = ", ".join(a.get("name", "") for a in item.get("artists") or [] if a.get("name"))
    if not artists and item.get("show"):
        artists = item["show"].get("name", "")
    return {"title": _clean(item["name"], 100), "artist": _clean(artists, 100), "app": "Spotify", "source": "spotify"}


async def _poll_one(c: httpx.AsyncClient, uid: int) -> None:
    """Consulta uma conta. Erro aqui não atrapalha as outras."""
    async with _lock(uid):
        stored = await pool().fetchval("SELECT refresh_token FROM spotify_links WHERE user_id = $1", uid)
        now = None
        # só pergunta de quem está conectado agora (ninguém vê o "ouvindo" de quem está offline)
        if stored and hub.online(uid):
            try:
                tok = await _access(c, uid, stored)
            except Revoked as gone:
                # apaga o valor que está no banco agora (um token antigo pode ter acabado de ser recifrado)
                await _forget(uid, gone.stored)
                tok = None
            if tok:
                resp = await c.get(
                    "https://api.spotify.com/v1/me/player/currently-playing",
                    headers={"Authorization": f"Bearer {tok}"},
                    params={"additional_types": "episode"},
                )
                if resp.status_code == 429:
                    _pause["until"] = time.time() + _wait_for(resp.headers.get("Retry-After"))
                    return
                if resp.status_code == 401:
                    _tokens.pop(uid, None)  # venceu antes da hora: renova na próxima
                    return
                if resp.status_code == 200 and resp.content:
                    now = now_of(resp.json())
                elif resp.status_code != 204:
                    return  # falha passageira: mantém o que estava
        if now != hub.spotify_now.get(uid):
            if now:
                hub.spotify_now[uid] = now
            else:
                hub.spotify_now.pop(uid, None)
            await hub.update_listening(uid)


async def spotify_tick() -> None:
    if time.time() < _pause["until"]:
        return
    ids = [r["user_id"] for r in await pool().fetch("SELECT user_id FROM spotify_links")]
    # quem desligou o vínculo some também do "ouvindo"
    for uid in [u for u in hub.spotify_now if u not in ids]:
        hub.spotify_now.pop(uid, None)
        await hub.update_listening(uid)
    async with httpx.AsyncClient(timeout=8) as c:
        for uid in ids:
            if time.time() < _pause["until"]:
                return
            try:
                await _poll_one(c, uid)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                continue


async def spotify_loop() -> None:
    while True:
        try:
            await spotify_tick()
        except asyncio.CancelledError:
            raise
        except Exception:
            pass
        await asyncio.sleep(SPOTIFY_POLL)
