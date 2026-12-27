"""Eventos temáticos dos servidores e aniversários da turma.

- O dono (ou admin) monta eventos do servidor com a mesma biblioteca de efeitos do app (lib/efeitos.ts).
- Aniversário: cada pessoa conta o dia e o mês (sem ano) e escolhe, por servidor, se a turma pode saber.
  No dia, o servidor mostra "Hoje é aniversário de X" e o próprio sistema dá parabéns num canal aberto.
- Aniversário do servidor: no dia em que ele foi criado, a partir do primeiro ano.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from ..core import Auth, CurrentUser, err, new_id, parse_id, pool, sid
from .servers import announce_server, require_admin, require_member

router = APIRouter()
log = logging.getLogger("cdg.eventos")

BRT = timezone(timedelta(hours=-3))
# os nomes são os de lib/efeitos.ts: EFFECTS
EFFECTS = ("cores", "faixa", "nome", "po", "faiscas", "confete", "neve", "coracoes", "nevoa", "brasas")
MAX_EVENTS = 6
MAX_DAYS = 31
HEX = re.compile(r"^#[0-9a-f]{6}$", re.I)
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
SYSTEM_BOT_ID = 1  # autor das mensagens do próprio Call dos Games (não é uma conta)
SYSTEM_NAME = "Call dos Games"
POST_FROM_HOUR = 9  # parabéns a partir das 9h de Brasília, para não chegar de madrugada


def today_br(now: datetime | None = None) -> date:
    return (now or datetime.now(timezone.utc)).astimezone(BRT).date()


def clean_events(raw: list[Any]) -> list[dict]:
    """Confere os eventos que o dono mandou. Recusa em vez de consertar, para ele ver o que está errado."""
    if not isinstance(raw, list) or len(raw) > MAX_EVENTS:
        raise err(400, f"Até {MAX_EVENTS} eventos por servidor.")
    out = []
    for e in raw:
        if not isinstance(e, dict):
            raise err(400, "Evento inválido.")
        name = re.sub(r"\s+", " ", str(e.get("name") or "")).strip()[:40]
        if len(name) < 2:
            raise err(400, "Dê um nome para o evento.")
        start, end = str(e.get("start") or ""), str(e.get("end") or "")
        try:
            d0, d1 = date.fromisoformat(start), date.fromisoformat(end)
        except ValueError:
            raise err(400, f"Datas inválidas em {name}.")
        if not (DAY.match(start) and DAY.match(end)) or d1 < d0 or (d1 - d0).days >= MAX_DAYS:
            raise err(400, f"{name}: o fim vem depois do início, e o evento dura até {MAX_DAYS} dias.")
        accent, tint = str(e.get("accent") or ""), str(e.get("tint") or "")
        if not (HEX.match(accent) and HEX.match(tint)):
            raise err(400, f"{name}: escolha as duas cores.")
        effects = [x for x in dict.fromkeys(e.get("effects") or []) if isinstance(x, str)]
        if any(x not in EFFECTS for x in effects):
            raise err(400, f"{name}: efeito desconhecido.")
        eid = str(e.get("id") or "")
        out.append({
            "id": eid if re.fullmatch(r"[a-z0-9]{1,24}", eid) else format(new_id(), "x"),
            "name": name,
            "tagline": re.sub(r"\s+", " ", str(e.get("tagline") or "")).strip()[:80],
            "start": start,
            "end": end,
            "accent": accent.lower(),
            "tint": tint.lower(),
            "effects": effects,
        })
    return out


def parse_events(raw: Any) -> list[dict]:
    try:
        data = json.loads(raw) if isinstance(raw, str) else raw
    except ValueError:
        return []
    return data if isinstance(data, list) else []


async def birthdays_today(server_id: int, today: date | None = None) -> list[dict]:
    """Quem faz aniversário hoje e deixou este servidor saber."""
    mmdd = (today or today_br()).strftime("%m-%d")
    rows = await pool().fetch(
        """SELECT u.id, u.display_name FROM birthday_share b JOIN users u ON u.id = b.user_id
           JOIN members m ON m.server_id = b.server_id AND m.user_id = b.user_id
           WHERE b.server_id = $1 AND u.birthday = $2 ORDER BY u.display_name""",
        server_id, mmdd,
    )
    return [{"id": sid(r["id"]), "display_name": r["display_name"]} for r in rows]


async def server_extras(s: Any) -> dict:
    """O que server_full mostra a mais: eventos, chaves e aniversariantes de hoje."""
    on = bool(s.get("birthdays_on", True))
    return {
        "theme_events": parse_events(s.get("theme_events")),
        "birthdays_on": on,
        "anniversary_on": bool(s.get("anniversary_on", True)),
        "birthdays_today": await birthdays_today(s["id"]) if on else [],
        # o dia (de Brasília) a que a lista vale: quem deixou o app aberto passa da meia-noite com dado velho
        "birthdays_day": today_br().isoformat(),
    }


class EventsIn(BaseModel):
    events: list[dict]
    birthdays_on: bool = True
    anniversary_on: bool = True


@router.put("/servers/{server_id}/eventos")
async def put_events(server_id: str, body: EventsIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    events = clean_events(body.events)
    await pool().execute(
        "UPDATE servers SET theme_events = $2, birthdays_on = $3, anniversary_on = $4 WHERE id = $1",
        s, json.dumps(events), body.birthdays_on, body.anniversary_on,
    )
    await announce_server(s)
    return {"events": events, "birthdays_on": body.birthdays_on, "anniversary_on": body.anniversary_on}


class BirthdayIn(BaseModel):
    day: int = 0
    month: int = 0
    share: bool = False


def clean_birthday(day: int, month: int) -> str:
    """'MM-DD' ou '' (tirar). 29/02 vale: nos anos sem ele, ninguém é esquecido porque o dia simplesmente não chega."""
    if day == 0 and month == 0:
        return ""
    try:
        date(2024, month, day)  # ano bissexto: aceita 29/02
    except (ValueError, TypeError):
        raise err(400, "Data de aniversário inválida.")
    return f"{month:02d}-{day:02d}"


@router.get("/servers/{server_id}/aniversario")
async def my_birthday(server_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_member(s, me.id)
    bday = await pool().fetchval("SELECT birthday FROM users WHERE id = $1", me.id) or ""
    share = bool(await pool().fetchval("SELECT 1 FROM birthday_share WHERE server_id = $1 AND user_id = $2", s, me.id))
    return {"birthday": bday, "share": share}


@router.put("/servers/{server_id}/aniversario")
async def set_birthday(server_id: str, body: BirthdayIn, me: Auth = CurrentUser) -> dict:
    """Guarda o dia e o mês (vale para a conta) e se ESTE servidor pode saber."""
    s = parse_id(server_id)
    await require_member(s, me.id)
    bday = clean_birthday(body.day, body.month)
    share = bool(body.share and bday)
    async with pool().acquire() as con, con.transaction():
        # Mesma ordem do job: trava a conta antes de olhar e de alterar o compartilhamento. Sem a trava, duas edições
        # ao mesmo tempo comparam com um estado velho e a resposta diverge do que ficou no banco.
        before = await con.fetchval("SELECT birthday FROM users WHERE id = $1 FOR UPDATE", me.id)
        shared_before = bool(await con.fetchval("SELECT 1 FROM birthday_share WHERE server_id = $1 AND user_id = $2", s, me.id))
        if before == bday and shared_before == share:
            return {"birthday": bday, "share": share}  # nada mudou: sem gravar nem avisar o servidor inteiro
        await con.execute("UPDATE users SET birthday = $2 WHERE id = $1", me.id, bday)
        if share:
            await con.execute("INSERT INTO birthday_share (server_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", s, me.id)
        else:
            await con.execute("DELETE FROM birthday_share WHERE server_id = $1 AND user_id = $2", s, me.id)
    # a tela do servidor só muda se o aniversário de hoje entrou ou saiu
    today = today_br().strftime("%m-%d")
    if today in (bday, before):
        # a data vale para a conta: os outros servidores que podem saber também mudam
        shared = await pool().fetch("SELECT server_id FROM birthday_share WHERE user_id = $1", me.id)
        for srv in {s, *(r["server_id"] for r in shared)}:
            await announce_server(srv)
    return {"birthday": bday, "share": share}


async def _open_text_channel(server_id: int, *, con: Any = None) -> int | None:
    """Onde o parabéns vai: o primeiro canal de texto que todo mundo vê."""
    return await (con if con is not None else pool()).fetchval(
        """SELECT id FROM channels WHERE server_id = $1 AND type = 'text' AND cardinality(view_roles) = 0
           ORDER BY position, id LIMIT 1 FOR UPDATE""",
        server_id,
    )


def congrats_text(names: list[str]) -> str:
    who = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " e " + names[-1]
    return f"🎂 Hoje é aniversário de **{who}**! A turma toda deseja parabéns. 🎉"


async def post_birthdays(now: datetime | None = None) -> int:
    """Parabéns do sistema, uma vez por ano por pessoa e servidor. Devolve quantas mensagens saíram."""
    from .messages import persist_webhook_message, publish_webhook_message

    now = now or datetime.now(timezone.utc)
    if now.astimezone(BRT).hour < POST_FROM_HOUR:
        return 0
    today = today_br(now)
    mmdd = today.strftime("%m-%d")
    servers = await pool().fetch(
        """SELECT b.server_id, array_agg(b.user_id) AS candidates FROM birthday_share b
           JOIN users u ON u.id = b.user_id JOIN servers s ON s.id = b.server_id
           JOIN members m ON m.server_id = b.server_id AND m.user_id = b.user_id
           WHERE s.birthdays_on AND u.birthday = $1 GROUP BY b.server_id""",
        mmdd,
    )
    sent = 0
    for server in servers:
        server_id = server["server_id"]
        try:
            async with pool().acquire() as con, con.transaction():
                # Trava as contas antes do compartilhamento, como em set_birthday.
                # A segunda consulta lê o consentimento depois de qualquer edição que nos fez esperar.
                users = await con.fetch(
                    "SELECT id FROM users WHERE id = ANY($1::bigint[]) AND birthday = $2 ORDER BY id FOR SHARE",
                    server["candidates"], mmdd,
                )
                if not users:
                    continue
                people = await con.fetch(
                    """SELECT u.id, u.display_name FROM birthday_share b
                       JOIN users u ON u.id = b.user_id JOIN servers s ON s.id = b.server_id
                       JOIN members m ON m.server_id = b.server_id AND m.user_id = b.user_id
                       WHERE b.server_id = $1 AND s.birthdays_on AND b.user_id = ANY($2::bigint[])
                       ORDER BY u.id FOR SHARE OF b, s, m""",
                    server_id, [u["id"] for u in users],
                )
                cid = await _open_text_channel(server_id, con=con) if people else None
                if cid is None:
                    continue
                fresh = await con.fetch(
                    """INSERT INTO birthday_posts (server_id, user_id, year)
                       SELECT $1, id, $3 FROM unnest($2::bigint[]) AS id
                       ON CONFLICT DO NOTHING RETURNING user_id""",
                    server_id, [p["id"] for p in people], today.year,
                )
                if not fresh:
                    continue
                ids = {r["user_id"] for r in fresh}
                names = [p["display_name"] for p in people if p["id"] in ids]
                mid = new_id()
                if not await persist_webhook_message(con, mid, cid, SYSTEM_BOT_ID, SYSTEM_NAME, congrats_text(names)):
                    raise RuntimeError("ID do parabéns já usado.")
            sent += 1
        except Exception as e:  # noqa: BLE001 — o próximo ciclo tenta de novo, sem parar os outros servidores
            log.warning("aniversários: persistência falhou no servidor %s (%s)", server_id, type(e).__name__)
            continue
        try:
            await publish_webhook_message(mid, cid)
        except Exception as e:  # noqa: BLE001 — a mensagem já está no histórico
            log.warning("aniversários: evento em tempo real falhou no servidor %s (%s)", server_id, type(e).__name__)
    return sent


async def refresh_birthday_day(today: date, before: date) -> int:
    """Virou o dia: manda de novo os servidores com aniversariante de ontem ou de hoje, para a faixa trocar sozinha."""
    rows = await pool().fetch(
        """SELECT DISTINCT b.server_id FROM birthday_share b JOIN users u ON u.id = b.user_id
           JOIN servers s ON s.id = b.server_id WHERE s.birthdays_on AND u.birthday = ANY($1::text[])""",
        [before.strftime("%m-%d"), today.strftime("%m-%d")],
    )
    for r in rows:
        await announce_server(r["server_id"])
    return len(rows)


async def birthday_loop() -> None:
    seen = today_br()
    while True:
        try:
            now = today_br()
            if now != seen:
                await refresh_birthday_day(now, seen)
                seen = now
            await post_birthdays()
        except Exception as e:  # noqa: BLE001
            log.warning("aniversários: não deu para dar parabéns (%s)", type(e).__name__)
        await asyncio.sleep(600)
