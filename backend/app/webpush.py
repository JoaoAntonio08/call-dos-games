"""Web Push sem biblioteca nova: criptografia aes128gcm (RFC 8291) e assinatura VAPID (RFC 8292).

A chave fica em VAPID_PRIVATE_KEY (base64url dos 32 bytes da chave P-256, o mesmo formato das bibliotecas de web push).
Sem chave, os avisos com o app fechado ficam desligados e o resto do app funciona igual.
Gerar uma: python -m app.webpush (imprime as duas chaves; só a privada vai para o .env do host).
"""

from __future__ import annotations

import base64
import os
import struct
import time
from urllib.parse import urlsplit

import httpx
import jwt
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF



def env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()

# só serviços de push conhecidos: o endereço vem do navegador, e o servidor não pode virar um "faz requisição pra qualquer lugar"
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", ".notify.windows.com", ".push.apple.com")


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64u(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def allowed_endpoint(url: str) -> bool:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    return parts.scheme == "https" and not parts.port and any(host == h or (h.startswith(".") and host.endswith(h)) for h in PUSH_HOSTS)


def valid_keys(p256dh: str, auth: str) -> bool:
    """A chave do aparelho tem de ser um ponto P-256 de verdade (só o tamanho certo não basta: a criptografia falharia no envio)."""
    try:
        raw = unb64u(p256dh)
        if len(raw) != 65 or len(unb64u(auth)) != 16:
            return False
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw)
    except (ValueError, TypeError):
        return False
    return True


def _private_key() -> ec.EllipticCurvePrivateKey | None:
    raw = env("VAPID_PRIVATE_KEY", "").strip()
    if not raw:
        return None
    try:
        return ec.derive_private_key(int.from_bytes(unb64u(raw), "big"), ec.SECP256R1())
    except ValueError:
        return None


def _raw_public(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def public_key() -> str | None:
    """A chave pública que o navegador usa para assinar (applicationServerKey), ou None sem configuração."""
    k = _private_key()
    return b64u(_raw_public(k.public_key())) if k else None


def _hkdf(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


def encrypt(payload: bytes, p256dh: str, auth: str, *, salt: bytes | None = None, server_key: ec.EllipticCurvePrivateKey | None = None) -> bytes:
    """Corpo aes128gcm de um registro só (RFC 8291 §3/§4)."""
    ua_public = unb64u(p256dh)
    auth_secret = unb64u(auth)
    salt = salt or os.urandom(16)
    as_key = server_key or ec.generate_private_key(ec.SECP256R1())
    as_public = _raw_public(as_key.public_key())
    shared = as_key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public))
    ikm = _hkdf(auth_secret, shared, b"WebPush: info\x00" + ua_public + as_public, 32)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    body = AESGCM(cek).encrypt(nonce, payload + b"\x02", None)  # \x02: último registro
    return salt + struct.pack(">I", 4096) + bytes([len(as_public)]) + as_public + body


def _vapid_header(endpoint: str, key: ec.EllipticCurvePrivateKey) -> str:
    parts = urlsplit(endpoint)
    from .core import settings  # noqa: PLC0415 — aqui para o gerador de chave rodar sem o .env

    claims = {"aud": f"{parts.scheme}://{parts.netloc}", "exp": int(time.time()) + 12 * 3600, "sub": env("VAPID_SUBJECT", "") or settings.public_url}
    token = jwt.encode(claims, key, algorithm="ES256")
    return f"vapid t={token}, k={b64u(_raw_public(key.public_key()))}"


async def send(endpoint: str, p256dh: str, auth: str, payload: bytes, ttl: int = 600) -> int:
    """Manda um aviso. Devolve o status HTTP (404/410 = inscrição morta, pode apagar); 0 se não deu para mandar."""
    key = _private_key()
    if not key or not allowed_endpoint(endpoint):
        return 0
    headers = {
        "Authorization": _vapid_header(endpoint, key),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "TTL": str(ttl),
        "Urgency": "high",
    }
    try:
        body = encrypt(payload, p256dh, auth)
        async with httpx.AsyncClient(timeout=8, follow_redirects=False) as c:
            r = await c.post(endpoint, content=body, headers=headers)
        return r.status_code
    except (httpx.HTTPError, ValueError, TypeError):
        # inscrição com chave estragada (ou serviço fora do ar) não pode derrubar o aviso dos outros
        return 0


if __name__ == "__main__":  # gera um par de chaves para o host
    k = ec.generate_private_key(ec.SECP256R1())
    print("VAPID_PRIVATE_KEY=" + b64u(k.private_numbers().private_value.to_bytes(32, "big")))
    print("# chave pública (o app busca sozinho em /push/chave): " + b64u(_raw_public(k.public_key())))
