"""Rodada ao vivo: relógio do jogo e lances de cada lado (gol contra conta para o adversário)."""

from __future__ import annotations

from datetime import datetime, timezone

from app.fantasy.fontes import _clock
from app.fantasy.rotas import round_view, state_of


def test_clock_only_while_playing():
    assert _clock({"displayClock": "67'", "type": {"name": "STATUS_SECOND_HALF"}}, "in") == "67'"
    assert _clock({"displayClock": "45'", "type": {"name": "STATUS_HALFTIME"}}, "in") == "Intervalo"
    assert _clock({"displayClock": "90'", "type": {"name": "STATUS_FULL_TIME"}}, "post") == ""


def test_round_view_sides_names_and_order():
    row = {
        "id": 1, "kickoff": datetime(2026, 12, 12, 19, tzinfo=timezone.utc), "status": "IN_PLAY", "live_state": "in", "live_clock": "70'",
        "home_goals": 2, "away_goals": 1, "home_name": "Casa FC", "away_name": "Fora EC", "home_team": 10, "away_team": 20,
        "live": [
            {"kind": "gol", "player": 7, "team": 10, "minute": 55, "penalty": True},
            {"kind": "amarelo", "player": 8, "team": 20, "minute": 12},
            {"kind": "gol_contra", "player": 9, "team": 20, "minute": 30},
            {"kind": "gol", "player": 5, "team": 20, "minute": 61},
            {"kind": "outra_coisa", "player": 1, "team": 10, "minute": 1},
        ],
    }
    [m] = round_view([row], {7: "Artilheiro", 8: "Volante", 9: "Zagueiro"})
    assert m["clock"] == "70'" and m["home"]["goals"] == 2 and m["away"]["name"] == "Fora EC"
    assert [(e["minute"], e["kind"], e["side"]) for e in m["events"]] == [
        (12, "amarelo", "away"), (30, "gol_contra", "home"), (55, "gol", "home"), (61, "gol", "away"),
    ]
    assert m["events"][2]["name"] == "Artilheiro" and m["events"][2]["penalty"] is True
    assert m["events"][3]["name"] is None  # jogador que ainda não está na base


def test_state_falls_back_to_football_data():
    assert state_of("pre", "FINISHED") == "post"
    assert state_of("pre", "PAUSED") == "in"
    assert state_of("pre", "TIMED") == "pre"
    assert state_of("in", "FINISHED") == "in"  # a ESPN manda quando casou
