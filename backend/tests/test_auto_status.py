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
    await realtime.handle(7, object(), {"op": "auto_status", "status": "idle"})
    assert hub.auto_status == {7: "idle"} and sent == [7]
    await realtime.handle(7, object(), {"op": "auto_status", "status": "idle"})
    assert sent == [7]  # sem mudança, sem aviso
    await realtime.handle(7, object(), {"op": "auto_status", "status": "offline"})  # valor estranho = limpar
    assert hub.auto_status == {} and sent == [7, 7]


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
