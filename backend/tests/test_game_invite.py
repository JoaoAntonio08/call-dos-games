"""Convite de jogo ("chama pra jogar"): só para quem vê o seu jogo, sem spam, e só o convidado responde."""

from __future__ import annotations

import asyncio

import pytest

from app.core import Auth
from app.routes import voz


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    voz._invite_pair.clear()
    voz._invite_sent.clear()
    voz._invites.clear()
    sent: list[tuple[list[int], str, dict]] = []

    async def send(users, event, data):
        sent.append((list(users), event, data))

    async def audience_of(uid):
        return {1, 2, uid} if uid in (1, 2) else {uid}

    async def fetch_user(uid):
        return {"id": uid}

    async def can_access_channel(uid, cid):
        return {"type": "voice", "name": "Geral", "server_id": 50} if cid == 900 else None

    monkeypatch.setattr(voz.hub, "send", send)
    monkeypatch.setattr(voz.hub, "audience_of", audience_of)
    monkeypatch.setattr(voz.hub, "games", {2: {"name": "Minecraft"}, 3: {"name": "Valorant"}})
    monkeypatch.setattr(voz.hub, "user_voice", {1: 900})
    monkeypatch.setattr(voz, "fetch_user", fetch_user)
    monkeypatch.setattr(voz, "user_out", lambda u: {"id": str(u["id"])})
    monkeypatch.setattr(voz, "can_access_channel", can_access_channel)
    return sent


def call(coro):
    return asyncio.run(coro)


def test_invite_reaches_the_player_with_my_call(clean):
    call(voz.game_invite("2", Auth(1, "s")))
    users, event, data = clean[-1]
    assert users == [2] and event == "jogo_convite"
    assert data["game"] == "Minecraft" and data["channel_id"] == "900" and data["server_id"] == "50"


def test_cannot_invite_who_does_not_see_me_or_is_not_playing():
    with pytest.raises(Exception) as e:
        call(voz.game_invite("3", Auth(1, "s")))
    assert getattr(e.value, "status_code", 0) == 404, "sem servidor, DM ou amizade em comum: nem sabe que existe"
    voz.hub.games.pop(2)
    with pytest.raises(Exception) as e:
        call(voz.game_invite("2", Auth(1, "s")))
    assert getattr(e.value, "status_code", 0) == 400
    with pytest.raises(Exception):
        call(voz.game_invite("1", Auth(1, "s")))


def test_one_invite_per_person_per_minute_and_a_window_limit():
    assert voz.invite_wait(1, 2, 1000) == 0
    voz._note_invite(1, 2, 1000)
    assert voz.invite_wait(1, 2, 1030) > 0, "de novo em 30 s: espera"
    assert voz.invite_wait(1, 2, 1061) == 0, "depois de um minuto pode"
    for i in range(voz.INVITE_MAX_IN_WINDOW):
        voz._note_invite(1, 100 + i, 2000 + i)
    assert voz.invite_wait(1, 999, 2010) > 0, "8 convites em 10 minutos: para"
    assert voz.invite_wait(1, 999, 2000 + voz.INVITE_WINDOW + 10) == 0


def test_only_the_invited_answers_and_only_once(clean):
    call(voz.game_invite("2", Auth(1, "s")))
    inv = clean[-1][2]["id"]
    with pytest.raises(Exception):
        call(voz.game_invite_reply(inv, voz.GameInviteReply(yes=True), Auth(3, "s")))
    call(voz.game_invite_reply(inv, voz.GameInviteReply(yes=True), Auth(2, "s")))
    users, event, data = clean[-1]
    assert users == [1] and event == "jogo_resposta" and data["yes"] is True and data["game"] == "Minecraft"
    with pytest.raises(Exception):
        call(voz.game_invite_reply(inv, voz.GameInviteReply(yes=False), Auth(2, "s")))


# ------------------------------------------------------------------ convite para transmitir


class StatusDb:
    def __init__(self, status="online"):
        self.status = status

    async def fetchval(self, q, *a):
        return self.status

    async def fetch(self, q, *a):
        return []


@pytest.fixture
def tela(clean, monkeypatch):
    async def can_access_channel(uid, cid):
        return {"id": 900, "type": "voice", "name": "Geral", "server_id": 50} if cid == 900 else None

    monkeypatch.setattr(voz, "can_access_channel", can_access_channel)
    monkeypatch.setattr(voz.hub, "sockets", {2: {object()}})
    db = StatusDb()
    monkeypatch.setattr(voz, "pool", lambda: db)
    return clean, db


def test_stream_invite_takes_both_to_my_call_and_answer_brings_the_channel(tela):
    sent, _ = tela
    out = call(voz.stream_invite("2", Auth(1, "s")))
    assert out["channel_name"] == "Geral"
    users, event, data = sent[-1]
    assert users == [2] and event == "tela_convite" and data["channel_id"] == "900"
    call(voz.game_invite_reply(data["id"], voz.GameInviteReply(yes=True), Auth(2, "s")))
    users, event, data = sent[-1]
    assert users == [1] and event == "tela_resposta" and data["yes"] and data["channel_id"] == "900"


def test_stream_invite_respects_do_not_disturb_offline_and_no_common_call(tela, monkeypatch):
    _, db = tela
    db.status = "dnd"
    with pytest.raises(Exception) as e:
        call(voz.stream_invite("2", Auth(1, "s")))
    assert getattr(e.value, "status_code", 0) == 409
    db.status = "invisible"
    with pytest.raises(Exception) as e:
        call(voz.stream_invite("2", Auth(1, "s")))
    assert getattr(e.value, "status_code", 0) == 409, "invisível conta como fora: não revela que está on"
    db.status = "online"
    monkeypatch.setattr(voz.hub, "user_voice", {})
    with pytest.raises(Exception) as e:
        call(voz.stream_invite("2", Auth(1, "s")))
    assert getattr(e.value, "status_code", 0) == 400, "sem call aberta e sem canal de voz em comum"
