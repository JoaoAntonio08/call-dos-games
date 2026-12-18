"""Easter egg da RFC 2324: a API é um bule de chá e responde 418 a quem pede café."""

from __future__ import annotations

import httpx
import pytest


@pytest.mark.asyncio
async def test_asking_for_coffee_gets_a_teapot():
    from app.main import app

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        for path in ("/cafe", "/coffee"):
            for method in ("GET", "BREW"):
                r = await client.request(method, path)
                assert r.status_code == 418 and r.json()["rfc"] == 2324
