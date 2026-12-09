"""Campeonatos do Fantasy: código do football-data.org (plano grátis) e o nome da liga na ESPN."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Comp:
    code: str  # football-data.org
    espn: str  # site.api.espn.com/apis/site/v2/sports/soccer/<espn>/...
    name: str


# A lista aprovada: as ligas do plano grátis do football-data que a ESPN também tem.
COMPS: dict[str, Comp] = {
    c.code: c
    for c in (
        Comp("BSA", "bra.1", "Brasileirão Série A"),
        Comp("CL", "uefa.champions", "Champions League"),
        Comp("PL", "eng.1", "Premier League"),
        Comp("PD", "esp.1", "La Liga"),
        Comp("SA", "ita.1", "Serie A (Itália)"),
        Comp("BL1", "ger.1", "Bundesliga"),
        Comp("FL1", "fra.1", "Ligue 1"),
        Comp("PPL", "por.1", "Primeira Liga"),
        Comp("DED", "ned.1", "Eredivisie"),
        Comp("ELC", "eng.2", "Championship"),
    )
}

# Posições do jogo: goleiro, zagueiro, lateral, meia, atacante (e o técnico, que é o time)
POSICOES = ("GOL", "ZAG", "LAT", "MEI", "ATA")
