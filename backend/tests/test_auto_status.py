"""Status automático: só troca quem está "online", nunca o que a pessoa escolheu, e some ao desconectar."""

from __future__ import annotations

import pytest

from app import realtime
from app.realtime import Hub


def test_auto_status_only_overrides_online():
    hub = Hub()
    ws = object()
    hub.sockets = {7: {ws}}
    hub.clients = {ws: "desktop"}
    hub.auto_status[7] = "dnd"
    assert hub.presence(7, "online") == "dnd"
    assert hub.presence(7, "idle") == "idle"  # escolheu ausente: fica ausente
    assert hub.presence(7, "invisible") == "offline"  # invisível continua invisível
    hub.sockets = {7: set()}
    assert hub.presence(7, "online") == "offline"


@pytest.mark.asyncio
async def test_auto_status_op_sets_clears_and_ignores_junk(monkeypatch):
    hub = Hub()
    sent: list[int] = []

    async def fake_broadcast(uid: int) -> None:
        sent.append(uid)

    monkeypatch.setattr(hub, "broadcast_presence", fake_broadcast)
    monkeypatch.setattr(realtime, "hub", hub)
    monkeypatch.setattr(hub, "online", lambda _uid: True)
    ws, other = object(), object()
    await realtime.handle(7, ws, {"op": "auto_status", "status": "idle"})
    assert hub.auto_status == {7: "idle"} and sent == [7]
    await realtime.handle(7, ws, {"op": "auto_status", "status": "idle"})
    assert sent == [7]  # sem mudança, sem aviso
    await realtime.handle(7, ws, {"op": "auto_status", "status": "offline"})  # valor estranho = limpar
    assert hub.auto_status == {} and sent == [7, 7]
    # duas conexões: ausente só se as duas estão paradas; tela cheia em qualquer uma = não perturbe
    await realtime.handle(7, ws, {"op": "auto_status", "status": "idle"})
    await realtime.handle(7, other, {"op": "auto_status", "status": None})
    assert hub.auto_status == {}, "mexendo em outra conexão não é ausente"
    await realtime.handle(7, other, {"op": "auto_status", "status": "dnd"})
    assert hub.auto_status == {7: "dnd"}
    await hub.set_auto_want(7, other, None, gone=True)  # a conexão caiu: a opinião dela sai junto
    assert hub.auto_status == {7: "idle"}


@pytest.mark.asyncio
async def test_invisible_hides_music_and_game(monkeypatch):
    hub = Hub()
    told: list[tuple[str, object]] = []
    hidden = {7}

    async def fake_invisible(ids):
        return {i for i in ids if i in hidden}

    async def fake_audience(uid, event, data):
        told.append((event, data.get("listening", data.get("game"))))

    monkeypatch.setattr(hub, "invisible_among", fake_invisible)
    monkeypatch.setattr(hub, "to_audience", fake_audience)
    hub.app_music[7] = {"title": "Música", "app": "spotify"}
    hub.app_games[7] = "Jogo"
    await hub.update_listening(7)
    await hub.update_game(7)
    assert told == [] and 7 not in hub.listening and 7 not in hub.games
    # saiu do invisível: volta a aparecer
    hidden.clear()
    await hub.update_listening(7)
    await hub.update_game(7)
    assert told == [("listening", {"title": "Música", "app": "spotify"}), ("game", "Jogo")]
    # ficou invisível de novo: some para todos
    hidden.add(7)
    await hub.update_listening(7)
    assert told[-1] == ("listening", None) and 7 not in hub.listening


@pytest.mark.asyncio
async def test_stale_activity_expires(monkeypatch):
    import time as _t

    from app.realtime import ACTIVITY_TTL, Hub

    h = Hub()
    sent = []

    async def to_audience(_uid, event, data):
        sent.append((event, data))

    async def nobody(_ids):
        return set()

    async def presence(uid):
        sent.append(("presence", uid))

    h.to_audience = to_audience
    h.invisible_among = nobody
    h.broadcast_presence = presence
    h.app_music[1] = {"title": "X", "artist": "", "app": "", "source": "app"}
    h.app_games[1] = {"name": "Jogo", "appid": "", "source": "app"}
    h.auto_status[1] = "idle"
    h.auto_wants[1] = {object(): "idle"}
    for k in ("app_music", "app_games", "auto_status"):
        h.touch(k, 1)
    await h.expire_activity(_t.time() + ACTIVITY_TTL - 5)
    assert 1 in h.app_music and 1 in h.app_games and 1 in h.auto_status, "renovado há pouco: fica"
    await h.expire_activity(_t.time() + ACTIVITY_TTL + 5)
    assert 1 not in h.app_music and 1 not in h.app_games and 1 not in h.auto_status
    assert ("presence", 1) in sent and not h.seen


@pytest.mark.asyncio
async def test_game_keeps_the_time_it_started(monkeypatch):
    """O Ativo agora mostra "há 2 h": a hora em que começou não muda enquanto for o mesmo jogo."""
    hub = Hub()
    told: list[object] = []

    async def none_invisible(ids):
        return set()

    async def fake_audience(uid, event, data):
        told.append(data.get("game"))

    monkeypatch.setattr(hub, "invisible_among", none_invisible)
    monkeypatch.setattr(hub, "to_audience", fake_audience)
    hub.app_games[7] = {"name": "Jogo", "appid": "1", "source": "app"}
    await hub.update_game(7)
    first = hub.games[7]["since"]
    await hub.update_game(7)  # mesmo jogo: ninguém é avisado de novo
    assert len(told) == 1 and hub.games[7]["since"] == first
    hub.app_games[7] = {"name": "Outro", "appid": "2", "source": "app"}
    await hub.update_game(7)
    assert len(told) == 2 and told[-1]["name"] == "Outro" and "since" in told[-1]
