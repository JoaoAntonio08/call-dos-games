"""Painel do servidor (só admin/dono): horas de call, horário de pico, canais mais usados e calls por dia."""

from __future__ import annotations

from fastapi import APIRouter

from ..core import Auth, CurrentUser, parse_id, pool, sid
from .servers import require_admin

router = APIRouter()

BRT = "America/Sao_Paulo"


@router.get("/servers/{server}/painel")
async def painel(server: str, me: Auth = CurrentUser) -> dict:
    server_id = parse_id(server)
    await require_admin(server_id, me.id)
    db = pool()
    week = await db.fetchrow(
        """SELECT COALESCE(SUM(occupied_seconds) FILTER (WHERE hour >= now() - interval '7 days'), 0) AS now7,
                  COALESCE(SUM(occupied_seconds) FILTER (WHERE hour < now() - interval '7 days'), 0) AS prev7,
                  COALESCE(MAX(peak) FILTER (WHERE hour >= now() - interval '7 days'), 0) AS peak7
             FROM call_hours WHERE server_id = $1 AND hour >= now() - interval '14 days'""",
        server_id,
    )
    hours = await db.fetch(
        f"""SELECT extract(hour FROM hour AT TIME ZONE '{BRT}')::int AS h, SUM(person_seconds) AS ps
              FROM call_hours WHERE server_id = $1 AND hour >= now() - interval '30 days'
             GROUP BY 1 ORDER BY 1""",
        server_id,
    )
    voice = await db.fetchrow(
        """SELECT c.id, c.name, SUM(h.occupied_seconds) AS secs
             FROM call_hours h JOIN channels c ON c.id = h.channel_id
            WHERE h.server_id = $1 AND h.hour >= now() - interval '30 days'
            GROUP BY c.id, c.name ORDER BY secs DESC LIMIT 1""",
        server_id,
    )
    text = await db.fetchrow(
        """SELECT c.id, c.name, count(*) AS n
             FROM messages m JOIN channels c ON c.id = m.channel_id
            WHERE c.server_id = $1 AND m.created_at >= now() - interval '30 days'
            GROUP BY c.id, c.name ORDER BY n DESC LIMIT 1""",
        server_id,
    )
    msgs7 = await db.fetchval(
        """SELECT count(*) FROM messages m JOIN channels c ON c.id = m.channel_id
            WHERE c.server_id = $1 AND m.created_at >= now() - interval '7 days'""",
        server_id,
    )
    days = await db.fetch(
        f"""SELECT d::date AS day, COALESCE(SUM(h.occupied_seconds), 0) AS secs
              FROM generate_series((now() AT TIME ZONE '{BRT}')::date - 13, (now() AT TIME ZONE '{BRT}')::date, interval '1 day') d
              LEFT JOIN call_hours h ON h.server_id = $1 AND (h.hour AT TIME ZONE '{BRT}')::date = d::date
             GROUP BY d ORDER BY d""",
        server_id,
    )
    by_hour = {r["h"]: int(r["ps"]) for r in hours}
    peak_hour = max(by_hour, key=lambda h: by_hour[h]) if by_hour else None
    return {
        "call_hours_7d": round(week["now7"] / 3600, 1),
        "call_hours_prev_7d": round(week["prev7"] / 3600, 1),
        "most_people_7d": int(week["peak7"]),
        "messages_7d": int(msgs7 or 0),
        "peak_hour": peak_hour,
        "by_hour": [round(by_hour.get(h, 0) / 3600, 1) for h in range(24)],
        "top_voice": {"id": sid(voice["id"]), "name": voice["name"], "hours": round(voice["secs"] / 3600, 1)} if voice else None,
        "top_text": {"id": sid(text["id"]), "name": text["name"], "messages": int(text["n"])} if text else None,
        "days": [{"day": r["day"].isoformat(), "hours": round(int(r["secs"]) / 3600, 1)} for r in days],
    }
