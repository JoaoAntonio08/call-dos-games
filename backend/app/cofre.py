"""Segredos guardados no banco (hoje, o refresh token do Spotify) ficam cifrados com AES-GCM.

A chave sai do JWT_SECRET (HKDF com um rótulo por uso): quem lê um backup do banco não leva o token junto.
Trocar o JWT_SECRET invalida o que estava guardado (o Spotify só precisa ser ligado de novo).
Valores antigos, gravados antes da cifra, não têm o prefixo e são aceitos uma vez para serem recifrados.
"""

from __future__ import annotations

import base64
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from .core import settings

PREFIX = "v1:"


def _key(label: str) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=b"cdg-cofre", info=label.encode()).derive(settings.jwt_secret.encode())


def seal(value: str, label: str) -> str:
    nonce = os.urandom(12)
    ct = AESGCM(_key(label)).encrypt(nonce, value.encode(), label.encode())
    return PREFIX + base64.urlsafe_b64encode(nonce + ct).decode()


def unseal(stored: str, label: str) -> tuple[str | None, bool]:
    """(valor, era_texto_puro). valor None = não dá para abrir (chave trocada ou dado mexido)."""
    if not stored.startswith(PREFIX):
        return stored, True
    try:
        raw = base64.urlsafe_b64decode(stored[len(PREFIX):].encode())
        return AESGCM(_key(label)).decrypt(raw[:12], raw[12:], label.encode()).decode(), False
    except (InvalidTag, ValueError):
        return None, False
