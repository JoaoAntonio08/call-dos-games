"""Web Push: a criptografia confere com o que o navegador faz para abrir (RFC 8291) e só serviços conhecidos recebem."""

from __future__ import annotations

import os
import struct

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app import webpush
from app.routes import avisos_call


def _ua_decrypt(body: bytes, ua_key: ec.EllipticCurvePrivateKey, auth: bytes) -> bytes:
    """O que o navegador faz (lado de quem recebe)."""
    salt, rs, idlen = body[:16], struct.unpack(">I", body[16:20])[0], body[20]
    as_public = body[21:21 + idlen]
    assert rs == 4096 and idlen == 65
    ua_public = webpush._raw_public(ua_key.public_key())
    shared = ua_key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_public))
    ikm = webpush._hkdf(auth, shared, b"WebPush: info\x00" + ua_public + as_public, 32)
    cek = webpush._hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = webpush._hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    plain = AESGCM(cek).decrypt(nonce, body[21 + idlen:], None)
    assert plain.endswith(b"\x02")
    return plain[:-1]


def test_browser_can_decrypt_the_push():
    ua = ec.generate_private_key(ec.SECP256R1())
    auth = os.urandom(16)
    payload = '{"title":"🔊 Ana entrou em Jogando"}'.encode()
    body = webpush.encrypt(payload, webpush.b64u(webpush._raw_public(ua.public_key())), webpush.b64u(auth))
    assert _ua_decrypt(body, ua, auth) == payload


def test_only_known_push_services():
    ok = ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=1", "https://web.push.apple.com/Q"]
    bad = ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://evil.com/fcm.googleapis.com", "https://notify.windows.com.evil.com/x", "https://127.0.0.1/x", "https://localhost/x"]
    assert all(webpush.allowed_endpoint(u) for u in ok)
    assert not any(webpush.allowed_endpoint(u) for u in bad)


def test_key_comes_from_env(monkeypatch):
    monkeypatch.delenv("VAPID_PRIVATE_KEY", raising=False)
    assert webpush.public_key() is None
    k = ec.generate_private_key(ec.SECP256R1())
    monkeypatch.setenv("VAPID_PRIVATE_KEY", webpush.b64u(k.private_numbers().private_value.to_bytes(32, "big")))
    assert webpush.public_key() == webpush.b64u(webpush._raw_public(k.public_key()))


def test_one_alert_per_call_every_ten_minutes():
    avisos_call._last.clear()
    assert avisos_call._cool(1, "call", now=1000)
    assert not avisos_call._cool(1, "call", now=1000 + 599)
    assert avisos_call._cool(1, "game", now=1001)  # jogo e call contam separado
    assert avisos_call._cool(2, "call", now=1001)
    assert avisos_call._cool(1, "call", now=1000 + 601)


def test_device_key_must_be_a_real_curve_point():
    good = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(
        webpush.serialization.Encoding.X962, webpush.serialization.PublicFormat.UncompressedPoint
    )
    auth = webpush.b64u(os.urandom(16))
    assert webpush.valid_keys(webpush.b64u(good), auth)
    # 65 bytes com o 0x04 na frente, mas fora da curva: antes passava e estourava no envio
    assert not webpush.valid_keys(webpush.b64u(b"\x04" + b"\x01" * 64), auth)
    assert not webpush.valid_keys(webpush.b64u(good), webpush.b64u(b"x" * 8))
    assert not webpush.valid_keys("%%%", auth)


def test_broken_subscription_does_not_block_the_others(monkeypatch):
    import asyncio

    monkeypatch.setenv("VAPID_PRIVATE_KEY", webpush.b64u(os.urandom(32)))
    bad = webpush.b64u(b"\x04" + b"\x01" * 64)
    auth = webpush.b64u(os.urandom(16))
    # chave estragada no banco: send devolve 0 em vez de levantar erro
    code = asyncio.run(webpush.send("https://fcm.googleapis.com/fcm/send/x", bad, auth, b"{}"))
    assert code == 0
