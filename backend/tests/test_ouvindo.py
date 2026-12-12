"""Ouvindo agora: o app de PC manda só título/artista/app, o Spotify vem por conta ligada e tem preferência."""

from __future__ import annotations

import pytest

from app.core import Auth
from app.realtime import Hub
from app.routes import ouvindo


@pytest.fixture()
def hub(monkeypatch):
    h = Hub()
    sent: list[tuple[str, dict]] = []

    async def to_audience(_uid, event, data):
        sent.append((event, data))

    h.to_audience = to_audience
    monkeypatch.setattr(ouvindo, "hub", h)
    return h, sent


@pytest.mark.asyncio
async def test_app_music_is_trimmed_and_unknown_apps_hidden(hub):
    h, sent = hub
    await ouvindo.set_app_music(ouvindo.MusicIn(title="  Evidências  ", artist="Chitãozinho   & Xororó", app="Spotify"), Auth(1, 1))
    assert h.listening[1] == {"title": "Evidências", "artist": "Chitãozinho & Xororó", "app": "Spotify", "source": "app"}
    await ouvindo.set_app_music(ouvindo.MusicIn(title="Outra", app="chrome.exe"), Auth(1, 1))
    assert h.listening[1]["app"] == "", "nome de programa que não é app de música não aparece"
    await ouvindo.set_app_music(ouvindo.MusicIn(title=""), Auth(1, 1))
    assert 1 not in h.listening and sent[-1] == ("listening", {"user_id": "1", "listening": None})


@pytest.mark.asyncio
async def test_spotify_wins_over_the_app_and_falls_back(hub):
    h, _ = hub
    h.app_music[1] = {"title": "Do PC", "artist": "", "app": "Deezer", "source": "app"}
    await h.update_listening(1)
    h.spotify_now[1] = {"title": "Do Spotify", "artist": "", "app": "Spotify", "source": "spotify"}
    await h.update_listening(1)
    assert h.listening[1]["title"] == "Do Spotify"
    h.spotify_now.pop(1)
    await h.update_listening(1)
    assert h.listening[1]["title"] == "Do PC"


def test_spotify_now_playing_parsing():
    track = {"is_playing": True, "currently_playing_type": "track", "item": {"name": "Tempo Perdido", "artists": [{"name": "Legião Urbana"}]}}
    assert ouvindo.now_of(track) == {"title": "Tempo Perdido", "artist": "Legião Urbana", "app": "Spotify", "source": "spotify"}
    assert ouvindo.now_of({**track, "is_playing": False}) is None
    ad = {"is_playing": True, "currently_playing_type": "ad", "item": None}
    assert ouvindo.now_of(ad) is None
    ep = {"is_playing": True, "currently_playing_type": "episode", "item": {"name": "Ep. 12", "show": {"name": "Podpah"}}}
    assert ouvindo.now_of(ep)["artist"] == "Podpah"


def test_oauth_state_is_signed_and_expires(monkeypatch):
    s = ouvindo._state_for(42)
    assert ouvindo._user_of_state(s) == 42
    uid, exp, nonce, mac = s.split(".")
    assert ouvindo._user_of_state(f"43.{exp}.{nonce}.{mac}") is None, "trocar o dono quebra a assinatura"
    assert ouvindo._user_of_state("lixo") is None
    monkeypatch.setattr(ouvindo.time, "time", lambda: float(exp) + 1)
    assert ouvindo._user_of_state(s) is None, "vence em 10 minutos"
