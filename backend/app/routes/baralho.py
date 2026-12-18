"""Baralho da turma do Só Que Não: cartas que a galera do servidor escreve (só aparecem nele).

- Qualquer membro lê e cria cartas, depois de ler o aviso uma vez (o Call dos Games só dá o espaço).
- Cada carta guarda quem escreveu. Quem escreveu ou um admin apaga.
- Qualquer membro denuncia; a denúncia avisa os admins, que apagam a carta ou mantêm (limpa as denúncias).
- Sem filtro automático: quem cuida é a própria turma, pela denúncia.
"""

from __future__ import annotations

import re

import asyncpg
from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..core import Auth, CurrentUser, err, new_id, parse_id, pool, sid
from ..moderacao import audit
from ..realtime import hub
from .servers import ROLE_RANK, require_member

router = APIRouter()
MAX_CARDS = 2000  # por servidor
MAX_PER_HOUR = 60  # por pessoa, em cada servidor
MAX_FRASE = 120
MAX_RESPOSTA = 80
BLANK = re.compile(r"_{2,}")


def clean_card(kind: str, text: str) -> str:
    """Espaços e lacunas arrumados. Frase pode ter no máximo uma lacuna (___)."""
    if kind not in ("frase", "resposta"):
        raise err(400, "Tipo de carta inválido.")
    t = " ".join(text.split())
    if kind == "frase":
        t = BLANK.sub("___", t)
        if t.count("___") > 1:
            raise err(400, "Use só uma lacuna (___) por frase.")
        limit = MAX_FRASE
    else:
        t = BLANK.sub("", t).strip()
        limit = MAX_RESPOSTA
    if len(t) < 2:
        raise err(400, "Escreva a carta.")
    if len(t) > limit:
        raise err(400, f"A carta passa de {limit} letras.")
    return t


async def _admins(s: int) -> list[int]:
    return [r["user_id"] for r in await pool().fetch("SELECT user_id FROM members WHERE server_id = $1 AND role IN ('owner', 'admin')", s)]


@router.get("/servers/{server_id}/baralho")
async def list_cards(server_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    admin = ROLE_RANK[await require_member(s, me.id)] >= 1
    rows = await pool().fetch(
        """SELECT c.id, c.kind, c.text, c.author_id, u.display_name AS author_name,
                  (SELECT count(*) FROM deck_reports r WHERE r.card_id = c.id) AS reports,
                  (SELECT array_agg(r.reason) FILTER (WHERE r.reason <> '') FROM deck_reports r WHERE r.card_id = c.id) AS reasons,
                  EXISTS (SELECT 1 FROM deck_reports r WHERE r.card_id = c.id AND r.user_id = $2) AS reported
           FROM deck_cards c LEFT JOIN users u ON u.id = c.author_id
           WHERE c.server_id = $1 ORDER BY c.created_at DESC""",
        s, me.id,
    )
    cards = []
    for r in rows:
        card = {
            "id": sid(r["id"]),
            "kind": r["kind"],
            "text": r["text"],
            "author": {"id": sid(r["author_id"]), "name": r["author_name"]} if r["author_id"] else None,
            "mine": r["author_id"] == me.id,
            "reported": r["reported"],
        }
        if admin:  # só quem modera vê quantas denúncias e os motivos
            card["reports"] = int(r["reports"])
            card["reasons"] = list(r["reasons"] or [])
        cards.append(card)
    noticed = await pool().fetchval("SELECT deck_notice_at IS NOT NULL FROM users WHERE id = $1", me.id)
    return {"cards": cards, "admin": admin, "noticed": bool(noticed), "max": MAX_CARDS}


@router.post("/baralho/aviso")
async def read_notice(me: Auth = CurrentUser) -> dict:
    """A pessoa leu o aviso do baralho (aparece antes da primeira carta que ela cria)."""
    await pool().execute("UPDATE users SET deck_notice_at = now() WHERE id = $1 AND deck_notice_at IS NULL", me.id)
    return {"ok": True}


class CardIn(BaseModel):
    kind: str = Field(max_length=10)
    text: str = Field(max_length=200)


@router.post("/servers/{server_id}/baralho")
async def add_card(server_id: str, body: CardIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_member(s, me.id)
    text = clean_card(body.kind, body.text)
    if not await pool().fetchval("SELECT deck_notice_at IS NOT NULL FROM users WHERE id = $1", me.id):
        raise err(400, "Leia o aviso do baralho antes de criar cartas.")
    async with pool().acquire() as con, con.transaction():
        # uma criação por vez no servidor: o teto de cartas não estoura com cliques simultâneos
        await con.execute("SELECT pg_advisory_xact_lock(hashtext('deck_cards'), hashtext($1))", sid(s))
        if await con.fetchval("SELECT count(*) FROM deck_cards WHERE server_id = $1", s) >= MAX_CARDS:
            raise err(400, f"O baralho da turma chegou ao limite de {MAX_CARDS} cartas. Apaguem algumas antes.")
        recent = await con.fetchval(
            "SELECT count(*) FROM deck_cards WHERE server_id = $1 AND author_id = $2 AND created_at > now() - interval '1 hour'", s, me.id
        )
        if recent >= MAX_PER_HOUR:
            raise err(429, "Você já criou muitas cartas nesta hora. Volte daqui a pouco.")
        if await con.fetchval("SELECT 1 FROM deck_cards WHERE server_id = $1 AND kind = $2 AND lower(text) = lower($3)", s, body.kind, text):
            raise err(409, "Essa carta já está no baralho.")
        cid = new_id()
        await con.execute("INSERT INTO deck_cards (id, server_id, author_id, kind, text) VALUES ($1, $2, $3, $4, $5)", cid, s, me.id, body.kind, text)
    name = await pool().fetchval("SELECT display_name FROM users WHERE id = $1", me.id)
    return {"id": sid(cid), "kind": body.kind, "text": text, "author": {"id": sid(me.id), "name": name}, "mine": True, "reported": False}


async def _card(s: int, card_id: str) -> asyncpg.Record:
    row = await pool().fetchrow("SELECT id, author_id, kind, text FROM deck_cards WHERE id = $1 AND server_id = $2", parse_id(card_id), s)
    if not row:
        raise err(404, "Carta não encontrada.")
    return row


@router.delete("/servers/{server_id}/baralho/{card_id}")
async def delete_card(server_id: str, card_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    admin = ROLE_RANK[await require_member(s, me.id)] >= 1
    card = await _card(s, card_id)
    if card["author_id"] != me.id and not admin:
        raise err(403, "Só quem escreveu a carta ou um admin pode apagar.")
    await pool().execute("DELETE FROM deck_cards WHERE id = $1", card["id"])
    if card["author_id"] != me.id:
        await audit(s, me.id, "baralho_apagar", card["text"][:120], "carta do baralho da turma")
    return {"ok": True}


class ReportIn(BaseModel):
    reason: str = Field(default="", max_length=200)


@router.post("/servers/{server_id}/baralho/{card_id}/denunciar")
async def report_card(server_id: str, card_id: str, body: ReportIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_member(s, me.id)
    card = await _card(s, card_id)
    if card["author_id"] == me.id:
        raise err(400, "Essa carta é sua: dá para apagar direto.")
    added = await pool().fetchval(
        "INSERT INTO deck_reports (card_id, user_id, reason) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING 1",
        card["id"], me.id, " ".join(body.reason.split())[:200],
    )
    if added:
        await hub.send(await _admins(s), "deck_report", {"server_id": sid(s)})
    return {"ok": True}


@router.delete("/servers/{server_id}/baralho/{card_id}/denuncias")
async def keep_card(server_id: str, card_id: str, me: Auth = CurrentUser) -> dict:
    """Admin olhou a denúncia e decidiu manter a carta: as denúncias somem."""
    s = parse_id(server_id)
    if ROLE_RANK[await require_member(s, me.id)] < 1:
        raise err(403, "Só admins podem fazer isso.")
    card = await _card(s, card_id)
    await pool().execute("DELETE FROM deck_reports WHERE card_id = $1", card["id"])
    await audit(s, me.id, "baralho_manter", card["text"][:120], "denúncia descartada")
    return {"ok": True}
