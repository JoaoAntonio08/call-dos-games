"""Cliente HTTPS com DNS e conexão presos ao mesmo endereço público validado."""

from __future__ import annotations

import http.client
import ipaddress
import json
import socket
import ssl
import threading
import time
from concurrent.futures import Future
from dataclasses import dataclass
from urllib.parse import urldefrag, urljoin, urlparse, urlunsplit

MAX_RESPONSE = 64 * 1024
# consultas de DNS com prazo: cada uma na sua thread, e só estas ao mesmo tempo, contando as que ficaram para trás
_dns_slots = threading.BoundedSemaphore(16)


@dataclass(frozen=True)
class PublicTarget:
    host: str
    ip: str
    port: int
    path: str


@dataclass(frozen=True)
class OutboundResponse:
    status: int
    content: bytes
    content_type: str = ""
    url: str = ""

    def json(self):
        return json.loads(self.content)

    @property
    def text(self) -> str:
        return self.content.decode("utf-8", errors="replace")


def _public_ip(raw: str) -> str | None:
    try:
        address = ipaddress.ip_address(raw.split("%", 1)[0])
    except ValueError:
        return None
    return str(address) if address.is_global else None


def _resolve(host: str, port: int, deadline: float | None) -> list:
    """getaddrinfo não aceita prazo. Com deadline, quem espera desiste na hora certa e a consulta termina sozinha atrás."""

    def ask() -> list:
        return socket.getaddrinfo(host, port, type=socket.SOCK_STREAM, proto=socket.IPPROTO_TCP)

    if deadline is None:
        return ask()
    if not _dns_slots.acquire(timeout=max(0.0, deadline - time.monotonic())):
        raise TimeoutError("DNS ocupado")
    answer: Future = Future()

    def run() -> None:
        try:
            answer.set_result(ask())
        except BaseException as exc:  # noqa: BLE001 — quem espera é que trata
            answer.set_exception(exc)
        finally:
            _dns_slots.release()

    try:
        threading.Thread(target=run, daemon=True, name="previa-dns").start()
    except RuntimeError:
        _dns_slots.release()
        raise
    return answer.result(timeout=max(0.0, deadline - time.monotonic()))


def public_https_target(url: str, deadline: float | None = None) -> PublicTarget:
    """Resolve uma única vez e rejeita destinos locais, privados e reservados. deadline: o instante, em time.monotonic."""
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.fragment:
        raise ValueError("callback precisa ser uma URL HTTPS pública, sem credenciais ou fragmento")
    try:
        port = parsed.port or 443
    except ValueError as exc:
        raise ValueError("porta inválida") from exc
    if port != 443:
        raise ValueError("callback precisa usar a porta HTTPS padrão (443)")
    try:
        host = parsed.hostname.encode("idna").decode("ascii")
        infos = _resolve(host, port, deadline)
    except TimeoutError:
        raise
    except (OSError, UnicodeError) as exc:
        raise ValueError("não foi possível resolver o callback") from exc
    addresses = {_public_ip(info[4][0]) for info in infos}
    if not addresses or None in addresses:
        raise ValueError("callback resolveu para endereço não público")
    path = urlunsplit(("", "", parsed.path or "/", parsed.query, ""))
    return PublicTarget(host=host, ip=min(addresses, key=lambda a: (":" in a, a)), port=port, path=path)


class PinnedHTTPSConnection(http.client.HTTPSConnection):
    """Usa IP já validado para TCP, mantendo hostname original para SNI/certificado."""

    def __init__(self, target: PublicTarget, timeout: float):
        super().__init__(target.host, target.port, timeout=timeout, context=ssl.create_default_context())
        self._pinned_ip = target.ip
        self.live: socket.socket | None = None  # o http.client solta self.sock antes do fim da resposta

    def connect(self) -> None:
        sock = socket.create_connection((self._pinned_ip, self.port), self.timeout, self.source_address)
        try:
            # o aperto de mão vem depois de guardar o socket: assim o prazo total também consegue cortá-lo
            self.live = self.sock = self._context.wrap_socket(sock, server_hostname=self.host, do_handshake_on_connect=False)
            self.sock.do_handshake()
        except Exception:
            sock.close()
            raise


def post_public_https(url: str, payload: bytes, headers: dict[str, str], timeout: float = 6) -> OutboundResponse:
    target = public_https_target(url)
    connection = PinnedHTTPSConnection(target, timeout)
    try:
        connection.request("POST", target.path, body=payload, headers=headers)
        response = connection.getresponse()
        content = response.read(MAX_RESPONSE + 1)
        if len(content) > MAX_RESPONSE:
            raise ValueError("resposta do callback excedeu o limite")
        return OutboundResponse(response.status, content)
    finally:
        connection.close()


def _cut(connection: PinnedHTTPSConnection) -> None:
    sock = connection.live
    if sock is None:
        return  # ainda conectando: o create_connection tem o mesmo prazo
    try:
        # o shutdown do SSLSocket desfaz o TLS enquanto a outra thread lê; o do socket comum só encerra a conexão
        socket.socket.shutdown(sock, socket.SHUT_RDWR)
    except OSError:
        pass


def get_public_https(
    url: str, limit: int, *, headers: dict[str, str], deadline: float, redirects: int = 3, cut: bool = False, limits: dict[str, int] | None = None,
) -> OutboundResponse:
    """GET limitado em tamanho e em tempo total (deadline: o instante, em time.monotonic). Cada redirecionamento passa de novo por toda a validação do endereço.

    cut: em vez de recusar o que passa do limite, fica com o começo (HTML: o cabeçalho vem primeiro). limits: teto por tipo de conteúdo.
    """
    for _ in range(redirects + 1):
        url = urldefrag(url).url
        target = public_https_target(url, deadline)
        left = deadline - time.monotonic()
        if left <= 0:
            raise TimeoutError("tempo esgotado")
        connection = PinnedHTTPSConnection(target, left)
        # o timeout do socket vale por leitura; quem responde um byte por vez (até no TLS) é cortado aqui
        watch = threading.Timer(left, _cut, (connection,))
        watch.daemon = True
        watch.start()
        try:
            connection.connect()
            connection.request("GET", target.path, headers={"Accept-Encoding": "identity", **headers})
            response = connection.getresponse()
            if response.status in (301, 302, 303, 307, 308):
                url = urljoin(url, response.headers.get("Location") or "")
                continue
            if response.headers.get("Content-Encoding", "identity") != "identity":
                raise ValueError("resposta comprimida sem pedir")
            kind = response.headers.get("Content-Type", "")
            ceiling = (limits or {}).get(kind.split(";")[0].strip().lower(), limit)
            body = bytearray()
            while len(body) <= ceiling:
                if time.monotonic() >= deadline:
                    raise TimeoutError("tempo esgotado")
                chunk = response.read1(min(64 * 1024, ceiling + 1 - len(body)))
                if not chunk:
                    break
                body += chunk
            if time.monotonic() >= deadline:
                raise TimeoutError("tempo esgotado")
            if len(body) > ceiling and not (cut and kind.lower().startswith(("text/html", "application/xhtml"))):
                raise ValueError("resposta excedeu o limite")
            return OutboundResponse(response.status, bytes(body[:ceiling]), kind, url)
        finally:
            watch.cancel()
            connection.close()
    raise ValueError("redirecionamentos demais")
