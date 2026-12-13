"""Moderação: regras do AutoMod, nível de verificação e limpeza da configuração."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app import moderacao as md


def test_words_match_whole_words_without_accents_and_prefix_with_star():
    assert md.word_hit("Que TROÇO chato", ["troco"]) == "troco", "sem acento e sem maiúscula"
    assert md.word_hit("trocou de canal", ["troco"]) is None, "palavra inteira"
    assert md.word_hit("trocou de canal", ["troc*"]) == "troc*", "com * pega o começo"
    assert md.word_hit("nada aqui", ["", "*"]) is None


def test_links_respect_the_allow_list_and_catch_invites():
    assert md.link_hit("olha https://youtube.com/watch?v=1", ["youtube.com"]) is None
    assert md.link_hit("olha https://m.youtube.com/x", ["youtube.com"]) is None, "subdomínio do permitido passa"
    assert md.link_hit("baixa em http://site-ruim.com/x", ["youtube.com"]) == "site-ruim.com"
    assert md.link_hit("entra aí discord.gg/abc123", []) == "discord.gg/abc123"
    assert md.link_hit("sem link nenhum", []) is None


def test_spam_watch_fast_or_repeated():
    w = md.SpamWatch()
    assert not any(w.hit(1, 2, f"oi {i}", now=100 + i) for i in range(5)), "uma por segundo não é spam"
    w2 = md.SpamWatch()
    hits = [w2.hit(1, 2, f"msg {i}", now=100 + i * 0.5) for i in range(7)]
    assert hits[-1], "7 mensagens em 3 segundos"
    w3 = md.SpamWatch()
    assert [w3.hit(1, 2, "COMPRA AQUI", now=t) for t in (100, 110, 120)] == [False, False, True], "a mesma 3 vezes em 30 s"
    assert not w3.hit(1, 3, "COMPRA AQUI", now=121), "conta por pessoa"


def test_verdict_and_mentions_limit():
    cfg = md.clean_automod({"mentions": {"on": True, "limit": 2}, "words": {"on": True, "list": ["Feio", "feio", " "]}})
    assert cfg["words"]["list"] == ["feio"], "sem repetidas nem vazias"
    assert md.automod_verdict(cfg, 1, 2, "@ana @beto @caio oi")[0] == "mentions"
    assert md.automod_verdict(cfg, 1, 2, "@ana @beto oi") is None
    assert md.automod_verdict(cfg, 1, 2, "que feio") == ("words", "feio")


def test_clean_automod_drops_nonsense():
    cfg = md.clean_automod({"mentions": {"limit": 999}, "timeout_minutes": 7, "alert_channel": "abc", "links": {"allow": ["www.YouTube.com", ""]}})
    assert cfg["mentions"]["limit"] == 50 and cfg["timeout_minutes"] == 10 and cfg["alert_channel"] is None
    assert cfg["links"]["allow"] == ["youtube.com"]
    assert md.clean_automod("lixo") == md.clean_automod({})


def test_verification_levels():
    now = datetime(2026, 12, 13, 12, tzinfo=timezone.utc)
    new_account, old_account = now - timedelta(minutes=2), now - timedelta(days=30)
    just_joined, long_ago = now - timedelta(minutes=3), now - timedelta(days=1)
    assert md.verification_wait("nenhum", new_account, just_joined, now) == ""
    assert "Falta 4 min" in md.verification_wait("baixo", new_account, long_ago, now)
    assert md.verification_wait("baixo", old_account, just_joined, now) == ""
    assert "acabou de entrar" in md.verification_wait("medio", old_account, just_joined, now)
    assert "dias" in md.verification_wait("alto", now - timedelta(days=1), long_ago, now)
    assert md.verification_wait("alto", old_account, long_ago, now) == ""
