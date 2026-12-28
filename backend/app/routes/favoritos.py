"""GIFs favoritos: a estrela na busca do GIPHY e nos GIFs do chat. A lista é particular."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from ..core import Auth, CurrentUser, err, pool
from .extras2 import GIF_URL

router = APIRouter()

MAX_FAVORITES = 200


async def favorites_of(user_id: int) -> list[dict]:
    rows = await pool().fetch(
        "SELECT url, title, preview, width, height FROM favorite_gifs WHERE user_id = $1 ORDER BY saved_at DESC, url", user_id
    )
    return [{"id": r["url"], **dict(r)} for r in rows]


@router.get("/me/gifs")
async def list_favorites(me: Auth = CurrentUser) -> list[dict]:
    return await favorites_of(me.id)


class GifIn(BaseModel):
    url: str
    preview: str = ""
    title: str = ""
    width: float | None = None
    height: float | None = None


def _side(v: float | None) -> int:
    # NaN e infinito também caem no padrão
    return int(v) if v is not None and 1 <= v <= 4000 else 200


@router.put("/me/gifs")
async def add_favorite(body: GifIn, me: Auth = CurrentUser) -> list[dict]:
    # só endereço do GIPHY: a lista não vira um jeito de guardar link de qualquer lugar
    if len(body.url) > 500 or not GIF_URL.fullmatch(body.url):
        raise err(400, "GIF inválido.")
    preview = body.preview if len(body.preview) <= 500 and GIF_URL.fullmatch(body.preview) else body.url
    title = body.title.replace("\x00", "").strip()[:80] or "GIF"
    async with pool().acquire() as con, con.transaction():
        await con.execute("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", me.id)  # dois cliques juntos não passam do limite
        if await con.fetchval("SELECT count(*) FROM favorite_gifs WHERE user_id = $1 AND url <> $2", me.id, body.url) >= MAX_FAVORITES:
            raise err(400, f"Você já tem {MAX_FAVORITES} GIFs favoritos. Tire algum antes.")
        await con.execute(
            "INSERT INTO favorite_gifs (user_id, url, title, preview, width, height) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING",
            me.id, body.url, title, preview, _side(body.width), _side(body.height),
        )
    return await favorites_of(me.id)


class DropIn(BaseModel):
    url: str


@router.post("/me/gifs/tirar")
async def drop_favorite(body: DropIn, me: Auth = CurrentUser) -> list[dict]:
    await pool().execute("DELETE FROM favorite_gifs WHERE user_id = $1 AND url = $2", me.id, body.url)
    return await favorites_of(me.id)
