"""Menção e começo do texto no aviso de mensagem."""

from app.routes.avisos_mensagem import mentioned, preview


def test_mentioned():
    assert mentioned("oi @Ana_1, tudo bem?") == ({"ana_1"}, False)
    assert mentioned("fala com o @beto.") == ({"beto.", "beto"}, False)
    assert mentioned("@todos bora") == (set(), True)
    assert mentioned("@Everyone!") == (set(), True)
    # e-mail e @@ não são menção
    assert mentioned("ana@beto.com e @@beto") == (set(), False)
    assert mentioned("@todosjuntos") == ({"todosjuntos"}, False)


def test_preview():
    assert preview("**oi**\n  tudo `bem`?", []) == "oi tudo bem?"
    assert preview("o final é ||ele morre|| viu", []) == "o final é ▇▇▇ viu"
    assert "morre" not in preview("||ele\nmorre||", [])
    assert preview("<a:festa:123456789012345678>", []) == ":festa:"
    assert preview("<e:gato:12>", []) == ":gato:"
    assert preview("x" * 500, []) == "x" * 140 + "…"
    assert preview("", '[{"gif": true}]') == "Mandou um GIF"
    assert preview("", [{"sticker": True}]) == "Mandou uma figurinha"
    assert preview("", [{"id": "1"}]) == "📎 Mandou um anexo"
    assert preview("", []) == "Mensagem nova"
