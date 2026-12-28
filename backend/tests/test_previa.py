"""Prévia de link: quais links contam, o que se lê da página e os limites da busca."""

from __future__ import annotations

import asyncio
import io
import time

import pytest
from PIL import Image

from app import outbound, previa


def test_which_links_count():
    assert previa.links("olha https://a.com/x, e https://b.com/y?z=1. e de novo https://a.com/x") == ["https://a.com/x", "https://b.com/y?z=1"]
    for quiet in ("<https://a.com>", "`https://a.com`", "```\nhttps://a.com\n```", "||https://a.com/final||", "sem link"):
        assert previa.links(quiet) == [], quiet
    assert len(previa.links(" ".join(f"https://a.com/{i}" for i in range(9)))) == previa.MAX_LINKS
    assert previa._wanted("https://exemplo.com/x")
    for no in ("http://exemplo.com", "https://www.instagram.com/reel/abc/", previa.settings.public_url + "/x", "https://[::1"):
        assert not previa._wanted(no), no


def test_page_reading():
    page = """<html><head><meta charset="utf-8"><title>Reserva</title><meta property="og:title" content="I Use Arch &amp; Btw">
      <meta property="og:image" content="/img.png"><meta name="description" content="  uma\n linha "><meta name="theme-color" content="#FF00aa"></head>"""
    got = previa.parse_page(page.encode(), "text/html", "https://www.site.com/a/b")
    assert (got["title"], got["description"], got["image"], got["provider"], got["color"]) == ("I Use Arch & Btw", "uma linha", "https://www.site.com/img.png", "site.com", "#ff00aa")
    assert previa.parse_page("<title>Olá</title>".encode("latin-1"), "text/html; charset=ISO-8859-1", "https://x.com")["title"] == "Olá"
    assert previa.parse_page(b"<title>x</title>", "text/html; charset=nao-existe", "https://x.com")["title"] == "x"
    assert previa.parse_page(b"<p>nada</p>", "text/html", "https://x.com") is None
    assert previa.parse_page(b'<title>t</title><meta name="theme-color" content="red;x">', "text/html", "https://x.com")["color"] is None


def test_pictures_are_redone_and_bad_ones_refused():
    def make(fmt, size=(3000, 1500), **kw):
        out = io.BytesIO()
        Image.new("RGB", size, "red").save(out, fmt, **kw)
        return out.getvalue()

    data, ext, w, h = previa._picture(make("JPEG"))
    assert (ext, w, h) == ("webp", 1000, 500) and Image.open(io.BytesIO(data)).format == "WEBP"
    gif = make("GIF", (20, 20), save_all=True, append_images=[Image.new("RGB", (20, 20), "blue")])
    assert previa._picture(gif) == (gif, "gif", 20, 20)
    assert previa._picture(b"<svg onload=alert(1)>") is None
    assert previa._picture(make("PNG", (1, 1))) is None, "pixel de rastreio"
    assert previa._picture(make("BMP", (20, 20))) is None


class Net:
    """Internet de mentira: endereço -> (status, cabeçalhos, corpo)."""

    def __init__(self, monkeypatch, pages, ips=None):
        self.asked: list[str] = []
        net = self

        def resolve(host, port, **_):
            return [(2, 1, 6, "", ((ips or {}).get(host, "93.184.216.34"), port))]

        class Response:
            def __init__(self, page):
                self.status, self.headers, self._body = page[0], page[1], io.BytesIO(page[2])

            def read1(self, n):
                return self._body.read(n)

        class Connection:
            sock = None

            def __init__(self, target, timeout):
                self.target = target

            def connect(self):
                pass

            def request(self, method, path, headers):
                net.asked.append(self.target.host + path)
                self.page = pages[self.target.host + path]

            def getresponse(self):
                return Response(self.page)

            def close(self):
                pass

        monkeypatch.setattr(outbound.socket, "getaddrinfo", resolve)
        monkeypatch.setattr(outbound, "PinnedHTTPSConnection", Connection)


HTML = {"Content-Type": "text/html"}


def soon():
    return time.monotonic() + 5


def test_redirects_are_checked_every_time(monkeypatch):
    net = Net(monkeypatch, {"a.com/": (302, {"Location": "https://interno.com/"}, b""), "b.com/": (301, {"Location": "/fim#x"}, b""), "b.com/fim": (200, HTML, b"ok"),
                            "c.com/": (302, {"Location": "http://b.com/"}, b""), "d.com/": (302, {"Location": "/"}, b"")}, {"interno.com": "10.0.0.5"})
    get = lambda u: outbound.get_public_https(u, 100, headers={}, deadline=soon())  # noqa: E731
    with pytest.raises(ValueError):
        get("https://a.com/")
    assert "interno.com/" not in net.asked, "nem chegou a pedir para o endereço interno"
    got = get("https://b.com/")
    assert (got.content, got.url) == (b"ok", "https://b.com/fim")
    for bad in ("https://c.com/", "https://d.com/", "https://127.0.0.1:8000/", "https://user:x@b.com/"):
        with pytest.raises(ValueError):
            get(bad)


def test_size_and_time_limits(monkeypatch):
    Net(monkeypatch, {"a.com/": (200, HTML, b"x" * 500), "a.com/bin": (200, {"Content-Type": "image/png"}, b"x" * 500), "a.com/gz": (200, {**HTML, "Content-Encoding": "gzip"}, b"x")})
    with pytest.raises(ValueError):
        outbound.get_public_https("https://a.com/", 100, headers={}, deadline=soon())
    assert len(outbound.get_public_https("https://a.com/", 1000, headers={}, deadline=soon(), cut=True, limits={"text/html": 100}).content) == 100
    with pytest.raises(ValueError):
        outbound.get_public_https("https://a.com/bin", 100, headers={}, deadline=soon(), cut=True)
    with pytest.raises(ValueError):
        outbound.get_public_https("https://a.com/gz", 100, headers={}, deadline=soon())
    with pytest.raises(TimeoutError):
        outbound.get_public_https("https://a.com/", 1000, headers={}, deadline=time.monotonic())


def test_ipv4_comes_first(monkeypatch):
    monkeypatch.setattr(outbound.socket, "getaddrinfo", lambda *a, **k: [(10, 1, 6, "", ("2606:4700::1", 443, 0, 0)), (2, 1, 6, "", ("31.13.85.174", 443))])
    assert outbound.public_https_target("https://a.com/").ip == "31.13.85.174"


@pytest.mark.parametrize("sent", [b"", b"\x16\x03\x03\x40\x00"])
def test_slow_tls_is_cut(monkeypatch, sent):
    """O prazo vale desde o aperto de mão: nem quem fica mudo nem quem pinga um byte por vez segura a thread."""
    import socket
    import threading

    server = socket.create_server(("127.0.0.1", 0))
    stop = threading.Event()

    def serve():
        peer, _ = server.accept()
        try:
            peer.sendall(sent)
            while not stop.is_set():
                if sent:
                    peer.send(b"x")
                time.sleep(0.02)
        except OSError:
            pass
        peer.close()

    threading.Thread(target=serve, daemon=True).start()
    monkeypatch.setattr(outbound, "public_https_target", lambda url, deadline=None: outbound.PublicTarget("a.com", "127.0.0.1", server.getsockname()[1], "/"))
    start = time.monotonic()
    with pytest.raises((OSError, ValueError)):
        outbound.get_public_https("https://a.com/", 100, headers={}, deadline=start + 0.4)
    stop.set()
    server.close()
    assert time.monotonic() - start < 2


def test_slow_dns_does_not_hold_the_worker(monkeypatch):
    """O getaddrinfo não aceita prazo: quem busca desiste na hora, e as consultas presas têm um teto."""
    import threading

    stuck, asked, slots = threading.Event(), [], threading.BoundedSemaphore(2)

    def resolve(host, port, **_):
        asked.append(host)
        stuck.wait(10)
        return [(2, 1, 6, "", ("93.184.216.34", port))]

    monkeypatch.setattr(outbound.socket, "getaddrinfo", resolve)
    monkeypatch.setattr(outbound, "_dns_slots", slots)
    try:
        for n in range(3):
            start = time.monotonic()
            with pytest.raises(TimeoutError):
                outbound.get_public_https(f"https://{n}.com/", 100, headers={}, deadline=start + 0.2)
            assert time.monotonic() - start < 1
        assert asked == ["0.com", "1.com"], "a terceira nem abre outra thread"
    finally:
        stuck.set()
    assert slots.acquire(timeout=2) and slots.acquire(timeout=2), "as vagas voltam quando o DNS responde"
    slots.release(2)
    assert outbound.public_https_target("https://ok.com/", time.monotonic() + 2).ip == "93.184.216.34"

    def missing(*_, **__):
        raise OSError("não existe")

    monkeypatch.setattr(outbound.socket, "getaddrinfo", missing)
    with pytest.raises(ValueError):
        outbound.public_https_target("https://a.com/", time.monotonic() + 2)


def test_off_unless_asked():
    import os
    import subprocess
    import sys

    for value, on in ((None, "False"), ("0", "False"), ("", "False"), ("1", "True")):
        env = {k: v for k, v in os.environ.items() if k != "LINK_PREVIEWS"} | ({} if value is None else {"LINK_PREVIEWS": value})
        code = "import dotenv; dotenv.load_dotenv = lambda *a, **k: False; from app import previa; print(previa.ENABLED)"
        out = subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True, cwd=os.path.dirname(os.path.dirname(__file__)))
        assert out.stdout.strip() == on, (value, out.stderr[-500:])


def test_one_budget_for_page_and_picture(monkeypatch):
    seen = []

    def get(url, limit, *, headers, deadline, **_):
        seen.append(deadline)
        body = b'<title>t</title><meta property="og:image" content="/i.png">'
        return outbound.OutboundResponse(200, body, "text/html", url)

    monkeypatch.setattr(previa, "get_public_https", get)
    assert previa.read_link("https://a.com/")[0]["title"] == "t"
    assert len(seen) == 2 and seen[0] == seen[1]


def test_video_that_cannot_be_embedded_keeps_the_cover(monkeypatch):
    asked = []

    def get(url, limit, **_):
        asked.append(url)
        out = io.BytesIO()
        Image.new("RGB", (48, 36), "red").save(out, "JPEG")
        return outbound.OutboundResponse(200, out.getvalue(), "image/jpeg", url) if "ytimg" in url else outbound.OutboundResponse(401, b"Unauthorized")

    monkeypatch.setattr(previa, "get_public_https", get)
    info, pic = previa.read_link("https://youtube.com/shorts/z3L-4BgDm9s")
    assert (info["title"], info["provider"], pic[1:]) == ("", "YouTube", ("webp", 48, 36))
    assert asked[1] == "https://i.ytimg.com/vi/z3L-4BgDm9s/hqdefault.jpg"


@pytest.mark.asyncio
async def test_same_link_is_read_once_and_people_have_a_limit(monkeypatch):
    calls = []

    async def read(url):
        calls.append(url)
        await asyncio.sleep(0.01)
        return {"title": url}, None

    monkeypatch.setattr(previa, "_read", read)
    monkeypatch.setattr(previa, "PER_USER_HOUR", 2)
    previa._cache.clear()
    previa._recent.clear()
    got = await asyncio.gather(*(previa.fetch("https://a.com/1", n) for n in range(5)))
    assert calls == ["https://a.com/1"] and all(g[0] for g in got)
    await previa.fetch("https://a.com/2", 0)
    assert await previa.fetch("https://a.com/3", 0) == (None, None) and len(calls) == 2
    assert (await previa.fetch("https://a.com/3", 9))[0], "o limite é por pessoa"
    previa._recent.clear()


@pytest.mark.asyncio
async def test_queue_and_waiting_are_limited(monkeypatch):
    hold = asyncio.Event()

    async def attach(*_):
        await hold.wait()

    monkeypatch.setattr(previa, "ENABLED", True)
    monkeypatch.setattr(previa, "attach", attach)
    monkeypatch.setattr(previa, "MAX_PENDING", 3)
    for n in range(10):
        previa.schedule(n, {}, 1, "https://a.com/x")
    assert len(previa._tasks) == 3
    hold.set()
    await asyncio.gather(*previa._tasks)
    # quem não é atendido a tempo desiste, mesmo com a thread presa
    monkeypatch.setattr(previa, "PATIENCE", 0.1)
    monkeypatch.setattr(previa, "read_link", lambda url: time.sleep(0.5))
    start = time.monotonic()
    assert await previa._read("https://a.com/") == (None, None)
    assert time.monotonic() - start < 0.4
