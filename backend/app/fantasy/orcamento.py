"""Teto de chamadas por dia na ESPN (o dono pediu 100, tudo grátis).

O dia vira à meia-noite de Brasília. As súmulas do fim de jogo têm prioridade: antes de gastar com
parcial ao vivo, sempre sobra uma chamada para cada jogo do dia que ainda não foi fechado.
"""

from __future__ import annotations

import os
from datetime import date, datetime, timedelta, timezone

BRT = timezone(timedelta(hours=-3))
DAILY_LIMIT = max(1, int(os.environ.get("FANTASY_ESPN_DAILY_LIMIT", "100")))


def today(now: datetime | None = None) -> date:
    return (now or datetime.now(timezone.utc)).astimezone(BRT).date()


class Budget:
    """Contador do dia. Guarda no banco (fantasy_calls) para não zerar se o servidor reiniciar."""

    def __init__(self, limit: int = DAILY_LIMIT, source: str = "espn", now=None) -> None:
        self.limit = limit
        self.source = source
        self.now = now  # relógio (o da coleta); None = agora

    def day(self, day: date | None = None) -> date:
        return day or today(self.now() if self.now else None)

    async def used(self, db, day: date | None = None) -> int:
        n = await db.fetchval("SELECT calls FROM fantasy_calls WHERE day = $1 AND source = $2", self.day(day), self.source)
        return int(n or 0)

    async def left(self, db, day: date | None = None) -> int:
        return max(0, self.limit - await self.used(db, day))

    async def take(self, db, reserve: int = 0, day: date | None = None) -> bool:
        """Gasta 1 chamada se, depois dela, ainda sobrar `reserve`. Atômico: duas tarefas não estouram o teto."""
        n = await db.fetchval(
            """
            INSERT INTO fantasy_calls (day, source, calls) VALUES ($1, $2, 1)
            ON CONFLICT (day, source) DO UPDATE SET calls = fantasy_calls.calls + 1
                WHERE fantasy_calls.calls + 1 + $3 <= $4
            RETURNING calls
            """,
            self.day(day),
            self.source,
            reserve,
            self.limit,
        )
        if n is None:
            return False
        if n + reserve > self.limit:  # primeira chamada do dia com reserva maior que o teto
            await db.execute("UPDATE fantasy_calls SET calls = calls - 1 WHERE day = $1 AND source = $2", self.day(day), self.source)
            return False
        return True


def live_interval(left: int, reserve: int, live_leagues: int, minutes_left: float) -> float | None:
    """Segundos entre um placar ao vivo e o próximo, para o que sobra do orçamento durar até o fim dos jogos.

    None = não dá para buscar parcial agora (só sobrou o reservado para as súmulas).
    """
    spare = left - reserve
    if spare <= 0 or live_leagues <= 0:
        return None
    polls = spare / live_leagues  # cada busca de placar custa 1 chamada por liga
    seconds = max(60.0, minutes_left) * 60 / polls
    return max(300.0, min(1800.0, seconds))  # entre 5 e 30 minutos
