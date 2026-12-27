"""Guia do servidor: perguntas de "Canais e cargos" que dão cargos, e "Conferir canais" (esconder categorias só para si).

A configuração mora em servers.guide (JSON) e vai junto do servidor para todo mundo; as respostas de cada um ficam em
member_guide. Os cargos que aparecem em alguma opção são "do guia": responder de novo tira os que a pessoa desmarcou.
"""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

from ..core import Auth, CurrentUser, err, new_id, parse_id, pool, sid
from ..moderacao import audit
from .servers import announce_server, require_admin, require_member

router = APIRouter()

MAX_QUESTIONS = 8
MAX_OPTIONS = 12
# cargo que se escolhe sozinho não pode dar poder: só o que todo mundo já costuma ter
SAFE_PERMS = {"musica", "comandos", "hype"}


def parse_guide(raw: Any) -> dict:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            raw = {}
    if not isinstance(raw, dict):
        raw = {}
    return {"enabled": bool(raw.get("enabled")), "intro": str(raw.get("intro") or ""), "questions": list(raw.get("questions") or [])}


def guide_roles(guide: dict) -> set[int]:
    return {int(r) for q in guide["questions"] for o in q.get("options", []) for r in o.get("role_ids", [])}


async def lock_guide(con: Any, server_id: int) -> dict:
    """Serializa configuração, concessões e mudanças de permissões dos cargos."""
    row = await con.fetchrow("SELECT guide FROM servers WHERE id = $1 FOR NO KEY UPDATE", server_id)
    if row is None:
        raise err(404, "Servidor não encontrado.")
    return parse_guide(row["guide"])


def require_eligible_role(name: str, perms: list[str]) -> None:
    if set(perms or []) - SAFE_PERMS:
        raise err(400, f"O cargo {name} dá permissões de moderação; não dá para escolher sozinho no guia.")


class OptionIn(BaseModel):
    id: str | None = None
    label: str
    emoji: str = ""
    role_ids: list[str] = []


class QuestionIn(BaseModel):
    id: str | None = None
    title: str
    multi: bool = False
    required: bool = False
    options: list[OptionIn]


class GuideIn(BaseModel):
    enabled: bool = False
    intro: str = ""
    questions: list[QuestionIn] = []


async def _clean(con: Any, s: int, body: GuideIn) -> dict:
    if len(body.questions) > MAX_QUESTIONS:
        raise err(400, f"Até {MAX_QUESTIONS} perguntas.")
    roles = {r["id"]: r for r in await con.fetch("SELECT id, name, perms FROM roles WHERE server_id = $1", s)}
    questions = []
    for q in body.questions:
        title = q.title.strip()[:90]
        if not title:
            raise err(400, "Toda pergunta precisa de um texto.")
        opts = []
        for o in q.options[:MAX_OPTIONS]:
            label = o.label.strip()[:40]
            if not label:
                continue
            ids = []
            for raw in o.role_ids[:5]:
                rid = parse_id(raw)
                role = roles.get(rid)
                if not role:
                    raise err(400, "Um dos cargos não existe mais.")
                require_eligible_role(role["name"], role["perms"])
                ids.append(sid(rid))
            opts.append({"id": o.id or sid(new_id()), "label": label, "emoji": o.emoji.strip()[:8], "role_ids": list(dict.fromkeys(ids))})
        if not opts:
            raise err(400, f"A pergunta “{title}” precisa de pelo menos uma resposta.")
        questions.append({"id": q.id or sid(new_id()), "title": title, "multi": q.multi, "required": q.required, "options": opts})
    seen = [o["id"] for q in questions for o in q["options"]] + [q["id"] for q in questions]
    if len(seen) != len(set(seen)):
        raise err(400, "Respostas repetidas no guia.")
    return {"enabled": body.enabled, "intro": body.intro.strip()[:400], "questions": questions}


async def _mine(s: int, uid: int) -> dict:
    row = await pool().fetchrow("SELECT picks, hidden_categories, done_at FROM member_guide WHERE server_id = $1 AND user_id = $2", s, uid)
    if not row:
        return {"picks": [], "hidden_categories": [], "done": False}
    return {"picks": list(row["picks"]), "hidden_categories": [sid(c) for c in row["hidden_categories"]], "done": row["done_at"] is not None}


@router.get("/servers/{server_id}/guia")
async def get_guide(server_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_member(s, me.id)
    guide = parse_guide(await pool().fetchval("SELECT guide FROM servers WHERE id = $1", s))
    return {**guide, "mine": await _mine(s, me.id)}


@router.put("/servers/{server_id}/guia")
async def save_guide(server_id: str, body: GuideIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    async with pool().acquire() as con, con.transaction():
        await lock_guide(con, s)
        guide = await _clean(con, s, body)
        await con.execute("UPDATE servers SET guide = $1::jsonb WHERE id = $2", json.dumps(guide), s)
    await audit(s, me.id, "guide_update", f"{len(guide['questions'])} perguntas" + ("" if guide["enabled"] else " (escondido)"))
    await announce_server(s)
    return guide


class AnswersIn(BaseModel):
    picks: list[str]


@router.post("/servers/{server_id}/guia/respostas")
async def answer_guide(server_id: str, body: AnswersIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_member(s, me.id)
    async with pool().acquire() as con, con.transaction():
        guide = await lock_guide(con, s)
        if not guide["enabled"]:
            raise err(400, "O guia do servidor está desativado.")
        picks = set(body.picks)
        wanted: set[int] = set()
        for q in guide["questions"]:
            chosen = [o for o in q["options"] if o["id"] in picks]
            if q.get("required") and not chosen:
                raise err(400, f"Responda “{q['title']}”.")
            if not q.get("multi") and len(chosen) > 1:
                raise err(400, f"Em “{q['title']}” vale uma resposta só.")
            for o in chosen:
                wanted |= {int(r) for r in o.get("role_ids", [])}
        valid = {o["id"] for q in guide["questions"] for o in q["options"]}
        managed = guide_roles(guide)
        roles = await con.fetch(
            "SELECT id, name, perms FROM roles WHERE server_id = $1 AND id = ANY($2::bigint[]) ORDER BY id FOR SHARE",
            s, list(wanted),
        )
        for role in roles:
            require_eligible_role(role["name"], role["perms"])
        alive = [role["id"] for role in roles]
        await con.execute(
            "DELETE FROM member_roles WHERE server_id = $1 AND user_id = $2 AND role_id = ANY($3::bigint[]) AND NOT role_id = ANY($4::bigint[])",
            s, me.id, list(managed), list(alive),
        )
        for rid in alive:
            await con.execute("INSERT INTO member_roles (server_id, user_id, role_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", s, me.id, rid)
        await con.execute(
            """INSERT INTO member_guide (server_id, user_id, picks, done_at) VALUES ($1, $2, $3, now())
               ON CONFLICT (server_id, user_id) DO UPDATE SET picks = EXCLUDED.picks, done_at = now()""",
            s, me.id, sorted(picks & valid),
        )
    await announce_server(s)
    from .voz import refresh_user_voice  # noqa: PLC0415

    await refresh_user_voice(me.id, s)
    return await _mine(s, me.id)


class HiddenIn(BaseModel):
    hidden_categories: list[str]


@router.put("/servers/{server_id}/guia/canais")
async def hide_categories(server_id: str, body: HiddenIn, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_member(s, me.id)
    ids = list(dict.fromkeys(parse_id(c) for c in body.hidden_categories))
    real = {r["id"] for r in await pool().fetch("SELECT id FROM channel_categories WHERE server_id = $1 AND id = ANY($2::bigint[])", s, ids)}
    if len(real) != len(ids):
        raise err(400, "Categoria inválida.")
    await pool().execute(
        """INSERT INTO member_guide (server_id, user_id, hidden_categories) VALUES ($1, $2, $3)
           ON CONFLICT (server_id, user_id) DO UPDATE SET hidden_categories = EXCLUDED.hidden_categories""",
        s, me.id, ids,
    )
    return await _mine(s, me.id)


# modelo pronto: perguntas de turma de amigos; cria só os cargos que faltam (pelo nome) e deixa escondido para editar
TEMPLATE: list[dict] = [
    {"title": "Qual a sua cor favorita?", "multi": False, "required": False, "options": [
        ("🔴", "Vermelho", "#e5484d"), ("🟡", "Amarelo", "#f5c13d"), ("🟢", "Verde", "#30a46c"),
        ("🔵", "Azul", "#3e8ef7"), ("🟣", "Roxo", "#8e4ec6"), ("🩷", "Rosa", "#e93d82"),
    ]},
    {"title": "Quais avisos você quer receber?", "multi": True, "required": False, "options": [
        ("🎮", "Avisos de jogos", ""), ("🍿", "Avisos de filmes e séries", ""), ("⚽", "Avisos do Fantasy", ""),
    ]},
    {"title": "Qual a sua idade?", "multi": False, "required": False, "options": [
        ("🧃", "Menos de 18", ""), ("🎓", "18 a 24", ""), ("💼", "25 a 34", ""), ("🍷", "35 ou mais", ""),
    ]},
    {"title": "De onde você é?", "multi": False, "required": False, "options": [
        ("🌳", "Norte", ""), ("🌵", "Nordeste", ""), ("🌾", "Centro-Oeste", ""), ("🏙️", "Sudeste", ""), ("🧉", "Sul", ""),
        ("✈️", "Fora do Brasil", None),
    ]},
    {"title": "Hoje você está…", "multi": False, "required": False, "options": [
        ("💼", "Trabalhando", ""), ("📚", "Estudando", ""), ("🔁", "Os dois", ("Trabalhando", "Estudando")), ("😎", "De boa", None),
    ]},
]
TEMPLATE_INTRO = "Que bom que você chegou! Responda rapidinho: assim a turma te conhece e você escolhe o que quer ver e de que quer ser avisado."


@router.post("/servers/{server_id}/guia/modelo")
async def guide_template(server_id: str, me: Auth = CurrentUser) -> dict:
    s = parse_id(server_id)
    await require_admin(s, me.id)
    async with pool().acquire() as con, con.transaction():
        await lock_guide(con, s)
        existing = {r["name"].lower(): r["id"] for r in await con.fetch("SELECT id, name FROM roles WHERE server_id = $1", s)}
        needed = [(label, color) for q in TEMPLATE for _e, label, color in q["options"] if isinstance(color, str) and label.lower() not in existing]
        if len(existing) + len(needed) > 30:
            raise err(400, f"O modelo cria {len(needed)} cargos e o servidor já tem {len(existing)} (o limite é 30). Apague alguns cargos ou monte o guia à mão.")
        pos = await con.fetchval("SELECT COALESCE(MAX(position), -1) + 1 FROM roles WHERE server_id = $1", s)
        for label, color in needed:
            rid = new_id()
            await con.execute("INSERT INTO roles (id, server_id, name, color, position, perms) VALUES ($1,$2,$3,$4,$5,'{}')", rid, s, label, color, pos)
            existing[label.lower()] = rid
            pos += 1
        questions = []
        for q in TEMPLATE:
            opts = []
            for emoji, label, color in q["options"]:
                names = [label] if isinstance(color, str) else list(color or ())
                opts.append({"label": label, "emoji": emoji, "role_ids": [sid(existing[n.lower()]) for n in names]})
            questions.append({**{k: q[k] for k in ("title", "multi", "required")}, "options": opts})
        guide = await _clean(con, s, GuideIn(enabled=False, intro=TEMPLATE_INTRO, questions=[QuestionIn(**q) for q in questions]))
        await con.execute("UPDATE servers SET guide = $1::jsonb WHERE id = $2", json.dumps(guide), s)
    await audit(s, me.id, "guide_update", f"modelo pronto ({len(needed)} cargos novos)")
    await announce_server(s)
    return guide
