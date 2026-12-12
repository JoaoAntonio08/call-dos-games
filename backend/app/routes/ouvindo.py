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
import re
import secrets
import time
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from ..core import Auth, CurrentUser, err, pool, settings
from ..realtime import hub

router = APIRouter()

APPS = ("Spotify", "Deezer", "Apple Music", "TIDAL", "Amazon Music", "YouTube Music", "SoundCloud", "Media Player", "")
SPOTIFY_POLL = 30
SPOTIFY_SCOPE = "user-read-currently-playing"
STATE_TTL = 600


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
    else:
        hub.app_music.pop(me.id, None)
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
async def spotify_callback(code: str = "", state: str = "", error: str = "") -> RedirectResponse:
    back = f"{settings.frontend_url}/app"
    uid = _user_of_state(state)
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
        refresh,
    )
    _tokens.pop(uid, None)
    return RedirectResponse(f"{back}?spotify=ok", status_code=303)


@router.delete("/me/spotify")
async def spotify_unlink(me: Auth = CurrentUser) -> dict:
    await pool().execute("DELETE FROM spotify_links WHERE user_id = $1", me.id)
    _tokens.pop(me.id, None)
    if hub.spotify_now.pop(me.id, None):
        await hub.update_listening(me.id)
    return {"ok": True}


# token de acesso de cada um (vale 1 hora) e quando dá para perguntar de novo depois de um 429
_tokens: dict[int, tuple[str, float]] = {}
_pause = {"until": 0.0}


async def _access(c: httpx.AsyncClient, uid: int, refresh: str) -> str | None:
    tok = _tokens.get(uid)
    if tok and tok[1] > time.time() + 30:
        return tok[0]
    r = await c.post("https://accounts.spotify.com/api/token", data={"grant_type": "refresh_token", "refresh_token": refresh}, headers={"Authorization": _basic()})
    if r.status_code == 400:
        # a pessoa tirou o acesso lá no Spotify: esquece a ligação
        await pool().execute("DELETE FROM spotify_links WHERE user_id = $1", uid)
        return None
    if r.status_code != 200:
        return None
    data = r.json()
    if data.get("refresh_token") and data["refresh_token"] != refresh:
        await pool().execute("UPDATE spotify_links SET refresh_token = $1 WHERE user_id = $2", data["refresh_token"], uid)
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


async def spotify_tick() -> None:
    if time.time() < _pause["until"]:
        return
    rows = await pool().fetch("SELECT user_id, refresh_token FROM spotify_links")
    async with httpx.AsyncClient(timeout=8) as c:
        for r in rows:
            uid = r["user_id"]
            now = None
            # só pergunta de quem está conectado agora (ninguém vê o "ouvindo" de quem está offline)
            if hub.online(uid):
                tok = await _access(c, uid, r["refresh_token"])
                if tok:
                    resp = await c.get(
                        "https://api.spotify.com/v1/me/player/currently-playing",
                        headers={"Authorization": f"Bearer {tok}"},
                        params={"additional_types": "episode"},
                    )
                    if resp.status_code == 429:
                        _pause["until"] = time.time() + int(resp.headers.get("Retry-After", "60"))
                        return
                    if resp.status_code == 200 and resp.content:
                        now = now_of(resp.json())
            if now != hub.spotify_now.get(uid):
                if now:
                    hub.spotify_now[uid] = now
                else:
                    hub.spotify_now.pop(uid, None)
                await hub.update_listening(uid)


async def spotify_loop() -> None:
    while True:
        try:
            await spotify_tick()
        except asyncio.CancelledError:
            raise
        except Exception:
            pass
        await asyncio.sleep(SPOTIFY_POLL)
