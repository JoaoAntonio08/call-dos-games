"""Mascote do servidor: só quem administra troca, a imagem antiga some do disco e da cota."""

from __future__ import annotations

import io
import os

import httpx
import pytest
from PIL import Image

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")


def png(size: tuple[int, int] = (64, 64), frames: int = 1) -> bytes:
    out = io.BytesIO()
    ims = [Image.new("RGBA", size, (200, 120 + i, 40, 255)) for i in range(frames)]
    if frames > 1:
        ims[0].save(out, "GIF", save_all=True, append_images=ims[1:])
    else:
        ims[0].save(out, "PNG")
    return out.getvalue()


@pytest.mark.asyncio
async def test_mascot_admin_only_and_cleanup(tmp_path, monkeypatch):
    from app import core
    from app.main import app

    async with app.router.lifespan_context(app):
        monkeypatch.setattr(core.settings, "upload_dir", tmp_path.resolve())
        db = core.pool()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            tag = core.new_id()
            heads = []
            for n in (1, 2, 3):
                r = await client.post("/auth/register", json={
                    "email": f"masc-{tag}-{n}@example.invalid", "username": f"masc{tag % 10**8}{n}",
                    "display_name": f"Pessoa {n}", "password": "correct horse battery staple",
                })
                assert r.status_code == 200, r.text
                heads.append({"Authorization": f"Bearer {r.json()['token']}"})
            owner, member, outsider = heads
            srv = (await client.post("/servers", headers=owner, json={"name": "Turma"})).json()["id"]
            code = (await client.post(f"/servers/{srv}/invites", headers=owner, json={})).json()["code"]
            assert (await client.post(f"/invites/{code}/join", headers=member)).status_code == 200
            url = f"/servers/{srv}/mascot"

            async def send(head, name="Pipoca", data=None, fname="m.png"):
                return await client.post(url, headers=head, data={"name": name}, files={"file": (fname, data or png())})

            assert (await client.get(f"/servers/{srv}", headers=owner)).json()["mascot"] is None
            for h in (member, outsider):
                assert (await send(h)).status_code in (403, 404)
                assert (await client.delete(url, headers=h)).status_code in (403, 404)
            assert (await client.patch(f"/servers/{srv}", headers=member, json={"mascot_name": "Outro"})).status_code == 403

            assert (await send(owner, name="   ")).status_code == 400
            assert (await send(owner, data=png((1200, 40)))).status_code == 400
            assert (await send(owner, data=png(frames=3), fname="m.gif")).status_code == 400
            assert (await send(owner, data=b"nada")).status_code == 400
            assert await db.fetchval("SELECT count(*) FROM files WHERE kind = 'mascot'") == 0

            r = await send(owner, name="  Pipoca   da  turma ")
            assert r.status_code == 200, r.text
            first = r.json()["mascot"]
            assert first["name"] == "Pipoca da turma"
            assert (await client.get(f"/servers/{srv}", headers=member)).json()["mascot"] == first, "a turma toda vê o mesmo"
            assert len(list((tmp_path / "mascot").iterdir())) == 1

            # trocar apaga a imagem antiga; mudar só o nome mantém a imagem
            second = (await send(owner)).json()["mascot"]
            assert second["url"] != first["url"]
            assert await db.fetchval("SELECT count(*) FROM files WHERE kind = 'mascot'") == 1
            assert len(list((tmp_path / "mascot").iterdir())) == 1
            r = await client.patch(f"/servers/{srv}", headers=owner, json={"mascot_name": "x" * 60})
            assert r.json()["mascot"] == {"name": "x" * 24, "url": second["url"]}
            assert (await client.patch(f"/servers/{srv}", headers=owner, json={"mascot_name": " "})).status_code == 400

            assert (await client.delete(url, headers=owner)).json()["mascot"] is None
            assert await db.fetchval("SELECT count(*) FROM files WHERE kind = 'mascot'") == 0
            assert not list((tmp_path / "mascot").iterdir())
