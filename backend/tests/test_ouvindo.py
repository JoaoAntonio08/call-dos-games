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

    async def nobody_invisible(_ids):
        return set()

    h.invisible_among = nobody_invisible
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


# ---------------------------------------------------------------- cofre e Spotify robusto


def test_vault_round_trip_legacy_and_tamper():
    from app.cofre import seal, unseal

    s = seal("refresh-123", "spotify-refresh")
    assert s.startswith("v1:") and "refresh-123" not in s
    assert unseal(s, "spotify-refresh") == ("refresh-123", False)
    assert unseal("texto-antigo", "spotify-refresh") == ("texto-antigo", True)
    assert unseal(s, "outro-uso")[0] is None, "rótulo diferente não abre"
    assert unseal(s[:-4] + "AAAA", "spotify-refresh")[0] is None


class _Resp:
    def __init__(self, status, body=None, headers=None):
        self.status_code, self._body, self.headers, self.content = status, body or {}, headers or {}, b"x"

    def json(self):
        return self._body


class _Client:
    def __init__(self, resp):
        self.resp = resp

    async def post(self, *a, **k):
        return self.resp


class _Pool:
    def __init__(self):
        self.sql: list[str] = []

    async def execute(self, q, *args):
        self.sql.append(q)
        return "UPDATE 1"


@pytest.mark.asyncio
async def test_refresh_errors_revoke_only_on_invalid_grant(monkeypatch):
    from app.cofre import seal

    db = _Pool()
    monkeypatch.setattr(ouvindo, "pool", lambda: db)
    ouvindo._tokens.clear()
    stored = seal("r", ouvindo.TOKEN_LABEL)
    with pytest.raises(ouvindo.Revoked):
        await ouvindo._access(_Client(_Resp(400, {"error": "invalid_grant"})), 1, stored)
    # cliente mal configurado ou erro do servidor: não apaga nada, tenta depois
    assert await ouvindo._access(_Client(_Resp(400, {"error": "invalid_client"})), 1, stored) is None
    assert await ouvindo._access(_Client(_Resp(503)), 1, stored) is None
    assert not any("DELETE" in q for q in db.sql)
    ouvindo._pause["until"] = 0
    assert await ouvindo._access(_Client(_Resp(429, headers={"Retry-After": "120"})), 1, stored) is None
    import time as _t

    assert 100 < ouvindo._pause["until"] - _t.time() <= 120
    ouvindo._pause["until"] = 0
    assert ouvindo._wait_for("lixo") == 60 and ouvindo._wait_for("999999") == ouvindo.PAUSE_MAX


@pytest.mark.asyncio
async def test_one_bad_account_does_not_stop_the_others(monkeypatch):
    class _P:
        async def fetch(self, q, *a):
            return [{"user_id": 1}, {"user_id": 2}]

    monkeypatch.setattr(ouvindo, "pool", lambda: _P())
    seen = []

    async def poll(_c, uid):
        seen.append(uid)
        if uid == 1:
            raise RuntimeError("quebrou")

    monkeypatch.setattr(ouvindo, "_poll_one", poll)
    ouvindo._pause["until"] = 0
    await ouvindo.spotify_tick()
    assert seen == [1, 2]


@pytest.mark.asyncio
async def test_legacy_token_revoked_deletes_the_resealed_value(monkeypatch):
    db = _Pool()
    monkeypatch.setattr(ouvindo, "pool", lambda: db)
    ouvindo._tokens.clear()
    with pytest.raises(ouvindo.Revoked) as gone:
        await ouvindo._access(_Client(_Resp(400, {"error": "invalid_grant"})), 1, "texto-antigo")
    assert gone.value.stored.startswith("v1:"), "o DELETE mira o valor recifrado, que é o que está no banco"


def test_retry_after_is_validated():
    import email.utils as eu
    import time as _t

    w = ouvindo._wait_for
    assert w(None) == 60 and w("") == 60 and w("nan") == 60 and w("lixo") == 60
    assert w("inf") == 60 and w("999999") == ouvindo.PAUSE_MAX and w("-5") == 1 and w("30") == 30
    assert 80 < w(eu.formatdate(_t.time() + 90, usegmt=True)) <= 91
    assert w(eu.formatdate(_t.time() - 90, usegmt=True)) == 1
