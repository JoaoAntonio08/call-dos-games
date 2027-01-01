"""Retrospectiva do mês e "visto na call".

- log_play: cada vídeo novo que toca no YouTube da call fica anotado (music_log). Serve para o
  Adivinhe a música, para a lista "Visto na call" e para a retrospectiva.
- Retrospectiva: quem mais ficou em call, mais transmitiu, mais falou no chat, mais ganhou nos
  minigames, as músicas que mais tocaram e o emoji do mês.

Privacidade: só membros do servidor veem. Mensagens e reações contam só nos canais abertos a todos
(canal com cargo na visão fica de fora), e as músicas só das calls que a pessoa consegue ver.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter

from .core import Auth, CurrentUser, err, fetch_user, parse_id, pool, sid, user_out
from .perms import member as perms_member
from .realtime import can_access_channel, hub

router = APIRouter()
BRT = timezone(timedelta(hours=-3))


async def log_play(server_id: int | None, channel_id: int, video_id: str, title: str, author: str, by: int, from_radio: bool) -> None:
    if not server_id:
        return
    await pool().execute(
        """INSERT INTO music_log (server_id, channel_id, video_id, title, author, played_by, from_radio)
           VALUES ($1, $2, $3, $4, $5, $6, $7)""",
        server_id, channel_id, video_id, (title or "")[:200], (author or "")[:100], by, from_radio,
    )
    # quem está na call ouvindo e deixou contar as próprias músicas (ninguém mais vê essa conta)
    ears = [u for u, st in hub.voice.get(channel_id, {}).items() if not st.get("deaf")]
    if ears:
        async with pool().acquire() as con, con.transaction():
            # a trava na linha da pessoa põe esta conta e o "desligar" (que apaga tudo) em fila: se ela desligou
            # primeiro, a linha volta já desligada e não conta; se a conta veio primeiro, o apagar leva junto
            on = [r["id"] for r in await con.fetch("SELECT id FROM users WHERE id = ANY($1::bigint[]) AND count_songs ORDER BY id FOR SHARE", ears)]
            if on:
                await con.execute(
                    """INSERT INTO music_heard (user_id, server_id, month, video_id, title, author)
                       SELECT u, $2, $3, $4, $5, $6 FROM unnest($1::bigint[]) AS u ORDER BY u
                       ON CONFLICT (user_id, server_id, month, video_id) DO UPDATE SET n = music_heard.n + 1, title = EXCLUDED.title""",
                    on, server_id, month_range(None)[0], video_id, (title or "")[:200], (author or "")[:100],
                )


MUSIC_LOG_DAYS = 400  # a retrospectiva olha meses; o jogo, até 1 ano


async def prune_music_log() -> None:
    await pool().execute(f"DELETE FROM music_log WHERE played_at < now() - interval '{MUSIC_LOG_DAYS} days'")
    await pool().execute("DELETE FROM music_heard WHERE month < $1", (datetime.now(BRT) - timedelta(days=MUSIC_LOG_DAYS)).strftime("%Y-%m"))


async def _member(server_id: int, user_id: int) -> None:
    if not await perms_member(server_id, user_id):
        raise err(404, "Servidor não encontrado.")


async def _visible_voice(server_id: int, user_id: int) -> list[int]:
    rows = await pool().fetch("SELECT id FROM channels WHERE server_id = $1 AND type = 'voice'", server_id)
    return [r["id"] for r in rows if await can_access_channel(user_id, r["id"])]


def month_range(month: str | None) -> tuple[str, datetime, datetime]:
    now = datetime.now(BRT)
    if not month:
        month = f"{now.year:04d}-{now.month:02d}"
    if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", month):
        raise err(400, "Mês inválido (use AAAA-MM).")
    y, m = int(month[:4]), int(month[5:])
    start = datetime(y, m, 1, tzinfo=BRT)
    end = datetime(y + (m == 12), 1 if m == 12 else m + 1, 1, tzinfo=BRT)
    return month, start, end


async def _people(ids: list[int]) -> dict[int, dict]:
    out = {}
    for uid in ids:
        if uid and uid not in out:
            row = await fetch_user(uid)
            if row:
                out[uid] = user_out(row)
    return out


@router.get("/servers/{server_id}/visto-na-call")
async def seen_in_call(server_id: str, me: Auth = CurrentUser) -> list[dict]:
    srv = parse_id(server_id)
    await _member(srv, me.id)
    channels = await _visible_voice(srv, me.id)
    if not channels:
        return []
    rows = await pool().fetch(
        """SELECT video_id, max(title) AS title, max(author) AS author, count(*) AS times, max(played_at) AS last_at,
                  (array_agg(played_by ORDER BY played_at DESC) FILTER (WHERE NOT from_radio))[1:3] AS by
           FROM music_log WHERE server_id = $1 AND channel_id = ANY($2::bigint[]) AND played_at > now() - interval '60 days'
           GROUP BY video_id ORDER BY max(played_at) DESC LIMIT 60""",
        srv,
        channels,
    )
    people = await _people([u for r in rows for u in (r["by"] or []) if u])
    return [
        {
            "video_id": r["video_id"],
            "title": r["title"],
            "author": r["author"],
            "times": r["times"],
            "last_at": r["last_at"].isoformat(),
            "by": [people[u] for u in dict.fromkeys(r["by"] or []) if u in people],
        }
        for r in rows
    ]


async def _fantasy(srv: int, me: int, start: datetime, end: datetime) -> dict | None:
    """Fantasy no mês: quem mais pontuou, a melhor rodada, o capitão mais certeiro e o jogador que mais te deu pontos.
    Conta as rodadas que fecharam no mês."""
    rows = await pool().fetch(
        """
        SELECT l.user_id, l.comp, l.round, l.points, l.detail FROM fantasy_lineups l
        JOIN fantasy_rounds fr ON (fr.comp, fr.season, fr.round) = (l.comp, l.season, l.round)
        WHERE l.server_id = $1 AND l.points IS NOT NULL AND fr.closed_at >= $2 AND fr.closed_at < $3
        """,
        srv, start, end,
    )
    if not rows:
        return None
    from .fantasy.competicoes import COMPS  # noqa: PLC0415

    total: dict[int, float] = {}
    caps: dict[int, list[float]] = {}
    mine: dict[int, float] = {}
    best = max(rows, key=lambda r: r["points"])
    for r in rows:
        total[r["user_id"]] = total.get(r["user_id"], 0.0) + float(r["points"])
        detail = r["detail"] if isinstance(r["detail"], list) else json.loads(r["detail"] or "[]")
        for ln in detail:
            if ln.get("captain") and not ln.get("benched"):
                caps.setdefault(r["user_id"], []).append(float(ln.get("points") or 0))
            if r["user_id"] == me and ln.get("points") is not None and not ln.get("benched") and ln.get("pos") != "TEC":
                mine[ln["player_id"]] = mine.get(ln["player_id"], 0.0) + float(ln["points"])
    cap_avg = {u: sum(v) / len(v) for u, v in caps.items() if v}
    cap_top = max(cap_avg, key=lambda u: cap_avg[u]) if cap_avg else None
    people = await _people(list(total) + ([cap_top] if cap_top else []))
    my_top = max(mine, key=lambda p: mine[p]) if mine else None
    my_name = await pool().fetchval("SELECT name FROM fantasy_players WHERE id = $1", my_top) if my_top else None
    r1 = lambda v: round(v, 1)  # noqa: E731
    return {
        "top": [{"user": people[u], "value": r1(v)} for u, v in sorted(total.items(), key=lambda x: -x[1])[:5] if u in people],
        "best_round": {
            "user": people.get(best["user_id"]), "value": r1(float(best["points"])), "round": best["round"],
            "comp": COMPS[best["comp"]].name if best["comp"] in COMPS else best["comp"],
        },
        "captain": {"user": people[cap_top], "value": r1(cap_avg[cap_top])} if cap_top and cap_top in people else None,
        "my_player": {"name": my_name, "value": r1(mine[my_top])} if my_top and my_name else None,
    }


@router.get("/servers/{server_id}/retrospectiva")
async def retrospective(server_id: str, mes: str | None = None, me: Auth = CurrentUser) -> dict:
    srv = parse_id(server_id)
    await _member(srv, me.id)
    month, start, end = month_range(mes)
    open_channels = [
        r["id"]
        for r in await pool().fetch(
            "SELECT id FROM channels WHERE server_id = $1 AND type = 'text' AND cardinality(view_roles) = 0", srv
        )
    ]
    voice = await _visible_voice(srv, me.id)
    # só mensagem que todo mundo no canal aberto vê: resposta "só para você" e mensagem temporária ficam de fora
    shown = "visible_to IS NULL AND expires_at IS NULL"

    talkers = await pool().fetch(
        """SELECT author_id, count(*) AS n FROM messages
           WHERE channel_id = ANY($1::bigint[]) AND created_at >= $2 AND created_at < $3 AND kind = 'default' AND author_id IS NOT NULL
             AND """ + shown + """
           GROUP BY author_id ORDER BY n DESC LIMIT 5""",
        open_channels, start, end,
    )
    total_msgs = await pool().fetchval(
        """SELECT count(*) FROM messages WHERE channel_id = ANY($1::bigint[]) AND created_at >= $2 AND created_at < $3 AND kind = 'default'
             AND """ + shown,
        open_channels, start, end,
    )
    emojis = await pool().fetch(
        """SELECT r.emoji, count(*) AS n FROM reactions r JOIN messages m ON m.id = r.message_id
           WHERE m.channel_id = ANY($1::bigint[]) AND m.created_at >= $2 AND m.created_at < $3
             AND m.visible_to IS NULL AND m.expires_at IS NULL
           GROUP BY r.emoji ORDER BY n DESC LIMIT 5""",
        open_channels, start, end,
    )
    star = await pool().fetchrow(
        """SELECT m.id, m.channel_id, m.author_id, m.content, count(r.*) AS n FROM messages m JOIN reactions r ON r.message_id = m.id
           WHERE m.channel_id = ANY($1::bigint[]) AND m.created_at >= $2 AND m.created_at < $3 AND m.kind = 'default'
             AND m.visible_to IS NULL AND m.expires_at IS NULL
           GROUP BY m.id ORDER BY n DESC, m.id LIMIT 1""",
        open_channels, start, end,
    )
    stats = await pool().fetch(
        "SELECT user_id, call_seconds, share_seconds, watch_seconds, games_won FROM stats_monthly WHERE server_id = $1 AND month = $2",
        srv, month,
    )
    songs = await pool().fetch(
        """SELECT video_id, max(title) AS title, max(author) AS author, count(*) AS n FROM music_log
           WHERE server_id = $1 AND channel_id = ANY($2::bigint[]) AND played_at >= $3 AND played_at < $4
           GROUP BY video_id ORDER BY n DESC LIMIT 5""",
        srv, voice, start, end,
    )

    def top(key: str) -> list[tuple[int, int]]:
        return [(r["user_id"], int(r[key])) for r in sorted(stats, key=lambda r: -r[key]) if r[key] > 0][:5]

    ids = [r["author_id"] for r in talkers] + [u for k in ("call_seconds", "share_seconds", "watch_seconds", "games_won") for u, _ in top(k)]
    if star:
        ids.append(star["author_id"])
    people = await _people(ids)
    mine = next((r for r in stats if r["user_id"] == me.id), None)
    my_msgs = await pool().fetchval(
        """SELECT count(*) FROM messages WHERE channel_id = ANY($1::bigint[]) AND created_at >= $2 AND created_at < $3 AND author_id = $4 AND kind = 'default'
             AND """ + shown,
        open_channels, start, end, me.id,
    )

    def board(key: str) -> list[dict]:
        return [{"user": people[u], "value": v} for u, v in top(key) if u in people]

    fantasy = await _fantasy(srv, me.id, start, end)
    counting = await pool().fetchval("SELECT count_songs FROM users WHERE id = $1", me.id)
    heard = await pool().fetch(
        "SELECT video_id, title, author, n FROM music_heard WHERE user_id = $1 AND server_id = $2 AND month = $3 ORDER BY n DESC, video_id LIMIT 5", me.id, srv, month,
    ) if counting else []

    return {
        "month": month,
        "messages": {"total": total_msgs, "top": [{"user": people[r["author_id"]], "value": r["n"]} for r in talkers if r["author_id"] in people]},
        "emojis": [{"emoji": r["emoji"], "value": r["n"]} for r in emojis],
        "star": (
            {"id": sid(star["id"]), "channel_id": sid(star["channel_id"]), "user": people.get(star["author_id"]), "content": star["content"][:280], "value": star["n"]}
            if star
            else None
        ),
        "call": board("call_seconds"),
        "share": board("share_seconds"),
        "watch": board("watch_seconds"),
        "games": board("games_won"),
        "call_total": sum(r["call_seconds"] for r in stats),
        "songs": [{"video_id": r["video_id"], "title": r["title"], "author": r["author"], "value": r["n"]} for r in songs],
        "fantasy": fantasy,
        "me": {
            "messages": my_msgs,
            "call_seconds": mine["call_seconds"] if mine else 0,
            "share_seconds": mine["share_seconds"] if mine else 0,
            "watch_seconds": mine["watch_seconds"] if mine else 0,
            "games_won": mine["games_won"] if mine else 0,
            # só a própria pessoa recebe isto
            "count_songs": bool(counting),
            "songs": [{"video_id": r["video_id"], "title": r["title"], "author": r["author"], "value": r["n"]} for r in heard],
        },
    }
