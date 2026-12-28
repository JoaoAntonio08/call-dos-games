"""Prévia de link no chat: título, texto e imagem do site, como no Discord.

Quem busca é o servidor, nunca o aparelho de quem lê (o site de fora não fica sabendo quem está na conversa).
Só HTTPS em endereço público, com o DNS preso ao endereço conferido a cada redirecionamento, tamanho e tempo limitados.
A imagem é refeita e guardada aqui. `<https://...>`, código e spoiler não ganham prévia. Vem desligada: LINK_PREVIEWS=1 liga.
"""

from __future__ import annotations

import asyncio
import io
import json
import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from typing import Any
from urllib.parse import quote, urljoin, urlparse

from fastapi import HTTPException, UploadFile
from PIL import Image

from .core import env, pool, settings
from .outbound import get_public_https

Picture = tuple[bytes, str, int, int]

log = logging.getLogger("cdg.previa")

ENABLED = env("LINK_PREVIEWS", "0") == "1"
MAX_LINKS = 3
MAX_HTML = 768 * 1024
MAX_IMAGE = 5 * 1024 * 1024
MAX_PIXELS = 40_000_000
IMAGE_SIDE = 1000
BUDGET = 10.0  # um link inteiro: DNS, conexão, redirecionamentos, página e imagem
PATIENCE = 25.0  # contando a espera na fila; passou disso, o link fica sem prévia
WORKERS = 4
MAX_PENDING = 40  # mensagens esperando prévia ao mesmo tempo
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
# threads só daqui: um DNS que não responde não segura as outras tarefas do servidor
_pool = ThreadPoolExecutor(max_workers=WORKERS, thread_name_prefix="previa")
_tasks: set[asyncio.Task] = set()
_reading: dict[str, asyncio.Task] = {}  # o mesmo link em duas mensagens é buscado uma vez só
_finish = asyncio.Lock()  # guardar, pôr na mensagem e apagar sobras: um de cada vez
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


def parse_youtube_id(url: str) -> str | None:
    if _host(url) not in ("youtube.com", "youtu.be"):
        return None
    m = re.search(r"(?:youtu\.be/|[?&]v=|/(?:shorts|live|embed)/)([\w-]{11})(?![\w-])", url)
    return m.group(1) if m else None


def read_link(url: str) -> tuple[dict | None, Picture | None]:
    """Busca de verdade. Bloqueia: roda numa thread. O prazo é um só para tudo o que for pedido."""
    end = time.monotonic() + BUDGET
    api = next((v for k, v in OEMBED.items() if _host(url) == k), None)
    if api:
        r = get_public_https(api + quote(url, safe=""), MAX_HTML, headers={"User-Agent": AGENT, "Accept": "application/json"}, deadline=end)
        d = json.loads(r.content) if r.status == 200 else None
        video = parse_youtube_id(url)
        if video and r.status in (401, 403):
            # o dono não deixa incorporar: não há título, mas a capa é pública
            d = {"title": "", "provider_name": "YouTube", "thumbnail_url": f"https://i.ytimg.com/vi/{video}/hqdefault.jpg"}
        if not isinstance(d, dict) or not (d.get("title") or d.get("thumbnail_url")):
            return None, None
        info = {"title": _plain(d.get("title"), 256), "description": "", "provider": _plain(d.get("provider_name"), 80), "author": _plain(d.get("author_name"), 100),
                "image": str(d.get("thumbnail_url") or ""), "color": None, "large": _host(url) != "open.spotify.com"}
    else:
        r = get_public_https(url, MAX_IMAGE, headers={"User-Agent": AGENT, "Accept": "text/html,image/*;q=0.8", "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.5"},
                             deadline=end, cut=True, limits={"text/html": MAX_HTML, "application/xhtml+xml": MAX_HTML})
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
            got = get_public_https(info["image"], MAX_IMAGE, headers={"User-Agent": AGENT, "Accept": "image/*"}, deadline=end)
            pic = _picture(got.content) if got.status == 200 else None
        except Exception:  # noqa: BLE001 — sem a imagem, o texto ainda serve
            pic = None
    return info, pic


async def _read(url: str) -> tuple[dict | None, Picture | None]:
    try:
        async with asyncio.timeout(PATIENCE):
            return await asyncio.get_running_loop().run_in_executor(_pool, read_link, url)
    except Exception as exc:  # noqa: BLE001 — site fora do ar, recusado, lento ou estranho: o link fica sem prévia
        log.info("prévia: sem resposta (%s)", type(exc).__name__)
        return None, None


def _cached(url: str) -> tuple[bool, dict | None]:
    hit = _cache.get(url)
    return (True, hit[1]) if hit and time.monotonic() - hit[0] < CACHE_TTL else (False, None)


def _remember(url: str, value: dict | None) -> None:
    _cache.pop(url, None)
    _cache[url] = (time.monotonic(), value)
    while len(_cache) > 500:
        _cache.pop(next(iter(_cache)))


async def fetch(url: str, owner: int) -> tuple[dict | None, Picture | None]:
    """O que o site diz, ainda só na memória. Quem chega no meio espera a mesma busca."""
    task = _reading.get(url)
    if task is None:
        if _cached(url)[0]:
            return None, None  # quem monta o cartão usa o que já está pronto
        now = time.monotonic()
        mine = [t for t in _recent.get(owner, []) if now - t < 3600]
        if len(mine) >= PER_USER_HOUR:
            return None, None
        _recent[owner] = [*mine, now]
        if len(_recent) > 2000:
            for k in [k for k, v in _recent.items() if now - v[-1] > 3600]:
                _recent.pop(k, None)
        task = _reading[url] = asyncio.create_task(_read(url))
        task.add_done_callback(lambda _: _reading.pop(url, None))
    got = await asyncio.shield(task)
    if got[0] is None:
        _remember(url, None)
    return got


async def _keep(pic: Picture, owner: int) -> dict | None:
    from .files import save_upload  # noqa: PLC0415

    data, ext, w, h = pic
    try:
        got = await save_upload(UploadFile(file=io.BytesIO(data), filename=f"previa.{ext}"), "attachment", owner)
    except HTTPException:
        return None  # cota cheia
    return {"file_id": got["id"], "url": got["url"], "width": w, "height": h}


async def _card(url: str, info: dict | None, pic: Picture | None, owner: int, created: list[dict]) -> dict | None:
    """O cartão pronto, no mesmo formato dos que vêm do Discord. O que for guardado agora entra em `created`."""
    known, ready = _cached(url)
    if known and (ready is None or await _stored(ready)):
        return ready
    if not info:
        return None
    image = await _keep(pic, owner) if pic else None
    large = bool(info["large"] or (image and "/gif" in url))
    out = {
        "color": info["color"], "author": {"name": info["author"], "icon": "", "url": ""} if info["author"] else None,
        "title": info["title"], "url": url, "description": info["description"], "fields": [],
        "image": image if large else None, "thumbnail": None if large else image, "footer": None, "provider": info["provider"],
    }
    if image:
        created.append(out)
    return out if out["title"] or image else None


def _files(embeds: Any) -> list[int]:
    """Imagens guardadas aqui por estes cartões."""
    embeds = json.loads(embeds) if isinstance(embeds, str) else embeds
    return [int(e[k]["file_id"]) for e in embeds or [] if isinstance(e, dict) for k in ("image", "thumbnail") if (e.get(k) or {}).get("file_id")]


async def _stored(card: dict) -> bool:
    ids = _files([card])
    return not ids or bool(await pool().fetchval("SELECT 1 FROM files WHERE id = $1", ids[0]))


async def _drop(embeds: Any) -> None:
    """Apaga as imagens destes cartões que nenhuma mensagem usa mais (a encaminhada continua com a dela)."""
    for fid in dict.fromkeys(_files(embeds)):
        gone = await pool().fetchrow(
            """DELETE FROM files WHERE id = $1 AND kind = 'attachment'
                 AND NOT EXISTS (SELECT 1 FROM messages WHERE embeds @> $2::jsonb OR embeds @> $3::jsonb) RETURNING path, still_path""",
            fid, json.dumps([{"image": {"file_id": str(fid)}}]), json.dumps([{"thumbnail": {"file_id": str(fid)}}]),
        )
        if gone:
            for url in [u for u, (_, c) in _cache.items() if c and fid in _files([c])]:
                _cache.pop(url, None)
        for rel in (gone["path"], gone["still_path"]) if gone else ():
            if rel:
                (settings.upload_dir / rel).unlink(missing_ok=True)


async def forget(embeds: Any) -> None:
    """A mensagem saiu ou trocou de link: devolve o espaço das imagens dela. Nunca derruba quem chamou."""
    if not _files(embeds):
        return
    try:
        async with _finish:
            await _drop(embeds)
    except Exception:  # noqa: BLE001
        log.exception("prévia: não limpei a imagem")


async def attach(mid: int, channel: Any, author_id: int, content: str) -> None:
    """Busca as prévias e põe na mensagem, se ela ainda estiver igual. Nada é guardado antes de conferir."""
    from .moderacao import check_filter  # noqa: PLC0415
    from .routes.messages import emit, message_by_id  # noqa: PLC0415

    urls = [u for u in links(content) if _wanted(u)]
    got = await asyncio.gather(*(fetch(u, author_id) for u in urls))
    row = None
    before: Any = None
    async with _finish:
        if not await pool().fetchval("SELECT 1 FROM messages WHERE id = $1 AND content = $2 AND forward_text IS NULL", mid, content):
            return
        created: list[dict] = []
        try:
            cards: list[dict] = []
            for url, (info, pic) in zip(urls, got):
                says = info or _cached(url)[1]
                if not says:
                    continue
                author = says["author"] if isinstance(says["author"], str) else (says["author"] or {}).get("name", "")
                try:  # o filtro de palavras do servidor vale também para o que o site escreveu
                    await check_filter(channel, " ".join((says["title"], says["description"], says["provider"], author)))
                except HTTPException:
                    continue
                card = await _card(url, info, pic, author_id, created)
                if card:
                    cards.append(card)
            if cards:
                async with pool().acquire() as con, con.transaction():
                    before = await con.fetchval("SELECT embeds FROM messages WHERE id = $1 FOR UPDATE", mid)
                    row = await con.fetchrow(
                        "UPDATE messages SET embeds = $1 WHERE id = $2 AND content = $3 AND forward_text IS NULL RETURNING channel_id, visible_to",
                        json.dumps(cards), mid, content,
                    )
            if row:
                for card in cards:
                    _remember(card["url"], card)
        finally:
            if not row and created:  # editou ou apagou bem no meio
                await _drop(created)
        if row:
            await _drop(before)  # trocou e voltou o link: duas buscas da mesma mensagem, vale a última
    if row:
        await emit(row["channel_id"], row["visible_to"], "message_update", await message_by_id(mid, 0))


def schedule(mid: int, channel: Any, author_id: int, content: str) -> None:
    """Chamado depois de gravar a mensagem. Não atrasa quem mandou."""
    if not ENABLED or not any(_wanted(u) for u in links(content)):
        return
    if len(_tasks) >= MAX_PENDING:
        log.info("prévia: fila cheia, a mensagem fica só com o link")
        return

    async def run() -> None:
        try:
            await attach(mid, channel, author_id, content)
        except Exception:  # noqa: BLE001 — prévia nunca derruba o chat
            log.exception("prévia de link falhou")

    t = asyncio.create_task(run())
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)
