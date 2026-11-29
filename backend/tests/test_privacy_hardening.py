from __future__ import annotations

import pytest
from fastapi import Response

from app.core import settings
from app.realtime import Hub, websocket_origin_allowed, websocket_session_valid
from app.routes.uso import is_platform_admin


def test_platform_admin_is_fail_closed_and_uses_immutable_id(monkeypatch):
    monkeypatch.setattr(settings, "platform_admin_ids", set())
    assert not is_platform_admin(42)
    monkeypatch.setattr(settings, "platform_admin_ids", {42})
    assert is_platform_admin(42)
    assert not is_platform_admin(43)


def test_browser_websocket_origin_must_be_allowlisted(monkeypatch):
    monkeypatch.setattr(settings, "ws_origins", ["https://call.example"])
    assert websocket_origin_allowed("https://call.example")
    assert websocket_origin_allowed("https://call.example/")
    assert websocket_origin_allowed(None)  # app nativo
    assert not websocket_origin_allowed("https://evil.example")
    assert not websocket_origin_allowed("null")


@pytest.mark.asyncio
async def test_websocket_rechecks_revoked_session(monkeypatch):
    from app import realtime

    monkeypatch.setattr(realtime, "user_from_token", lambda token: async_value((42, 9) if token == "active" else None))
    assert await websocket_session_valid("active", 42)
    assert not await websocket_session_valid("revoked", 42)
    assert not await websocket_session_valid("active", 43)


@pytest.mark.asyncio
async def test_games_are_only_sent_to_current_social_audience(monkeypatch):
    hub = Hub()
    hub.games = {1: {"name": "Own"}, 2: {"name": "Friend"}, 3: {"name": "Stranger"}}
    monkeypatch.setattr(hub, "audience_of", lambda user_id: async_value({1, 2}))
    assert await hub.visible_games(1) == {"1": {"name": "Own"}, "2": {"name": "Friend"}}


@pytest.mark.asyncio
async def test_pending_friendships_are_not_part_of_audience(monkeypatch):
    seen = {}

    class Pool:
        async def fetch(self, query, *args):
            seen["query"] = query
            return []

    from app import realtime

    monkeypatch.setattr(realtime, "pool", lambda: Pool())
    assert await Hub().audience_of(42) == {42}
    assert seen["query"].count("status = 'accepted'") == 2


def test_api_docs_are_disabled_by_default():
    from app.main import app

    paths = {route.path for route in app.routes if hasattr(route, "path")}
    assert "/docs" not in paths
    assert "/openapi.json" not in paths


def test_api_security_headers_disable_cache(monkeypatch):
    from app.main import secure_response

    monkeypatch.setattr(settings, "public_url", "https://api.example")
    response = secure_response(Response())
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["strict-transport-security"].startswith("max-age=")


async def async_value(value):
    return value


def test_client_kind_only_accepts_known_values():
    from app.realtime import client_kind

    assert client_kind("mobile") == "mobile"
    assert client_kind("desktop") == "desktop"
    assert client_kind("<script>") == "web"
    assert client_kind(None) == "web"
    assert client_kind(["mobile"]) == "web"


@pytest.mark.asyncio
async def test_client_of_prefers_desktop_then_web_and_stays_in_audience(monkeypatch):
    hub = Hub()
    pc, site, phone, other = object(), object(), object(), object()
    hub.sockets = {1: {phone}, 2: {site, phone}, 3: {pc, site}, 4: {other}}
    hub.clients = {phone: "mobile", site: "web", pc: "desktop"}  # "other" não disse nada: conta como site
    assert hub.client_of(1) == "mobile"
    assert hub.client_of(2) == "web"
    assert hub.client_of(3) == "desktop"
    assert hub.client_of(4) == "web"
    assert hub.client_of(5) is None
    monkeypatch.setattr(hub, "audience_of", lambda user_id: async_value({1, 3, 5}))
    monkeypatch.setattr(hub, "invisible_among", lambda ids: async_value(set()))
    assert await hub.visible_clients(1) == {"1": "mobile", "3": "desktop"}


@pytest.mark.asyncio
async def test_hello_snapshot_hides_invisible_people_like_presence_events(monkeypatch):
    hub = Hub()
    me, ana, beto = object(), object(), object()
    hub.sockets = {1: {me}, 2: {ana}, 3: {beto}}
    hub.clients = {me: "web", ana: "desktop", beto: "mobile"}
    asked: list[list[int]] = []

    async def invisible(ids):
        asked.append(sorted(ids))
        return {2, 1} & set(ids)

    monkeypatch.setattr(hub, "audience_of", lambda user_id: async_value({1, 2, 3}))
    monkeypatch.setattr(hub, "invisible_among", invisible)
    # Ana (2) está invisível: some do hello, sem dizer que está on nem por onde
    assert await hub.visible_clients(1) == {"1": "web", "3": "mobile"}
    # você mesmo não entra na consulta: invisível, você ainda se vê
    assert asked == [[2, 3]]


def test_presence_client_follows_status_transitions():
    hub = Hub()
    pc = object()
    hub.sockets = {7: {pc}}
    hub.clients = {pc: "desktop"}
    assert hub.public_client(7, "online") == "desktop"
    assert hub.public_client(7, "invisible") is None
    assert hub.presence(7, "invisible") == "offline"
    assert hub.public_client(7, "dnd") == "desktop"
    assert hub.presence(7, "dnd") == "dnd"
    hub.sockets = {7: set()}
    assert hub.public_client(7, "online") is None
    assert hub.presence(7, "online") == "offline"
