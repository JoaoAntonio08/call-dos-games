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
