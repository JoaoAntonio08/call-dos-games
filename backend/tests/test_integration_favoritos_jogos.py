"""GIF favorito e jogos em comum."""

from __future__ import annotations

import asyncio
import os

import httpx
import pytest

from app.routes.jogos_comum import game_key

integration = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


def test_game_key():
    assert game_key("Pokémon™: Edição 2") == game_key("pokemon edicao 2") == "pokemonedicao2"
    assert game_key("Portal") != game_key("Portal 2")
    assert game_key("!!!") == ""
    assert game_key("原神") == "原神"


@integration
@pytest.mark.asyncio
async def test_favorites_and_common_games(monkeypatch):
    from app import core
    from app.main import app
    from app.realtime import hub
    from app.routes import avisos_call as av, favoritos, jogos_comum

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            sessions = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"fj-{tag}-{n}@example.invalid", "username": f"fj{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                sessions.append(r.json())
            h = [{"Authorization": f"Bearer {s['token']}"} for s in sessions]
            ids = [s["user"]["id"] for s in sessions]
            a, b, c = (int(i) for i in ids)
            db = core.pool()

            # ---- GIF favorito
            url = "https://media1.giphy.com/media/abc/200.webp"
            r = await client.put("/me/gifs", headers=h[0], json={"url": url, "preview": "https://ruim.example/x.gif", "title": " Oi ", "width": 300, "height": 1e12})
            assert r.json() == [{"id": url, "url": url, "title": "Oi", "preview": url, "width": 300, "height": 200}]
            assert len((await client.put("/me/gifs", headers=h[0], json={"url": url})).json()) == 1
            assert (await client.get("/me/gifs", headers=h[1])).json() == []
            for bad in ("https://ruim.example/a.gif", "http://media1.giphy.com/a.gif", url + "\n", "https://media1.giphy.com.ruim.example/a.gif", "javascript:alert(1)"):
                assert (await client.put("/me/gifs", headers=h[0], json={"url": bad})).status_code == 400, bad
            monkeypatch.setattr(favoritos, "MAX_FAVORITES", 1)
            assert (await client.put("/me/gifs", headers=h[0], json={"url": url + "?b"})).status_code == 400
            assert (await client.get("/me/export", headers=h[0])).json()["gifs_favoritos"] == [{"titulo": "Oi", "url": url}]
            assert (await client.post("/me/gifs/tirar", headers=h[1], json={"url": url})).json() == []
            assert len((await client.get("/me/gifs", headers=h[0])).json()) == 1
            assert (await client.post("/me/gifs/tirar", headers=h[0], json={"url": url})).json() == []

            # ---- jogos em comum
            await db.execute("INSERT INTO friendships (requester_id, addressee_id, status) VALUES ($1, $2, 'accepted'), ($1, $3, 'pending')", a, b, c)
            monkeypatch.setattr(av, "PLAY_SETTLE", 0.0)
            monkeypatch.setattr(hub, "online", lambda uid: True)

            async def play(n, name):
                assert (await client.put("/me/game", headers=h[n], json={"name": name})).status_code == 200
                for _ in range(40):
                    if not av._tasks:
                        break
                    await asyncio.sleep(0.05)

            async def common(n, m):
                return (await client.get(f"/users/{ids[m]}", headers=h[n])).json()["common_games"]

            for n in (0, 1, 2):
                await play(n, "Hades")
            await play(0, "Celeste")
            await play(1, "Pokémon™")
            await play(0, "Pokemon")
            assert await common(0, 1) == ["Pokemon", "Hades"]
            assert await common(1, 0) == ["Pokémon™", "Hades"]
            # sem amizade aceita não aparece, nem no próprio perfil
            assert await common(0, 2) == [] and await common(2, 0) == [] and await common(0, 0) == []

            # invisível não entra na lista
            await client.patch("/me", headers=h[0], json={"status": "invisible"})
            await play(0, "Segredo")
            assert await db.fetchval("SELECT count(*) FROM played_games WHERE user_id = $1", a) == 3
            await client.patch("/me", headers=h[0], json={"status": "online"})

            # a exportação leva a lista
            got = (await client.get("/me/export", headers=h[1])).json()["jogos"]
            assert {g["nome"] for g in got} == {"Hades", "Pokémon™"}

            # desligou: a lista some na hora, para os dois lados, e não volta a encher
            r = await client.patch("/me", headers=h[1], json={"share_games": False})
            assert r.json()["share_games"] is False
            assert await db.fetchval("SELECT count(*) FROM played_games WHERE user_id = $1", b) == 0
            assert await common(0, 1) == [] and await common(1, 0) == []
            await play(1, "Hades")
            assert await db.fetchval("SELECT count(*) FROM played_games WHERE user_id = $1", b) == 0
            await client.patch("/me", headers=h[1], json={"share_games": True})

            # não cresce para sempre: ficam os mais recentes
            monkeypatch.setattr(jogos_comum, "KEEP", 2)
            for name in ("Um", "Dois", "Três"):
                await jogos_comum.remember(b, name)
            assert {r["name"] for r in await db.fetch("SELECT name FROM played_games WHERE user_id = $1", b)} == {"Dois", "Três"}
