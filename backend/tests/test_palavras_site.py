"""As listas dos minigames da sala rápida (lib/minijogos/palavras.ts, no site) são cópia das daqui."""

import json
import re
from pathlib import Path

from app import palavras

SITE = Path(__file__).resolve().parents[2] / "lib" / "minijogos" / "palavras.ts"


def _block(src: str, name: str) -> object:
    m = re.search(rf"export const {name}[^=]*= (.*?);\n", src, re.S)
    assert m, f"{name} sumiu de {SITE.name}"
    return json.loads(m.group(1))


def test_listas_do_site_batem_com_as_do_servidor():
    src = SITE.read_text(encoding="utf-8")
    temas = {k: {"nome": v["nome"], "palavras": v["palavras"]} for k, v in palavras.TEMAS.items()}
    assert _block(src, "TEMAS") == temas, "gere de novo lib/minijogos/palavras.ts a partir de app/palavras.py"
    assert _block(src, "QUINA") == palavras.QUINA
