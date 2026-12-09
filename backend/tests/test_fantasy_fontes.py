"""Fantasy, fase 1: leitura das fontes com respostas salvas (sem internet)."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from app.fantasy.fontes import (
    espn_day,
    parse_espn_scoreboard,
    parse_espn_summary,
    parse_fd_matches,
    parse_narration,
    position_of,
)
from app.fantasy.ligacao import link
from app.fantasy.orcamento import live_interval

FIX = Path(__file__).parent / "fixtures" / "fantasy"


def load(name: str) -> dict:
    return json.loads((FIX / name).read_text(encoding="utf-8"))


def test_football_data_reads_round_and_teams():
    matches = parse_fd_matches(load("fd_bsa_20261018.json"))
    assert len(matches) == 6
    assert all(m.round and m.season == 2026 for m in matches)
    first = min(matches, key=lambda m: m.kickoff)
    assert first.kickoff == datetime(2026, 10, 18, tzinfo=timezone.utc)
    assert first.home.id and first.away.id


def test_scoreboard_reads_goals_and_cards_of_every_game():
    events = parse_espn_scoreboard(load("espn_scoreboard_20261018.json"))
    assert len(events) == 4
    assert all(e.state == "post" for e in events)
    kinds = {x.kind for e in events for x in e.events}
    assert "gol" in kinds and "amarelo" in kinds
    # o placar bate com os gols ao vivo (gol contra conta para o outro time)
    for e in events:
        goals = [x for x in e.events if x.kind in ("gol", "gol_contra")]
        assert len(goals) == (e.home.score or 0) + (e.away.score or 0)
    assert all(e.home.team.color.startswith("#") for e in events)


def test_summary_has_both_teams_and_narration_points():
    sheet = parse_espn_summary(load("espn_summary_401841276.json"))
    assert sheet and sheet.state == "post"
    teams = {p.team_id for p in sheet.players.values()}
    assert teams == {sheet.home_team, sheet.away_team}
    starters = [p for p in sheet.players.values() if p.started]
    assert len(starters) == 22
    played = [p for p in sheet.players.values() if p.played]
    assert all(p.minutes > 0 for p in played)
    assert all(p.minutes == 0 for p in sheet.players.values() if not p.played)
    # nesse jogo teve pênalti (sofrido e cometido) e bola na trave
    total = lambda k: sum(p.stats[k] for p in sheet.players.values())  # noqa: E731
    assert total("penalti_sofrido") == 1
    assert total("penalti_cometido") == 1
    assert total("trave") == 1
    # gols dos jogadores + gols contra = placar
    assert total("gols") + total("gols_contra") == (sheet.home_goals or 0) + (sheet.away_goals or 0)
    assert all(p.pos in ("GOL", "ZAG", "LAT", "MEI", "ATA") for p in starters)
    assert sum(1 for p in starters if p.pos == "GOL") == 2


def test_summary_counts_own_goal():
    sheet = parse_espn_summary(load("espn_summary_401841330.json"))
    assert sheet
    assert sum(p.stats["gols_contra"] for p in sheet.players.values()) == 1


def test_narration_patterns():
    found = parse_narration(
        [
            "Penalty conceded by João Silva (Bahia) after a foul in the penalty area.",
            "Penalty Flamengo. Pedro draws a foul in the penalty area.",
            "Hulk (Atlético-MG) hits the bar with a right footed shot from outside the box.",
            "Penalty saved! Arrascaeta (Flamengo) fails to capitalise on this great opportunity, right footed shot saved.",
            "Penalty missed! Bad penalty by Cano (Fluminense) left footed shot goes high.",
            "Attempt missed. Somebody (Santos) right footed shot.",
        ]
    )
    assert [k for k, _, _ in found] == ["penalti_cometido", "penalti_sofrido", "trave", "penalti_defendido", "penalti_perdido"]
    assert found[2][1:] == ("Hulk", "Atlético-MG")


def test_positions():
    assert position_of("CD-L") == "ZAG"
    assert position_of("RB") == "LAT"
    assert position_of("AM-R") == "MEI"
    assert position_of("CF-L") == "ATA"
    assert position_of("SUB") is None
    assert position_of("D", generic=True) == "ZAG"


def test_link_matches_same_time_games_by_name():
    fd = parse_fd_matches(load("fd_bsa_20261018.json"))
    events = parse_espn_scoreboard(load("espn_scoreboard_20261018.json"))
    pairs, learned = link(fd, events, {})
    assert len(pairs) == 4  # a ESPN deste dia tem 4 jogos
    by_event = {e.id: e for e in events}
    for m in fd:
        if m.id in pairs:
            assert by_event[pairs[m.id]].kickoff == m.kickoff
    # dois jogos às 19h: Fluminense x Santos não pode casar com Grêmio x Cruzeiro
    flu = next(m for m in fd if "Flu" in m.home.name)
    assert "Flu" in by_event[pairs[flu.id]].home.team.name
    assert len(learned) == 8


def test_link_never_pairs_a_known_team_with_another_team():
    fd = parse_fd_matches(load("fd_bsa_20261018.json"))
    events = parse_espn_scoreboard(load("espn_scoreboard_20261018.json"))
    flu = next(m for m in fd if "Flu" in m.home.name)
    gre_event = next(e for e in events if "Gr" in e.home.team.name)
    pairs, _ = link([flu], [gre_event], {flu.home.id: 999})
    assert pairs == {}


def test_espn_day_uses_us_eastern_date():
    assert espn_day(datetime(2026, 10, 18, 0, 0, tzinfo=timezone.utc)) == "20261017"
    assert espn_day(datetime(2026, 10, 18, 19, 0, tzinfo=timezone.utc)) == "20261018"


def test_live_interval_saves_the_budget():
    assert live_interval(left=10, reserve=10, live_leagues=1, minutes_left=100) is None
    # sobra muito: não passa de 1 busca a cada 5 min
    assert live_interval(left=100, reserve=10, live_leagues=1, minutes_left=120) == 300
    # sobra pouco: espaça (no máximo 30 min)
    assert live_interval(left=14, reserve=10, live_leagues=2, minutes_left=120) == 1800
