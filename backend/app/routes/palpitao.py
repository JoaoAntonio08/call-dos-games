"""Palpitão: alguém pergunta, a turma palpita com fichas de brincadeira e, quando sai o resultado, quem acertou divide o bolo.

As fichas não valem dinheiro: não se compram, não se vendem, não se trocam por nada e não passam de uma pessoa para outra.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from ..core import Auth, CurrentUser, err, new_id, parse_id, pool, sid
from ..palpites import HELP, MAX_BET, MIN_BET, START, payouts
from ..realtime import hub
from .servers import ROLE_RANK, require_member

router = APIRouter()

BRT = timezone(timedelta(hours=-3))
MAX_OPEN = 10  # palpites abertos por pessoa no servidor
MAX_PACK = 12  # categorias de uma vez (noite da premiação)
MAX_DAYS = 370
FORGOTTEN = timedelta(days=30)  # fechou e ninguém deu o resultado: cancela e devolve
PACK_RE = re.compile(r"^premiacao:20\d\d$")


class PalpiteIn(BaseModel):
    question: str
    options: list[str]


class NewIn(BaseModel):
    items: list[PalpiteIn]
    closes_at: datetime
    pack: str = ""


class BetIn(BaseModel):
    option: int
    fichas: int


class ResultIn(BaseModel):
    # None = cancelar e devolver as fichas
    winner: int | None = None


def _clean(item: PalpiteIn) -> tuple[str, list[str]]:
    q = re.sub(r"\s+", " ", item.question).strip()
    if not 3 <= len(q) <= 140:
        raise err(400, "A pergunta precisa ter de 3 a 140 letras.")
    seen: dict[str, str] = {}
    for o in item.options:
        t = re.sub(r"\s+", " ", o).strip()[:60]
        if t:
            seen.setdefault(t.lower(), t)
    if not 2 <= len(seen) <= 10:
        raise err(400, f"“{q[:40]}” precisa de 2 a 10 respostas diferentes.")
    return q, list(seen.values())


async def _wallet(con: Any, server_id: int, user_id: int) -> int:
    """As fichas da pessoa neste servidor, com a linha presa. Quem chega começa com 1000."""
    await con.execute("INSERT INTO palpitao_fichas (server_id, user_id, fichas) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", server_id, user_id, START)
    return await con.fetchval("SELECT fichas FROM palpitao_fichas WHERE server_id = $1 AND user_id = $2 FOR UPDATE", server_id, user_id)


async def _changed(server_id: int) -> None:
    await hub.to_server(server_id, "palpitao_changed", {"server_id": sid(server_id)})


async def _give_back(con: Any, p: Any, back: dict[int, int]) -> None:
    # sempre na mesma ordem: dois resultados ao mesmo tempo não se travam
    for who, n in sorted(back.items()):
        await con.execute("UPDATE palpitao_fichas SET fichas = LEAST(fichas::bigint + $3, 2000000000)::int WHERE server_id = $1 AND user_id = $2", p["server_id"], who, n)
        await con.execute("UPDATE palpite_apostas SET voltou = $3 WHERE palpite_id = $1 AND user_id = $2", p["id"], who, n)


async def _settle(con: Any, p: Any, winner: int | None, by: int | None) -> dict[int, tuple[int, int]]:
    """Fecha a conta. Devolve pessoa -> (pôs, recebeu)."""
    bets = [(r["user_id"], r["option"], r["fichas"]) for r in await con.fetch("SELECT user_id, option, fichas FROM palpite_apostas WHERE palpite_id = $1", p["id"])]
    back = {who: n for who, _, n in bets} if winner is None else payouts(bets, winner)
    await _give_back(con, p, back)
    await con.execute(
        "UPDATE palpites SET status = $2, winner = $3, settled_by = $4, settled_at = now() WHERE id = $1",
        p["id"], "void" if winner is None else "done", winner, by,
    )
    return {who: (n, back.get(who, 0)) for who, _, n in bets}


async def _drop_forgotten(server_id: int) -> None:
    old = await pool().fetch("SELECT id FROM palpites WHERE server_id = $1 AND status = 'open' AND closes_at < now() - $2::interval", server_id, FORGOTTEN)
    for r in old:
        async with pool().acquire() as con, con.transaction():
            p = await con.fetchrow("SELECT * FROM palpites WHERE id = $1 AND status = 'open' FOR UPDATE", r["id"])
            if p:
                await _settle(con, p, None, None)


def _out(p: Any, bets: list[Any], me: int) -> dict[str, Any]:
    options = json.loads(p["options"])
    closed = p["status"] != "open" or p["closes_at"] <= datetime.now(timezone.utc)
    mine = next((b for b in bets if b["user_id"] == me), None)
    return {
        "id": sid(p["id"]), "author_id": sid(p["author_id"]), "question": p["question"], "pack": p["pack"],
        "closes_at": p["closes_at"].isoformat(), "status": p["status"] if p["status"] != "open" else "closed" if closed else "open",
        "winner": p["winner"], "settled_by": sid(p["settled_by"]), "settled_at": p["settled_at"].isoformat() if p["settled_at"] else None,
        "options": [
            {
                "text": text,
                "fichas": sum(b["fichas"] for b in bets if b["option"] == i),
                "count": sum(1 for b in bets if b["option"] == i),
                # quem foi em quê só aparece depois que fecha
                "people": [sid(b["user_id"]) for b in bets if b["option"] == i][:30] if closed else [],
            }
            for i, text in enumerate(options)
        ],
        "me": {"option": mine["option"], "fichas": mine["fichas"], "back": mine["voltou"]} if mine else None,
    }


@router.get("/servers/{server_id}/palpitao")
async def list_palpites(server_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_member(s, me.id)
    await _drop_forgotten(s)
    rows = [
        *await pool().fetch("SELECT * FROM palpites WHERE server_id = $1 AND status = 'open' ORDER BY closes_at, id LIMIT 200", s),
        *await pool().fetch("SELECT * FROM palpites WHERE server_id = $1 AND status <> 'open' ORDER BY settled_at DESC, id DESC LIMIT 30", s),
    ]
    bets: dict[int, list[Any]] = {}
    for b in await pool().fetch("SELECT * FROM palpite_apostas WHERE palpite_id = ANY($1::bigint[]) ORDER BY fichas DESC, user_id", [r["id"] for r in rows]):
        bets.setdefault(b["palpite_id"], []).append(b)
    wallet = await pool().fetchrow("SELECT fichas, ajuda_em FROM palpitao_fichas WHERE server_id = $1 AND user_id = $2", s, me.id)
    fichas = wallet["fichas"] if wallet else START
    ranking = await pool().fetch(
        """SELECT f.user_id, f.fichas,
                  (SELECT count(*) FROM palpite_apostas a JOIN palpites p ON p.id = a.palpite_id
                   WHERE a.user_id = f.user_id AND p.server_id = $1 AND p.status = 'done' AND a.option = p.winner) AS hits,
                  (SELECT count(*) FROM palpite_apostas a JOIN palpites p ON p.id = a.palpite_id
                   WHERE a.user_id = f.user_id AND p.server_id = $1 AND p.status = 'done') AS total
           FROM palpitao_fichas f JOIN members m ON m.server_id = f.server_id AND m.user_id = f.user_id
           WHERE f.server_id = $1 ORDER BY f.fichas DESC, f.user_id LIMIT 20""",
        s,
    )
    packs = await pool().fetch(
        """SELECT p.pack, a.user_id, count(*) FILTER (WHERE a.option = p.winner) AS hits, count(*) AS total
           FROM palpites p JOIN palpite_apostas a ON a.palpite_id = p.id
           WHERE p.server_id = $1 AND p.pack <> '' AND p.status = 'done' GROUP BY p.pack, a.user_id ORDER BY hits DESC, total, a.user_id""",
        s,
    )
    return {
        "fichas": fichas,
        "help": fichas < HELP and (not wallet or wallet["ajuda_em"] != datetime.now(BRT).date()),
        "min": MIN_BET, "max": MAX_BET,
        "items": [_out(r, bets.get(r["id"], []), me.id) for r in rows],
        "ranking": [{"user_id": sid(r["user_id"]), "fichas": r["fichas"], "hits": r["hits"], "total": r["total"]} for r in ranking],
        "packs": [{"pack": r["pack"], "user_id": sid(r["user_id"]), "hits": r["hits"], "total": r["total"]} for r in packs],
    }


@router.post("/servers/{server_id}/palpitao")
async def create_palpites(server_id: str, body: NewIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    role = await require_member(s, me.id)
    if body.pack and not PACK_RE.match(body.pack):
        raise err(400, "Pacote desconhecido.")
    if not 1 <= len(body.items) <= (MAX_PACK if body.pack else 1):
        raise err(400, "Escolha pelo menos uma pergunta.")
    if body.closes_at.tzinfo is None:
        raise err(400, "Horário sem fuso.")
    now = datetime.now(timezone.utc)
    if not now + timedelta(seconds=50) <= body.closes_at <= now + timedelta(days=MAX_DAYS):
        raise err(400, "Os palpites precisam fechar daqui a pelo menos 1 minuto.")
    items = [_clean(i) for i in body.items]
    from ..moderacao import check_text  # noqa: PLC0415  (evita ciclo)

    await check_text({"id": 0, "server_id": s, "name": "palpitão", "type": "text"}, me.id, "\n".join(x for q, o in items for x in (q, *o)))
    async with pool().acquire() as con, con.transaction():
        await con.execute("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", f"palpitao:{s}:{me.id}")
        n = await con.fetchval("SELECT count(*) FROM palpites WHERE server_id = $1 AND author_id = $2 AND status = 'open'", s, me.id)
        # o pacote da premiação conta como um só para quem administra
        if n + len(items) > (MAX_OPEN + MAX_PACK if ROLE_RANK[role] else MAX_OPEN):
            raise err(400, "Você já tem palpites demais abertos aqui. Dê o resultado dos antigos primeiro.")
        await con.executemany(
            "INSERT INTO palpites (id, server_id, author_id, question, options, pack, closes_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
            [(new_id(), s, me.id, q, json.dumps(o, ensure_ascii=False), body.pack, body.closes_at) for q, o in items],
        )
    await _changed(s)
    return {"ok": True}


async def _palpite(palpite_id: str, user_id: int) -> tuple[Any, str]:
    p = await pool().fetchrow("SELECT * FROM palpites WHERE id = $1", parse_id(palpite_id))
    if not p:
        raise err(404, "Palpite não encontrado.")
    return p, await require_member(p["server_id"], user_id)


@router.put("/palpites/{palpite_id}/aposta")
async def bet(palpite_id: str, body: BetIn, me: Auth = CurrentUser) -> dict:
    p, _ = await _palpite(palpite_id, me.id)
    if not 0 <= body.option < len(json.loads(p["options"])):
        raise err(400, "Resposta inválida.")
    if not MIN_BET <= body.fichas <= MAX_BET:
        raise err(400, f"Ponha de {MIN_BET} a {MAX_BET} fichas.")
    async with pool().acquire() as con, con.transaction():
        # quem dá o resultado prende o palpite: a aposta entra antes ou é recusada, nunca no meio
        p = await con.fetchrow("SELECT * FROM palpites WHERE id = $1 FOR SHARE", p["id"])
        if not p or p["status"] != "open" or p["closes_at"] <= datetime.now(timezone.utc):
            raise err(409, "Este palpite já fechou.")
        have = await _wallet(con, p["server_id"], me.id)
        old = await con.fetchval("SELECT fichas FROM palpite_apostas WHERE palpite_id = $1 AND user_id = $2", p["id"], me.id) or 0
        left = have + old - body.fichas
        if left < 0:
            raise err(400, f"Você só tem {have + old} fichas.")
        await con.execute("UPDATE palpitao_fichas SET fichas = $3 WHERE server_id = $1 AND user_id = $2", p["server_id"], me.id, left)
        await con.execute(
            """INSERT INTO palpite_apostas (palpite_id, user_id, option, fichas) VALUES ($1, $2, $3, $4)
               ON CONFLICT (palpite_id, user_id) DO UPDATE SET option = EXCLUDED.option, fichas = EXCLUDED.fichas""",
            p["id"], me.id, body.option, body.fichas,
        )
    await _changed(p["server_id"])
    return {"fichas": left}


@router.post("/palpites/{palpite_id}/resultado")
async def result(palpite_id: str, body: ResultIn, me: Auth = CurrentUser) -> dict:
    p, role = await _palpite(palpite_id, me.id)
    if p["author_id"] != me.id and ROLE_RANK[role] < 1:
        raise err(403, "Só quem criou o palpite ou um admin dá o resultado.")
    if body.winner is not None and not 0 <= body.winner < len(json.loads(p["options"])):
        raise err(400, "Resposta inválida.")
    async with pool().acquire() as con, con.transaction():
        p = await con.fetchrow("SELECT * FROM palpites WHERE id = $1 FOR UPDATE", p["id"])
        if not p or p["status"] != "open":
            raise err(409, "Este palpite já tem resultado.")
        if body.winner is not None and p["closes_at"] > datetime.now(timezone.utc):
            raise err(400, "Espere fechar para dar o resultado (ou cancele, e as fichas voltam).")
        done = await _settle(con, p, body.winner, me.id)
    await _changed(p["server_id"])
    for who, (put, got) in done.items():
        await hub.send([who], "palpite_result", {"server_id": sid(p["server_id"]), "question": p["question"], "put": put, "back": got, "void": body.winner is None})
    return {"ok": True}


@router.post("/servers/{server_id}/palpitao/ajuda")
async def help_me(server_id: str, me: Auth = CurrentUser) -> dict:
    """Quase zerado: a casa completa até 200, uma vez por dia."""
    s = parse_id(server_id)
    await require_member(s, me.id)
    async with pool().acquire() as con, con.transaction():
        have = await _wallet(con, s, me.id)
        ok = await con.fetchval(
            """UPDATE palpitao_fichas SET fichas = $3, ajuda_em = $4 WHERE server_id = $1 AND user_id = $2 AND fichas < $3
               AND ajuda_em IS DISTINCT FROM $4 RETURNING fichas""",
            s, me.id, HELP, datetime.now(BRT).date(),
        )
    if ok is None:
        raise err(400, "A ajuda é uma por dia, para quem está quase sem fichas." if have < HELP else "Você ainda tem fichas para palpitar.")
    return {"fichas": ok}
