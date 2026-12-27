"""Tema da Loja que muda o app inteiro: imagem de fundo pública, só a própria imagem e o tema chega inteiro em quem aplica."""

from __future__ import annotations

import io
import os

import httpx
import pytest

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


def png() -> bytes:
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (64, 40), (20, 90, 60)).save(buf, "PNG")
    return buf.getvalue()


@pytest.mark.asyncio
async def test_app_theme_with_background_image():
    from app import core
    from app.main import app

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            tag = core.new_id()
            heads = []
            for n in (1, 2):
                r = await client.post("/auth/register", json={
                    "email": f"tema-{tag}-{n}@example.invalid", "username": f"tema{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                heads.append({"Authorization": f"Bearer {r.json()['token']}"})
            ha, hb = heads

            # imagem que não é imagem não sobe
            bad = await client.post("/store/themes/imagem", headers=ha, files={"file": ("x.png", b"nada", "image/png")})
            assert bad.status_code == 400
            up = (await client.post("/store/themes/imagem", headers=ha, files={"file": ("fundo.png", png(), "image/png")})).json()
            # fundo de tema é público: quem aplica o tema vê sem precisar ser dono
            assert (await client.get(f"/files/{up['id']}")).status_code == 200

            look = {"name": "Floresta", "style": "estilizado", "tint": "#2f9e44", "bg": "#0b120e", "panel": "#111a14", "chat": "#16211a",
                    "font": "arredondada", "radius": "redondo", "bubbles": True, "image": up["id"], "blur": 12}
            # outra pessoa não publica com a imagem de quem subiu
            assert (await client.post("/store/themes", headers=hb, json={**look, "name": "Cópia"})).status_code == 400
            assert (await client.post("/store/themes", headers=ha, json={**look, "font": "comic"})).status_code == 400
            item = (await client.post("/store/themes", headers=ha, json=look)).json()
            got = (await client.post(f"/store/{item['id']}/install", headers=hb)).json()["theme"]
            assert {k: got[k] for k in ("bg", "panel", "chat", "font", "radius", "bubbles", "image", "blur")} == {
                "bg": "#0b120e", "panel": "#111a14", "chat": "#16211a", "font": "arredondada", "radius": "redondo", "bubbles": True, "image": up["id"], "blur": 12,
            }
            # tema antigo (sem as partes novas) continua publicando e volta com o resto padrão
            old = (await client.post("/store/themes", headers=hb, json={"name": "Velho", "style": "normal", "tint": "servidor"})).json()
            back = (await client.post(f"/store/{old['id']}/install", headers=ha)).json()["theme"]
            assert back["font"] == "padrao" and back["image"] == "" and back["bubbles"] is False
            # cabem 40 temas por pessoa (ela já tem 1); o limite de temas não conta as coleções
            more = [await client.post("/store/themes", headers=hb, json={"name": f"Tema {i}", "style": "normal", "tint": "servidor"}) for i in range(40)]
            assert [r.status_code for r in more] == [200] * 39 + [400]
            assert "40 temas" in more[-1].text
