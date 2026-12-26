"""Cartão de perfil: estilo do tema e tema musical (link do YouTube, início, tirar)."""

from __future__ import annotations

import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


@pytest.mark.asyncio
async def test_card_style_and_theme_song(monkeypatch):
    from app import core
    from app.main import app
    from app.routes import extras

    async def info(video_id):
        return ("Lofi da madrugada", "Canal")

    monkeypatch.setattr(extras, "youtube_info", info)  # sem rede no teste
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            r = await client.post("/auth/register", json={
                "email": f"tema-{tag}@example.invalid", "username": f"tema{tag % 10**8}",
                "display_name": "Pessoa", "password": "correct horse battery staple",
            })
            h = {"Authorization": f"Bearer {r.json()['token']}"}

            assert (await client.patch("/me", headers=h, json={"theme_style": "neon"})).status_code == 400
            me = (await client.patch("/me", headers=h, json={"theme_style": "imagem"})).json()
            assert me["theme_style"] == "imagem" and me["theme_song"] is None

            assert (await client.patch("/me", headers=h, json={"theme_song": "https://exemplo.com/musica"})).status_code == 400
            me = (await client.patch("/me", headers=h, json={"theme_song": "https://youtu.be/dQw4w9WgXcQ?t=1m5s"})).json()
            assert me["theme_song"] == {"video_id": "dQw4w9WgXcQ", "start": 65, "title": "Lofi da madrugada"}
            me = (await client.patch("/me", headers=h, json={"theme_song_start": 30})).json()
            assert me["theme_song"]["start"] == 30

            # quem abre o perfil vê o mesmo tema
            other = (await client.get(f"/users/{me['id']}", headers=h)).json()
            assert other["theme_style"] == "imagem" and other["theme_song"]["video_id"] == "dQw4w9WgXcQ"

            me = (await client.patch("/me", headers=h, json={"theme_song": ""})).json()
            assert me["theme_song"] is None
