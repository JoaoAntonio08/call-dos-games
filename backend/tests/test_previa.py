"""Prévia de link: quais links contam, o que se lê da página e os limites da busca."""

from __future__ import annotations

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


def test_redirects_are_checked_every_time(monkeypatch):
    net = Net(monkeypatch, {"a.com/": (302, {"Location": "https://interno.com/"}, b""), "b.com/": (301, {"Location": "/fim#x"}, b""), "b.com/fim": (200, HTML, b"ok"),
                            "c.com/": (302, {"Location": "http://b.com/"}, b""), "d.com/": (302, {"Location": "/"}, b"")}, {"interno.com": "10.0.0.5"})
    get = lambda u: outbound.get_public_https(u, 100, headers={})  # noqa: E731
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
        outbound.get_public_https("https://a.com/", 100, headers={})
    assert len(outbound.get_public_https("https://a.com/", 1000, headers={}, cut=True, limits={"text/html": 100}).content) == 100
    with pytest.raises(ValueError):
        outbound.get_public_https("https://a.com/bin", 100, headers={}, cut=True)
    with pytest.raises(ValueError):
        outbound.get_public_https("https://a.com/gz", 100, headers={})
    with pytest.raises(TimeoutError):
        outbound.get_public_https("https://a.com/", 1000, headers={}, deadline=0)


def test_ipv4_comes_first(monkeypatch):
    monkeypatch.setattr(outbound.socket, "getaddrinfo", lambda *a, **k: [(10, 1, 6, "", ("2606:4700::1", 443, 0, 0)), (2, 1, 6, "", ("31.13.85.174", 443))])
    assert outbound.public_https_target("https://a.com/").ip == "31.13.85.174"


def test_slow_drip_is_cut():
    """Um site que responde um byte por vez não segura a thread além do prazo."""
    import socket
    import threading

    a, b = socket.socketpair()
    stop = threading.Event()

    def drip():
        while not stop.is_set():
            try:
                b.send(b"x")
            except OSError:
                return
            time.sleep(0.02)

    threading.Thread(target=drip, daemon=True).start()
    timer = threading.Timer(0.2, outbound._cut, (a,))
    timer.start()
    start = time.monotonic()
    try:
        while a.recv(1):
            assert time.monotonic() - start < 3
    except OSError:
        pass
    stop.set()
    a.close()
    b.close()
    assert time.monotonic() - start < 2


@pytest.mark.asyncio
async def test_cache_and_hourly_limit(monkeypatch):
    calls = []
    monkeypatch.setattr(previa, "read_link", lambda url: (calls.append(url), ({"title": "T", "description": "", "provider": "", "author": "", "color": None, "large": False}, None))[1])
    monkeypatch.setattr(previa, "PER_USER_HOUR", 2)
    previa._cache.clear()
    previa._recent.clear()
    assert (await previa.card("https://a.com/1", 1))["title"] == "T"
    assert await previa.card("https://a.com/1", 1) and calls == ["https://a.com/1"]
    assert await previa.card("https://a.com/2", 1)
    assert await previa.card("https://a.com/3", 1) is None and len(calls) == 2
    assert await previa.card("https://a.com/3", 2), "o limite é por pessoa"
    previa._cache.clear()
    previa._recent.clear()
