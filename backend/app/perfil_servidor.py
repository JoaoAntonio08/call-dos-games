"""Perfil dentro de um servidor: selos ganhos ali e a linha do tempo da pessoa com a turma.

Tudo sai de números que o servidor já guarda (horas de call por mês, vitórias, campeões do Fantasy,
Hall da Fama, conquistas secretas). Nada aqui é gravado: é calculado na hora em que alguém abre o perfil.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from .core import pool, sid

# selo: id -> (ícone, nome, como ganha). O ícone é um nome do lucide-react que o front desenha pequeno.
SELOS: dict[str, tuple[str, str, str]] = {
    "mudanca": ("KeyRound", "Fundador", "Esteve na Noite da Mudança, a primeira da turma aqui"),
    "fundador": ("Sprout", "Da primeira hora", "Entrou na primeira semana do servidor"),
    "veterano": ("CalendarHeart", "Veterano", "Faz um ano ou mais que está aqui"),
    "maratona": ("Headphones", "Maratonista de call", "Passou 50 horas ou mais em call aqui"),
    "presenca": ("Flame", "Mais presente do mês", "Foi quem mais ficou em call num mês"),
    "minijogos": ("Gamepad2", "Rei dos minijogos", "Venceu 25 minijogos ou mais aqui"),
    "hall": ("Star", "No Hall da Fama", "Tem 3 mensagens ou mais no Hall da Fama"),
    "campeao": ("Trophy", "Campeão do Fantasy", "Ganhou uma temporada do Fantasy aqui"),
}
MARATONA_HORAS = 50
MINIJOGOS_VITORIAS = 25
HALL_MENSAGENS = 3

MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]


def _mes(m: str) -> str:
    """AAAA-MM -> "março de 2026"."""
    ano, mes = m.split("-")
    return f"{MESES[int(mes) - 1]} de {ano}"


async def selos_e_linha(server_id: int, user_id: int, viewer: int) -> dict[str, Any]:
    """Selos (na ordem de SELOS) e a linha do tempo (mais recente primeiro) de alguém neste servidor."""
    db = pool()
    member = await db.fetchrow(
        """SELECT m.joined_at, s.created_at AS server_created, s.owner_id
           FROM members m JOIN servers s ON s.id = m.server_id
           WHERE m.server_id = $1 AND m.user_id = $2""",
        server_id,
        user_id,
    )
    if not member:
        return {"selos": [], "linha": []}
    now = datetime.now(timezone.utc)
    joined: datetime = member["joined_at"]
    ganhos: set[str] = set()
    linha: list[dict[str, Any]] = []

    if member["owner_id"] == user_id or joined - member["server_created"] <= timedelta(days=7):
        ganhos.add("fundador")
    if now - joined >= timedelta(days=365):
        ganhos.add("veterano")
    linha.append({"at": joined.isoformat(), "icon": "LogIn", "text": "Chegou no servidor"})

    mudou = await db.fetchval("SELECT at FROM server_founders WHERE server_id = $1 AND user_id = $2", server_id, user_id)
    if mudou:
        ganhos.add("mudanca")
        linha.append({"at": mudou.isoformat(), "icon": "KeyRound", "text": "Esteve na Noite da Mudança"})

    meses = await db.fetch(
        "SELECT month, call_seconds, games_won FROM stats_monthly WHERE server_id = $1 AND user_id = $2 ORDER BY month",
        server_id,
        user_id,
    )
    total_call = sum(r["call_seconds"] for r in meses)
    total_wins = sum(r["games_won"] for r in meses)
    if total_call >= MARATONA_HORAS * 3600:
        ganhos.add("maratona")
    if total_wins >= MINIJOGOS_VITORIAS:
        ganhos.add("minijogos")

    # meses em que foi quem mais ficou em call (só meses que já acabaram e com alguém de verdade na call)
    mes_atual = now.astimezone(timezone(timedelta(hours=-3))).strftime("%Y-%m")
    topos = await db.fetch(
        """SELECT DISTINCT ON (month) month, user_id, call_seconds FROM stats_monthly
           WHERE server_id = $1 AND month < $2 AND call_seconds >= 3600
           ORDER BY month, call_seconds DESC, user_id""",
        server_id,
        mes_atual,
    )
    for r in topos:
        if r["user_id"] == user_id:
            ganhos.add("presenca")
            ano, mes = (int(x) for x in r["month"].split("-"))
            fim = datetime(ano + (mes == 12), mes % 12 + 1, 1, tzinfo=timezone.utc)
            horas = round(r["call_seconds"] / 3600)
            linha.append({"at": fim.isoformat(), "icon": "Flame", "text": f"Mais presente na call em {_mes(r['month'])} ({horas} h)"})

    # passou de marcos de horas de call (a data é o fim do mês em que cruzou)
    acumulado = 0
    marcos = [10, 50, 100, 250, 500]
    for r in meses:
        antes = acumulado
        acumulado += r["call_seconds"]
        for h in marcos:
            if antes < h * 3600 <= acumulado:
                ano, mes = (int(x) for x in r["month"].split("-"))
                fim = min(now, datetime(ano + (mes == 12), mes % 12 + 1, 1, tzinfo=timezone.utc))
                linha.append({"at": fim.isoformat(), "icon": "Headphones", "text": f"Passou de {h} horas de call aqui"})

    hall = await db.fetch(
        """SELECT h.message_id, h.added_at, m.channel_id FROM hall_entries h JOIN messages m ON m.id = h.message_id
           WHERE h.server_id = $1 AND m.author_id = $2 AND m.visible_to IS NULL ORDER BY h.added_at""",
        server_id,
        user_id,
    )
    if len(hall) >= HALL_MENSAGENS:
        ganhos.add("hall")
    from .realtime import can_access_channel  # noqa: PLC0415

    for r in hall[-5:]:
        if not await can_access_channel(viewer, r["channel_id"]):
            continue  # canal que quem está olhando não vê
        linha.append(
            {
                "at": r["added_at"].isoformat(),
                "icon": "Star",
                "text": "Uma mensagem entrou no Hall da Fama",
                "link": {"channel_id": sid(r["channel_id"]), "message_id": sid(r["message_id"])},
            }
        )

    titulos = await db.fetch(
        "SELECT comp, season, points FROM fantasy_champions WHERE server_id = $1 AND user_id = $2 ORDER BY season",
        server_id,
        user_id,
    )
    if titulos:
        ganhos.add("campeao")
    for r in titulos:
        # a temporada fecha no meio do ano seguinte; sem data guardada, usa 1º de julho
        at = min(now, datetime(int(r["season"]) + 1, 7, 1, tzinfo=timezone.utc))
        linha.append({"at": at.isoformat(), "icon": "Trophy", "text": f"Campeão do Fantasy {r['season']}/{str(r['season'] + 1)[-2:]} com {r['points']:.0f} pontos"})

    # conquistas secretas (são da pessoa, mas aparecem aqui só depois que ela entrou no servidor)
    from .conquistas import SECRETS  # noqa: PLC0415

    secretas = await db.fetch("SELECT code, unlocked_at FROM user_secrets WHERE user_id = $1 AND unlocked_at >= $2", user_id, joined)
    for r in secretas:
        info = SECRETS.get(r["code"])
        if info:
            nome = info[1]
            linha.append({"at": r["unlocked_at"].isoformat(), "icon": "Sparkles", "text": f"Desbloqueou a secreta “{nome}”"})

    linha.sort(key=lambda x: x["at"], reverse=True)
    selos = [{"id": k, "icon": v[0], "name": v[1], "hint": v[2]} for k, v in SELOS.items() if k in ganhos]
    return {"selos": selos, "linha": linha[:30]}
