"""Selo de participação: 10 minutos numa call com mais alguém durante uma data do calendário.

Um por data e por ano, juntados no perfil. É mais simples que a placa da caçada: não libera enfeite nem anuncia no chat.
As datas são as de app/cacadas.py e mais as duas que não têm piada (Dia da Mulher e Consciência Negra).
"""

from __future__ import annotations

from datetime import date

from .cacadas import live_on
from .core import pool
from .realtime import hub

NEED = 600  # segundos
_PLAIN = {"mulher": (3, 8), "consciencia-negra": (11, 20)}


def dates_on(today: date) -> dict[str, int]:
    """Datas valendo hoje -> ano em que começaram (a virada vale até 1º de janeiro)."""
    return {**live_on(today), **{k: today.year for k, md in _PLAIN.items() if (today.month, today.day) == md}}


def together(voice: dict[int, dict[int, dict]]) -> list[int]:
    return sorted({uid for members in voice.values() if len(members) >= 2 for uid in members})


async def add_event_time(voice: dict[int, dict[int, dict]], seconds: float, today: date) -> list[tuple[int, str, int]]:
    """Soma o tempo de quem está acompanhado e devolve quem ganhou o selo agora: (pessoa, data, ano)."""
    dates, people = dates_on(today), together(voice)
    if not dates or not people or seconds <= 0:
        return []
    won: list[tuple[int, str, int]] = []
    for event, year in dates.items():
        rows = await pool().fetch(
            """INSERT INTO event_badges AS b (user_id, event, year, seconds, earned_at)
               SELECT id, $2::text, $3::int, $4::int, CASE WHEN $4::int >= $5::int THEN now() END FROM users WHERE id = ANY($1::bigint[]) ORDER BY id
               ON CONFLICT (user_id, event, year) DO UPDATE SET seconds = b.seconds + EXCLUDED.seconds,
                 earned_at = CASE WHEN b.seconds + EXCLUDED.seconds >= $5::int THEN now() END
               WHERE b.earned_at IS NULL
               RETURNING user_id, earned_at""",
            people, event, year, round(seconds), NEED,
        )
        won += [(r["user_id"], event, year) for r in rows if r["earned_at"]]
    return won


async def tick(seconds: float, today: date) -> None:
    for uid, event, year in await add_event_time(hub.voice, seconds, today):
        await hub.send([uid], "selo", {"event": event, "year": year})


async def badges_of(user_id: int) -> list[dict]:
    rows = await pool().fetch(
        "SELECT event, year FROM event_badges WHERE user_id = $1 AND earned_at IS NOT NULL ORDER BY earned_at DESC, event LIMIT 60", user_id
    )
    return [dict(r) for r in rows]
