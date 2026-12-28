"""Prévia de link no chat: título, texto e imagem do site, como no Discord.

Quem busca é o servidor, nunca o aparelho de quem lê (o site de fora não fica sabendo quem está na conversa).
Só HTTPS em endereço público, com o DNS preso ao endereço conferido a cada redirecionamento, tamanho e tempo limitados.
A imagem é refeita e guardada aqui. `<https://...>`, código e spoiler não ganham prévia. LINK_PREVIEWS=0 desliga.
"""

from __future__ import annotations

import asyncio
import io
import json
import logging
import re
import time
from html.parser import HTMLParser
from typing import Any
from urllib.parse import quote, urljoin, urlparse

from fastapi import HTTPException, UploadFile
from PIL import Image

from .core import env, pool, settings
from .outbound import get_public_https

log = logging.getLogger("cdg.previa")

ENABLED = env("LINK_PREVIEWS", "1") != "0"
MAX_LINKS = 3
MAX_HTML = 768 * 1024
MAX_IMAGE = 5 * 1024 * 1024
MAX_PIXELS = 40_000_000
IMAGE_SIDE = 1000
DEADLINE = 8.0  # por endereço, com os redirecionamentos
PER_USER_HOUR = 40
CACHE_TTL = 1800
AGENT = "Mozilla/5.0 (compatible; LinkPreview/1.0)"

# estes respondem título e capa num endereço próprio, sem precisar ler a página
OEMBED = {
    "youtube.com": "https://www.youtube.com/oembed?format=json&url=", "youtu.be": "https://www.youtube.com/oembed?format=json&url=",
    "tiktok.com": "https://www.tiktok.com/oembed?url=", "open.spotify.com": "https://open.spotify.com/oembed?url=",
}
# pedem login para quem não é navegador: o app mostra o player deles
SKIP = {"instagram.com"}

_HIDDEN = re.compile(r"```.*?```|`[^`\n]+`|\|\|.+?\|\||<https?://[^\s<>]+>", re.S)
_URL = re.compile(r"https?://[^\s<]+[^\s<.,:;\"')\]!?]")
_gate = asyncio.Semaphore(4)
_tasks: set[asyncio.Task] = set()
_cache: dict[str, tuple[float, dict | None]] = {}
_recent: dict[int, list[float]] = {}


def links(text: str) -> list[str]:
    """Os links que ganham prévia. O site usa a mesma regra em lib/links.ts."""
    return list(dict.fromkeys(_URL.findall(_HIDDEN.sub(" ", text or ""))))[:MAX_LINKS]


def _host(url: str) -> str:
    try:
        return re.sub(r"^(www|m|music|vm|vt)\.", "", (urlparse(url).hostname or "").lower())
    except ValueError:
        return ""


def _wanted(url: str) -> bool:
    own = {_host(u) for u in (settings.public_url, *settings.cors_origins)}
    host = _host(url)
    return url.startswith("https://") and bool(host) and host not in own and host not in SKIP


class _Head(HTMLParser):
    """Só as etiquetas <meta> e o <title>."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.title = ""
        self._in_title = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "title":
            self._in_title = not self.title
        elif tag == "meta":
            a = {k: v or "" for k, v in attrs}
            key = (a.get("property") or a.get("name") or "").strip().lower()
            if key and a.get("content"):
                self.meta.setdefault(key, a["content"].strip())

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title += data


def _plain(text: Any, limit: int) -> str:
    text = re.sub(r"\s+", " ", str(text or "").replace("\x00", "")).strip()
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def parse_page(body: bytes, content_type: str, url: str) -> dict | None:
    """O que a página diz dela mesma (Open Graph, com o título comum de reserva)."""
    found = re.search(r"charset=[\"']?([\w-]+)", content_type, re.I) or re.search(r"charset=[\"']?([\w-]+)", body[:2048].decode("latin-1"), re.I)
    try:
        html = body.decode(found.group(1) if found else "utf-8", errors="replace")
    except LookupError:
        html = body.decode("utf-8", errors="replace")
    head = _Head()
    head.feed(html)
    m = head.meta
    title = _plain(m.get("og:title") or m.get("twitter:title") or head.title, 256)
    text = _plain(m.get("og:description") or m.get("twitter:description") or m.get("description"), 300)
    image = m.get("og:image:secure_url") or m.get("og:image") or m.get("og:image:url") or m.get("twitter:image") or ""
    if not title and not image:
        return None
    color = m.get("theme-color", "").lower()
    return {
        "title": title, "description": text, "provider": _plain(m.get("og:site_name"), 80) or _host(url), "author": "",
        "image": urljoin(url, image) if image else "", "color": color if re.fullmatch(r"#[0-9a-f]{6}", color) else None,
        "large": m.get("twitter:card", "") in ("summary_large_image", "player") or "og:video" in m or "og:video:url" in m,
    }


def _picture(data: bytes) -> tuple[bytes, str, int, int] | None:
    """Refaz a imagem (sem metadados e em tamanho de chat). GIF continua mexendo, então fica como veio."""
    try:
        im = Image.open(io.BytesIO(data))
        if im.format not in ("PNG", "JPEG", "GIF", "WEBP") or im.width * im.height > MAX_PIXELS or min(im.size) < 2:
            return None
        if getattr(im, "is_animated", False):
            return data, {"GIF": "gif", "WEBP": "webp", "PNG": "png"}.get(im.format, "gif"), im.width, im.height
        im.draft("RGB", (IMAGE_SIDE, IMAGE_SIDE))
        im.thumbnail((IMAGE_SIDE, IMAGE_SIDE))
        out = io.BytesIO()
        im.convert("RGBA" if "A" in im.getbands() or im.mode == "P" else "RGB").save(out, "WEBP", quality=82)
        return out.getvalue(), "webp", im.width, im.height
    except Exception:  # noqa: BLE001 — imagem estragada ou de propósito: fica sem
        return None


def read_link(url: str) -> tuple[dict | None, tuple[bytes, str, int, int] | None]:
    """Busca de verdade. Bloqueia: roda numa thread."""
    api = next((v for k, v in OEMBED.items() if _host(url) == k), None)
    if api:
        r = get_public_https(api + quote(url, safe=""), MAX_HTML, headers={"User-Agent": AGENT, "Accept": "application/json"}, deadline=DEADLINE)
        d = json.loads(r.content) if r.status == 200 else None
        if not isinstance(d, dict) or not d.get("title"):
            return None, None
        info = {"title": _plain(d["title"], 256), "description": "", "provider": _plain(d.get("provider_name"), 80), "author": _plain(d.get("author_name"), 100),
                "image": str(d.get("thumbnail_url") or ""), "color": None, "large": _host(url) != "open.spotify.com"}
    else:
        r = get_public_https(url, MAX_IMAGE, headers={"User-Agent": AGENT, "Accept": "text/html,image/*;q=0.8", "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.5"},
                             deadline=DEADLINE, cut=True, limits={"text/html": MAX_HTML, "application/xhtml+xml": MAX_HTML})
        if r.status != 200:
            return None, None
        kind = r.content_type.split(";")[0].strip().lower()
        if kind.startswith("image/"):
            pic = _picture(r.content)
            return ({"title": "", "description": "", "provider": "", "author": "", "color": None, "large": True}, pic) if pic else (None, None)
        if kind not in ("text/html", "application/xhtml+xml"):
            return None, None
        info = parse_page(r.content, r.content_type, r.url or url)
        if not info:
            return None, None
    pic = None
    if info["image"].startswith("https://"):
        try:
            got = get_public_https(info["image"], MAX_IMAGE, headers={"User-Agent": AGENT, "Accept": "image/*"}, deadline=DEADLINE)
            pic = _picture(got.content) if got.status == 200 else None
        except Exception:  # noqa: BLE001 — sem a imagem, o texto ainda serve
            pic = None
    return info, pic


async def card(url: str, owner: int) -> dict | None:
    """O cartão pronto, no mesmo formato dos que vêm do Discord."""
    now = time.monotonic()
    hit = _cache.get(url)
    if hit and now - hit[0] < CACHE_TTL:
        return hit[1]
    mine = [t for t in _recent.get(owner, []) if now - t < 3600]
    if len(mine) >= PER_USER_HOUR:
        return None
    _recent[owner] = [*mine, now]
    if len(_recent) > 2000:
        for k in [k for k, v in _recent.items() if now - v[-1] > 3600]:
            _recent.pop(k, None)
    out = None
    try:
        async with _gate:
            info, pic = await asyncio.to_thread(read_link, url)
        if info:
            image = await _keep(pic, owner) if pic else None
            large = bool(info["large"] or (image and "/gif" in url))
            out = {
                "color": info["color"], "author": {"name": info["author"], "icon": "", "url": ""} if info["author"] else None,
                "title": info["title"], "url": url, "description": info["description"], "fields": [],
                "image": image if large else None, "thumbnail": None if large else image, "footer": None, "provider": info["provider"],
            }
            if not (out["title"] or image):
                out = None
    except Exception as exc:  # noqa: BLE001 — site fora do ar, recusado ou estranho: o link fica sem prévia
        log.info("prévia: sem resposta (%s)", type(exc).__name__)
    _cache[url] = (now, out)
    if len(_cache) > 500:
        for k in sorted(_cache, key=lambda k: _cache[k][0])[:100]:
            _cache.pop(k, None)
    return out


async def _keep(pic: tuple[bytes, str, int, int], owner: int) -> dict | None:
    from .files import save_upload  # noqa: PLC0415

    data, ext, w, h = pic
    try:
        got = await save_upload(UploadFile(file=io.BytesIO(data), filename=f"previa.{ext}"), "attachment", owner)
    except HTTPException:
        return None  # cota cheia
    return {"file_id": got["id"], "url": got["url"], "width": w, "height": h}


async def attach(mid: int, channel: Any, author_id: int, content: str) -> None:
    """Busca as prévias e põe na mensagem, se ela ainda estiver igual."""
    from .moderacao import check_filter  # noqa: PLC0415
    from .routes.messages import emit, message_by_id  # noqa: PLC0415

    found = [c for c in await asyncio.gather(*(card(u, author_id) for u in links(content) if _wanted(u))) if c]
    cards = []
    for c in found:
        try:  # o filtro de palavras do servidor vale também para o que o site escreveu
            await check_filter(channel, " ".join((c["title"], c["description"], c["provider"], (c["author"] or {}).get("name", ""))))
            cards.append(c)
        except HTTPException:
            continue
    if not cards:
        return
    row = await pool().fetchrow(
        "UPDATE messages SET embeds = $1 WHERE id = $2 AND content = $3 AND forward_text IS NULL RETURNING channel_id, visible_to", json.dumps(cards), mid, content
    )
    if row:
        await emit(row["channel_id"], row["visible_to"], "message_update", await message_by_id(mid, 0))


def schedule(mid: int, channel: Any, author_id: int, content: str) -> None:
    """Chamado depois de gravar a mensagem. Não atrasa quem mandou."""
    if not ENABLED or not any(_wanted(u) for u in links(content)):
        return

    async def run() -> None:
        try:
            await attach(mid, channel, author_id, content)
        except Exception:  # noqa: BLE001 — prévia nunca derruba o chat
            log.exception("prévia de link falhou")

    t = asyncio.create_task(run())
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)
