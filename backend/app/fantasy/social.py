"""Fantasy com a cara do Call dos Games: o que acontece no servidor dos amigos, fora da tela do Fantasy.

- resumo da rodada no chat (mito, lanterna, capitão que zerou, quem mais subiu) e o campeão no Hall da Fama;
- lembrete antes do mercado fechar, só para quem ainda não mexeu no time da rodada;
- aviso de gol para quem está na call ("gol do Fulano, +8 para o João");
- confronto direto: toda rodada a turma é sorteada em duelos;
- troféus de zoeira (Pé-frio, Mão de vaca, Visionário…) que aparecem no perfil.

Nada aqui chama a ESPN: tudo sai do banco, do que a coleta já guardou.
"""

from __future__ import annotations

import json
import logging
import random
from datetime import datetime, timedelta
from typing import Any

from ..core import sid
from ..realtime import hub
from .competicoes import COMPS
from .liga import DEFAULT_MULT
from .rodadas import current_round

log = logging.getLogger("fantasy.social")

BOT_ID = 7_000_000_001  # "webhook" das mensagens do Fantasy (só identifica o autor no chat)
BOT_NAME = "Fantasy"
REMIND_BEFORE = timedelta(hours=2)
GOAL_POINTS = 8.0

# troféus de zoeira: chave -> (emoji, nome, o que precisa)
TROFEUS: dict[str, tuple[str, str, str]] = {
    "campeao": ("🏆", "Campeão", "Ganhou uma temporada da liga."),
    "mito": ("👑", "Mito da rodada", "Fez mais pontos que todo mundo numa rodada."),
    "pe_frio": ("🥶", "Pé-frio", "O capitão zerou (ou nem jogou) 3 vezes."),
    "mao_de_vaca": ("💰", "Mão de vaca", "Fechou 3 rodadas com 30 ou mais de saldo sobrando."),
    "visionario": ("🔮", "Visionário", "Escalou alguém de até 6 que fez 12 pontos ou mais."),
}
PE_FRIO_VEZES = 3
MAO_DE_VACA_SALDO = 30.0
MAO_DE_VACA_VEZES = 3
VISIONARIO_PRECO = 6.0
VISIONARIO_PONTOS = 12.0


async def claim(db, key: str) -> bool:
    """Marca que algo já foi feito (uma vez só, mesmo com o laço rodando de novo)."""
    return await db.fetchval("INSERT INTO fantasy_sync (key) VALUES ($1) ON CONFLICT DO NOTHING RETURNING true", key) is not None


def fmt(n: float | None) -> str:
    return "—" if n is None else f"{n:.1f}".replace(".", ",")


def comp_name(comp: str) -> str:
    return COMPS[comp].name if comp in COMPS else comp


async def league_channel(db, server_id: int) -> int | None:
    """Canal do resumo: o que o dono escolheu ou o primeiro canal de texto aberto do servidor."""
    chosen = await db.fetchval(
        """
        SELECT c.id FROM fantasy_leagues g JOIN channels c ON c.id = g.channel_id AND c.server_id = g.server_id AND c.type = 'text'
        WHERE g.server_id = $1
        """,
        server_id,
    )
    if chosen:
        return chosen
    return await db.fetchval(
        "SELECT id FROM channels WHERE server_id = $1 AND type = 'text' AND cardinality(view_roles) = 0 ORDER BY position, id LIMIT 1",
        server_id,
    )


async def names_of(db, server_id: int, ids: list[int]) -> dict[int, str]:
    """Como a pessoa aparece no servidor (apelido ou nome)."""
    rows = await db.fetch(
        """
        SELECT u.id, COALESCE(NULLIF(m.nickname, ''), u.display_name) AS name
        FROM users u LEFT JOIN members m ON m.user_id = u.id AND m.server_id = $1
        WHERE u.id = ANY($2::bigint[])
        """,
        server_id, ids,
    )
    return {r["id"]: r["name"] for r in rows}


def _lines(detail) -> list[dict]:
    return detail if isinstance(detail, list) else json.loads(detail or "[]")


def captain_points(lineup: dict) -> float | None:
    """Pontos do capitão na rodada (None = não jogou)."""
    for ln in _lines(lineup["detail"]):
        if ln.get("captain") and not ln.get("benched"):
            return ln.get("points")
    return None


# ---------------------------------------------------------------- resumo da rodada e campeão
async def season_totals(db, server_id: int, comp: str, season: int, upto: int) -> dict[int, float]:
    rows = await db.fetch(
        """
        SELECT user_id, sum(points) AS total FROM fantasy_lineups
        WHERE server_id = $1 AND comp = $2 AND season = $3 AND round <= $4 AND points IS NOT NULL GROUP BY user_id
        """,
        server_id, comp, season, upto,
    )
    return {r["user_id"]: float(r["total"]) for r in rows}


def positions(totals: dict[int, float]) -> dict[int, int]:
    order = sorted(totals, key=lambda u: (-totals[u], u))
    return {u: i + 1 for i, u in enumerate(order)}


def round_summary(comp_label: str, rnd: int, rows: list[dict], before: dict[int, float], after: dict[int, float],
                  names: dict[int, str]) -> dict[str, Any]:
    """Cartão (embed) do resumo da rodada. rows: user_id, points, detail."""
    who = lambda u: names.get(u, "Alguém")  # noqa: E731
    played = sorted((r for r in rows if r["points"] is not None), key=lambda r: (-r["points"], r["user_id"]))
    lines: list[str] = []
    if played:
        top = played[0]
        lines.append(f"👑 **Mito da rodada:** {who(top['user_id'])} com **{fmt(top['points'])}** pontos")
    if len(played) >= 2:
        low = played[-1]
        lines.append(f"🐢 **Lanterna:** {who(low['user_id'])} com {fmt(low['points'])}")
    cold = [who(r["user_id"]) for r in played if (captain_points(r) or 0) <= 0]
    if cold:
        lines.append(f"🥶 **Capitão que zerou:** {', '.join(cold)}")
    pos_b, pos_a = positions(before), positions(after)
    jumps = [(pos_b[u] - pos_a[u], u) for u in pos_a if u in pos_b and pos_b[u] > pos_a[u]]
    if jumps:
        n, u = max(jumps, key=lambda x: (x[0], -x[1]))
        lines.append(f"📈 **Quem mais subiu:** {who(u)} (+{n} {'posição' if n == 1 else 'posições'}, agora em {pos_a[u]}º)")
    bonus = []
    for r in played:
        got = {ln.get("pos") for ln in _lines(r["detail"]) if ln.get("bonus")}
        if "ATA" in got:
            bonus.append(f"{who(r['user_id'])} (ataque)")
        if "MEI" in got:
            bonus.append(f"{who(r['user_id'])} (garçom)")
    if bonus:
        lines.append(f"⚡ **Bônus:** {', '.join(bonus)}")
    table = sorted(after, key=lambda u: (-after[u], u))[:3]
    medals = ["🥇", "🥈", "🥉"]
    return {
        "color": "#f5c542",
        "author": None,
        "title": f"Rodada {rnd} fechada · {comp_label}",
        "url": "",
        "description": "\n".join(lines) or "Ninguém tinha time completo nesta rodada.",
        "fields": [
            {"name": "Geral", "value": "\n".join(f"{medals[i]} {who(u)} · {fmt(after[u])}" for i, u in enumerate(table)), "inline": False}
        ] if table else [],
        "image": None,
        "thumbnail": None,
        "footer": {"text": "Fantasy · os detalhes estão na aba Liga", "icon": ""},
        "provider": "",
    }


async def say(db, server_id: int, text: str, embeds: list[dict] | None = None) -> dict | None:
    channel = await league_channel(db, server_id)
    if channel is None:
        return None
    from ..routes.messages import post_webhook_message  # noqa: PLC0415

    return await post_webhook_message(channel, BOT_ID, BOT_NAME, text, embeds=embeds)


async def round_closed(db, comp: str, season: int, rnd: int) -> int:
    """Rodada fechou: resumo no chat de cada servidor e, se foi a última, o campeão no Hall da Fama."""
    servers = [r["server_id"] for r in await db.fetch(
        "SELECT DISTINCT server_id FROM fantasy_lineups WHERE comp = $1 AND season = $2 AND round = $3", comp, season, rnd
    )]
    last = await db.fetchval("SELECT max(round) FROM fantasy_matches WHERE comp = $1 AND season = $2", comp, season)
    sent = 0
    for srv in servers:
        if not await claim(db, f"resumo:{srv}:{comp}:{season}:{rnd}"):
            continue
        try:
            rows = [dict(r) for r in await db.fetch(
                "SELECT user_id, points, detail FROM fantasy_lineups WHERE server_id = $1 AND comp = $2 AND season = $3 AND round = $4",
                srv, comp, season, rnd,
            )]
            before = await season_totals(db, srv, comp, season, rnd - 1)
            after = await season_totals(db, srv, comp, season, rnd)
            names = await names_of(db, srv, list({r["user_id"] for r in rows} | set(after)))
            await say(db, srv, "", [round_summary(comp_name(comp), rnd, rows, before, after, names)])
            sent += 1
            if rnd == last and after:
                await crown(db, srv, comp, season, after, names)
        except Exception:  # noqa: BLE001
            log.exception("fantasy: resumo da rodada %s %s falhou", comp, rnd)
    return sent


async def crown(db, server_id: int, comp: str, season: int, totals: dict[int, float], names: dict[int, str]) -> None:
    champ = min(totals, key=lambda u: (-totals[u], u))
    done = await db.fetchval(
        "INSERT INTO fantasy_champions (server_id, comp, season, user_id, points) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING true",
        server_id, comp, season, champ, totals[champ],
    )
    if not done:
        return
    prize = await db.fetchval("SELECT prize FROM fantasy_leagues WHERE server_id = $1", server_id) or ""
    text = f"🏆 **{names.get(champ, 'Alguém')}** é campeão do Fantasy {comp_name(comp)} {season} com **{fmt(totals[champ])}** pontos!"
    if prize:
        text += f"\n🎁 Prêmio: {prize}"
    msg = await say(db, server_id, text)
    if not msg:
        return
    mid = int(msg["id"])
    await db.execute("UPDATE fantasy_champions SET message_id = $4 WHERE server_id = $1 AND comp = $2 AND season = $3", server_id, comp, season, mid)
    await db.execute("INSERT INTO hall_entries (message_id, server_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", mid, server_id)
    from ..routes.extras import _hall_entries  # noqa: PLC0415

    entry = await _hall_entries(server_id, None, "h.message_id = $2", mid)
    if entry:
        await hub.to_server(server_id, "hall_add", {"server_id": sid(server_id), "entry": entry[0]})


# ---------------------------------------------------------------- lembrete antes do mercado fechar
async def remind(db, comp: str, now: datetime) -> int:
    """2 h antes do mercado fechar: avisa quem joga o Fantasy e ainda não mexeu no time desta rodada."""
    info = await current_round(db, comp, now)
    if info is None or info.status != "aberto" or info.first_kickoff is None:
        return 0
    left = info.first_kickoff - now
    if left <= timedelta(0) or left > REMIND_BEFORE:
        return 0
    if not await claim(db, f"lembrete:{comp}:{info.season}:{info.round}"):
        return 0
    last_close = await db.fetchval("SELECT max(closed_at) FROM fantasy_rounds WHERE comp = $1 AND season = $2", comp, info.season)
    rows = await db.fetch(
        """
        SELECT q.server_id, q.user_id, s.name AS server_name, q.updated_at,
               (SELECT count(*) FROM fantasy_picks k
                WHERE (k.server_id, k.user_id, k.comp, k.season) = (q.server_id, q.user_id, q.comp, q.season) AND k.role = 'titular') AS starters,
               EXISTS (SELECT 1 FROM fantasy_picks k
                WHERE (k.server_id, k.user_id, k.comp, k.season) = (q.server_id, q.user_id, q.comp, q.season) AND k.role = 'tecnico') AS coach
        FROM fantasy_squads q JOIN servers s ON s.id = q.server_id
        JOIN fantasy_server_comps sc ON sc.server_id = q.server_id AND sc.comp = q.comp
        JOIN members m ON m.server_id = q.server_id AND m.user_id = q.user_id
        WHERE q.comp = $1 AND q.season = $2
        """,
        comp, info.season,
    )
    sent = 0
    for r in rows:
        incomplete = r["starters"] < 11 or not r["coach"]
        untouched = last_close is not None and r["updated_at"] < last_close
        if not (incomplete or untouched):
            continue
        await hub.send([r["user_id"]], "fantasy_reminder", {
            "server_id": sid(r["server_id"]),
            "server_name": r["server_name"],
            "comp": comp,
            "comp_name": comp_name(comp),
            "round": info.round,
            "closes_at": info.first_kickoff.isoformat(),
            "incomplete": incomplete,
        })
        sent += 1
    return sent


# ---------------------------------------------------------------- gol ao vivo na call
def new_goals(old: list[dict], new: list[dict]) -> list[dict]:
    """Gols que apareceram no placar desde a última olhada."""
    seen = {(e.get("player"), e.get("minute")) for e in old if e.get("kind") == "gol"}
    return [e for e in new if e.get("kind") == "gol" and e.get("player") is not None and (e.get("player"), e.get("minute")) not in seen]


async def goals_in_call(db, match_id: int, goals: list[dict]) -> int:
    """Avisa quem está numa call do servidor: "⚽ gol do Fulano (+8 para o João)". Devolve quantos avisos saíram."""
    if not goals:
        return 0
    in_call: dict[int, set[int]] = {}
    voice_channels = [cid for cid, people in hub.voice.items() if people]
    if voice_channels:
        for c in await db.fetch("SELECT id, server_id FROM channels WHERE id = ANY($1::bigint[]) AND server_id IS NOT NULL", voice_channels):
            in_call.setdefault(c["server_id"], set()).update(hub.voice.get(c["id"], {}).keys())
    if not in_call:
        return 0
    m = await db.fetchrow("SELECT comp, season, round FROM fantasy_matches WHERE id = $1", match_id)
    if m is None or m["round"] is None:
        return 0
    lineups = await db.fetch(
        """
        SELECT l.server_id, l.user_id, l.captain, l.picks, COALESCE(g.captain_mult, $5) AS mult
        FROM fantasy_lineups l LEFT JOIN fantasy_leagues g ON g.server_id = l.server_id
        WHERE l.comp = $1 AND l.season = $2 AND l.round = $3 AND l.server_id = ANY($4::bigint[])
        """,
        m["comp"], m["season"], m["round"], list(in_call), DEFAULT_MULT,
    )
    sent = 0
    for g in goals:
        pid = int(g["player"])
        name = await db.fetchval("SELECT name FROM fantasy_players WHERE id = $1", pid) or "alguém"
        by_server: dict[int, list[tuple[int, float]]] = {}
        for lu in lineups:
            picks = lu["picks"] if isinstance(lu["picks"], list) else json.loads(lu["picks"])
            if any(x["id"] == pid and x["role"] == "titular" for x in picks):
                pts = GOAL_POINTS * (float(lu["mult"]) if lu["captain"] == pid else 1.0)
                by_server.setdefault(lu["server_id"], []).append((lu["user_id"], pts))
        for srv, owners in by_server.items():
            names = await names_of(db, srv, [u for u, _ in owners])
            await hub.send(in_call[srv], "fantasy_goal", {
                "server_id": sid(srv),
                "player": name,
                "minute": g.get("minute"),
                "owners": [{"user_id": sid(u), "name": names.get(u, "Alguém"), "points": p} for u, p in owners],
            })
            sent += 1
    return sent


# ---------------------------------------------------------------- confronto direto
def pairs_for(user_ids: list[int], seed: str) -> tuple[list[tuple[int, int]], int | None]:
    """Sorteio dos duelos da rodada (sempre o mesmo para a mesma rodada). Número ímpar: um fica de folga."""
    people = sorted(user_ids)
    random.Random(seed).shuffle(people)
    bye = people.pop() if len(people) % 2 else None
    return [(people[i], people[i + 1]) for i in range(0, len(people), 2)], bye


def seed_of(server_id: int, comp: str, season: int, rnd: int) -> str:
    return f"{server_id}:{comp}:{season}:{rnd}"


def duel_result(a: float | None, b: float | None) -> int:
    """1 = o primeiro ganhou, -1 = o segundo, 0 = empate."""
    a, b = a or 0.0, b or 0.0
    return 0 if abs(a - b) < 0.005 else (1 if a > b else -1)


def duel_table(rounds: list[tuple[list[tuple[int, int]], dict[int, float]]]) -> dict[int, dict[str, float]]:
    """Tabela dos confrontos: vitória vale 3, empate 1; desempate pelos pontos feitos."""
    t: dict[int, dict[str, float]] = {}
    for pairs, pts in rounds:
        for a, b in pairs:
            for u in (a, b):
                t.setdefault(u, {"v": 0, "e": 0, "d": 0, "pts": 0, "pro": 0.0})
                t[u]["pro"] += pts.get(u) or 0.0
            r = duel_result(pts.get(a), pts.get(b))
            if r == 0:
                for u in (a, b):
                    t[u]["e"] += 1
                    t[u]["pts"] += 1
            else:
                w, lo = (a, b) if r == 1 else (b, a)
                t[w]["v"] += 1
                t[w]["pts"] += 3
                t[lo]["d"] += 1
    return t


# ---------------------------------------------------------------- troféus de zoeira
def trophies_from(lineups: list[dict], champions: int, mult_of: dict[int, float]) -> list[dict]:
    """Troféus de uma pessoa a partir das rodadas dela (points, detail, picks, cash, server_id, mito)."""
    played = [lu for lu in lineups if lu["points"] is not None]
    count: dict[str, int] = {}
    if champions:
        count["campeao"] = champions
    tops = sum(1 for lu in played if lu.get("mito"))
    if tops:
        count["mito"] = tops
    cold = sum(1 for lu in played if (captain_points(lu) or 0) <= 0)
    if cold >= PE_FRIO_VEZES:
        count["pe_frio"] = cold
    stingy = sum(1 for lu in played if (lu.get("cash") or 0) >= MAO_DE_VACA_SALDO)
    if stingy >= MAO_DE_VACA_VEZES:
        count["mao_de_vaca"] = stingy
    seer = 0
    for lu in played:
        picks = lu["picks"] if isinstance(lu["picks"], list) else json.loads(lu["picks"] or "[]")
        price = {x["id"]: x.get("price") for x in picks}
        mult = mult_of.get(lu["server_id"], DEFAULT_MULT)
        for ln in _lines(lu["detail"]):
            p, pts = price.get(ln.get("player_id")), ln.get("points")
            if p is None or pts is None or ln.get("benched") or ln.get("pos") == "TEC":
                continue
            own = pts / mult if ln.get("captain") else pts  # o que o jogador fez, sem o capitão
            if float(p) <= VISIONARIO_PRECO and own >= VISIONARIO_PONTOS:
                seer += 1
    if seer:
        count["visionario"] = seer
    return [{"key": k, "emoji": TROFEUS[k][0], "name": TROFEUS[k][1], "rule": TROFEUS[k][2], "count": count[k]} for k in TROFEUS if count.get(k)]


async def trophies(db, user_id: int, server_ids: list[int]) -> list[dict]:
    """Troféus do Fantasy de alguém, somados nos servidores dados."""
    if not server_ids:
        return []
    rows = [dict(r) for r in await db.fetch(
        """
        SELECT l.server_id, l.points, l.detail, l.picks, l.cash,
               l.points IS NOT NULL
               AND l.points >= (SELECT max(o.points) FROM fantasy_lineups o
                                WHERE (o.server_id, o.comp, o.season, o.round) = (l.server_id, l.comp, l.season, l.round))
               AND (SELECT count(*) FROM fantasy_lineups o
                    WHERE (o.server_id, o.comp, o.season, o.round) = (l.server_id, l.comp, l.season, l.round) AND o.points IS NOT NULL) >= 2
               AS mito
        FROM fantasy_lineups l WHERE l.user_id = $1 AND l.server_id = ANY($2::bigint[])
        """,
        user_id, server_ids,
    )]
    champs = await db.fetchval("SELECT count(*) FROM fantasy_champions WHERE user_id = $1 AND server_id = ANY($2::bigint[])", user_id, server_ids)
    mult_of = {r["server_id"]: float(r["captain_mult"]) for r in await db.fetch(
        "SELECT server_id, captain_mult FROM fantasy_leagues WHERE server_id = ANY($1::bigint[])", server_ids
    )}
    return trophies_from(rows, int(champs or 0), mult_of)
