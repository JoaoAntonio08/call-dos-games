"""Achados da auditoria da 3.0.0 (contas puras): Retry-After, conciliação súmula x placar e espera da rodada."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app.fantasy.fontes import RETRY_AFTER_MAX, SourceBusy, check, retry_after
from app.fantasy.parciais import live_counts, reconcile
from app.fantasy.pontos import TABELA
from app.fantasy.rodadas import GIVE_UP, round_done


def test_retry_after_seconds_date_and_garbage():
    now = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)
    assert retry_after("120") == 120.0
    assert retry_after("Fri, 11 Dec 2026 12:05:00 GMT", now) == 300.0
    assert retry_after("Fri, 11 Dec 2026 11:00:00 GMT", now) == 0.0  # data no passado: tenta já
    assert retry_after("99999999") == RETRY_AFTER_MAX  # nunca mais que 6 h
    assert retry_after("²") is None and retry_after("amanhã") is None and retry_after(None) is None


def test_busy_source_raises_with_its_wait():
    req = httpx.Request("GET", "https://example.invalid/x")
    with pytest.raises(SourceBusy) as e:
        check(httpx.Response(429, headers={"Retry-After": "30"}, request=req))
    assert e.value.retry_after == 30.0 and e.value.status == 429
    with pytest.raises(SourceBusy):
        check(httpx.Response(503, request=req))
    with pytest.raises(httpx.HTTPStatusError):
        check(httpx.Response(500, request=req))
    check(httpx.Response(200, request=req))


def test_scoreboard_goal_newer_than_sheet_counts_once():
    # súmula (mais velha) já tem 1 gol do 7; o placar tem 2 gols do 7 e 1 do 9, e um vermelho do 5 (que tinha amarelo)
    sheet = {7: {"G": 1, "CA": 0}, 5: {"CA": 1, "CV": 0}}
    events = [
        {"kind": "gol", "player": 7}, {"kind": "gol", "player": 7}, {"kind": "gol", "player": 9},
        {"kind": "amarelo", "player": 5}, {"kind": "vermelho", "player": 5},
    ]
    live = {7: 10.0, 5: -1.0}
    goals = {7: 1}
    reconcile(sheet, events, live, goals)
    assert live[7] == pytest.approx(10.0 + TABELA["G"])  # só o gol que faltava
    assert live[9] == pytest.approx(TABELA["G"])  # entrou depois da súmula
    assert goals == {7: 2, 9: 1}
    # segundo amarelo depois da súmula: sai o amarelo contado, entra o vermelho
    assert live[5] == pytest.approx(-1.0 - TABELA["CA"] + TABELA["CV"])
    # súmula em dia: nada muda
    live2, goals2 = {7: 10.0}, {7: 2}
    reconcile({7: {"G": 2}}, events[:2], live2, goals2)
    assert live2 == {7: 10.0} and goals2 == {7: 2}
    assert live_counts(events)[5] == {"CV": 1}


def test_round_waits_for_sheet_to_be_scored_but_not_forever():
    now = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)
    m = {"stats_done": True, "scored": False, "live_state": "post", "kickoff": now - timedelta(hours=3)}
    assert round_done([m], now) is False
    assert round_done([dict(m, scored=True)], now) is True
    assert round_done([dict(m, kickoff=now - GIVE_UP - timedelta(hours=1))], now) is True
