"""Conquistas: horas em call, transmitindo e assistindo tela, e servidores criados liberam enfeites de perfil.

Quem conta é o servidor, a partir de quem está em cada call (hub.voice) e de quem está transmitindo (stream).
O app de ninguém manda número, então não dá para forjar. Call com uma pessoa só não conta (senão era só
deixar o PC ligado numa call vazia).

Cada etapa libera um enfeite. A pessoa escolhe o que mostra em Perfil (users.flair):
  name   nome em degradê ou RGB
  ring   aro em volta da foto
  banner brilho que passa no banner
  plate  placa na vitrine do perfil
  deco   moldura em volta da foto (aparece no chat, na lista e no perfil)
  effect efeito animado por cima do cartão de perfil
  nameplate  fundo do nome na lista de membros

Cada enfeite tem uma raridade (comum, raro, épico, lendário), que muda como ele aparece no app.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter

from . import cacadas
from .core import Auth, CurrentUser, err, pool
from .realtime import hub

log = logging.getLogger("conquistas")
router = APIRouter()

TICK = 60.0  # de quanto em quanto tempo soma
MAX_STEP = 2 * TICK  # servidor travou ou dormiu: não soma o buraco inteiro

# trilha -> etapas (quanto precisa, enfeite que libera). "h" é em horas.
TRACKS: list[dict[str, Any]] = [
    {
        "id": "call",
        "name": "Tempo em call",
        "unit": "h",
        "steps": [(5, "ring:pulse"), (10, "name:gradient"), (25, "banner:shine"), (50, "name:rgb"), (100, "effect:aurora")],
    },
    {"id": "share", "name": "Transmitindo tela", "unit": "h", "steps": [(1, "plate:live"), (10, "ring:live"), (25, "plate:streamer"), (50, "deco:live")]},
    {"id": "watch", "name": "Assistindo a tela dos outros", "unit": "h", "steps": [(3, "plate:crowd"), (10, "nameplate:cinema"), (25, "plate:crowd_holo")]},
    {"id": "servers", "name": "Servidores criados", "unit": "", "steps": [(1, "plate:founder"), (3, "plate:founder_gold"), (3, "deco:coroa")]},
    {
        "id": "wins",
        "name": "Partidas vencidas",
        "unit": "",
        "steps": [(5, "plate:vitoria"), (25, "nameplate:arena"), (50, "plate:veterano"), (100, "deco:louros")],
    },
]
# de que lado da aba cada trilha e secreta aparece (filtro do app)
GROUP_OF_TRACK = {"call": "call", "share": "call", "watch": "call", "servers": "call", "wins": "jogos"}
# enfeite -> (nome, raridade)
REWARD_INFO: dict[str, tuple[str, str]] = {
    "ring:pulse": ("Aro que pulsa", "comum"),
    "name:gradient": ("Nome em degradê", "comum"),
    "banner:shine": ("Banner com brilho", "raro"),
    "name:rgb": ("Nome RGB", "epico"),
    "effect:aurora": ("Efeito Aurora", "lendario"),
    "plate:live": ("Placa Na tela", "comum"),
    "ring:live": ("Aro Ao vivo", "raro"),
    "plate:streamer": ("Placa holográfica Streamer", "epico"),
    "deco:live": ("Moldura No ar", "lendario"),
    "plate:crowd": ("Placa Plateia", "comum"),
    "nameplate:cinema": ("Fundo Sessão de cinema", "raro"),
    "plate:crowd_holo": ("Placa holográfica Plateia fiel", "epico"),
    "plate:founder": ("Placa Fundador", "raro"),
    "plate:founder_gold": ("Placa Fundador dourada", "epico"),
    "deco:coroa": ("Moldura Coroa", "epico"),
    "plate:vitoria": ("Placa Vitoriosa", "comum"),
    "nameplate:arena": ("Fundo Arena", "raro"),
    "plate:veterano": ("Placa holográfica Veterano das mesas", "epico"),
    "deco:louros": ("Moldura Louros", "lendario"),
    # secretas
    "plate:coruja": ("Placa Coruja", "lendario"),
    "deco:lua": ("Moldura Lua cheia", "lendario"),
    "effect:vagalumes": ("Efeito Vaga-lumes", "lendario"),
    "plate:maratona": ("Placa Maratonista", "lendario"),
    "nameplate:brasa": ("Fundo Brasa", "lendario"),
    "plate:impostor": ("Placa Mestre do disfarce", "lendario"),
    "name:glitch": ("Nome com falha", "lendario"),
    "plate:ouvido": ("Placa Ouvido absoluto", "lendario"),
    "deco:notas": ("Moldura Notas musicais", "lendario"),
    "name:neon": ("Nome neon", "lendario"),
    "plate:globo": ("Placa Globo na mão", "lendario"),
    "deco:orbita": ("Moldura Órbita", "lendario"),
    "plate:truco": ("Placa Zap na manga", "lendario"),
    "plate:allin": ("Placa Tudo ou nada", "lendario"),
    "plate:sempiedade": ("Placa Sem dó", "lendario"),
    "plate:stop": ("Placa Mão rápida", "lendario"),
    "plate:telepata": ("Placa Mente aberta", "lendario"),
    "plate:mito": ("Placa Mito", "lendario"),
    "plate:campeao": ("Placa Campeão do Fantasy", "lendario"),
    "nameplate:gramado": ("Fundo Gramado", "lendario"),
    "plate:notivago": ("Placa Notívago", "lendario"),
    "plate:ecletico": ("Placa Eclético", "lendario"),
    "plate:rabisco": ("Placa Traço fino", "lendario"),
    "plate:soquenao": ("Placa Cara de pau", "lendario"),
    # especiais
    "plate:pioneiro": ("Placa Pioneiro da turma", "epico"),
    "nameplate:pioneiro": ("Fundo Pioneiro", "epico"),
    # caçada das datas
    **cacadas.REWARDS,
}
REWARDS = {r: name for r, (name, _) in REWARD_INFO.items()}
RARITY_ORDER = ("comum", "raro", "epico", "lendario")


def rarity_of(reward: str) -> str:
    return REWARD_INFO.get(reward, ("", "comum"))[1]


# conquistas secretas: não aparecem até alguém liberar. Tudo é medido aqui no servidor.
# código -> (enfeites, nome, como liberou)
SECRETS: dict[str, tuple[tuple[str, ...], str, str]] = {
    "coruja": (("plate:coruja", "deco:lua", "effect:vagalumes"), "Coruja da madrugada", "Esteve numa call com a turma entre 3h e 5h da manhã."),
    "maratona": (("plate:maratona", "nameplate:brasa"), "Maratonista", "Ficou 6 horas seguidas na mesma call."),
    "impostor": (("plate:impostor", "name:glitch"), "Mestre do disfarce", "Venceu 3 vezes como impostor."),
    "ouvido": (("plate:ouvido", "deco:notas", "name:neon"), "Ouvido absoluto", "Acertou 15 músicas no Adivinhe a música."),
    "globo": (("plate:globo", "deco:orbita"), "Globo na mão", "Cravou o lugar da foto no Onde foi isso?"),
    "truco": (("plate:truco",), "Zap na manga", "Venceu 10 partidas de Truco."),
    "allin": (("plate:allin",), "Tudo ou nada", "Foi de all-in no Poker e levou o pote."),
    "mais99": (("plate:sempiedade",), "Sem dó", "Jogou um +99 no Sem Piedade."),
    "stop": (("plate:stop",), "Mão rápida", "Venceu 5 partidas de Stop."),
    "telepata": (("plate:telepata",), "Mente aberta", "Venceu 3 partidas de Telepatia como telepata."),
    "mito": (("plate:mito",), "Mito", "Foi o mito da rodada do Fantasy 3 vezes."),
    "campeao": (("plate:campeao", "nameplate:gramado"), "Campeão do Fantasy", "Ganhou uma temporada da liga do Fantasy."),
    # as difíceis: pedem constância, não sorte de uma noite
    "notivago": (("plate:notivago",), "Notívago", "Esteve em call com a turma de madrugada (3h às 5h) em 5 noites diferentes."),
    "ecletico": (("plate:ecletico",), "Eclético", "Venceu pelo menos uma partida em 8 jogos diferentes."),
    "rabisco": (("plate:rabisco",), "Traço fino", "Venceu 10 partidas de Rabisco."),
    "soquenao": (("plate:soquenao",), "Cara de pau", "Venceu 10 partidas de Só Que Não."),
}
GROUP_OF_SECRET = {"coruja": "call", "maratona": "call", "notivago": "call", "mito": "fantasy", "campeao": "fantasy"}  # o resto é de jogos
# contador -> (quanto precisa, conquista secreta). "win:<jogo>" soma a cada vitória naquele jogo.
COUNTERS: dict[str, tuple[int, str]] = {
    "impostor": (3, "impostor"),
    "ouvido": (15, "ouvido"),
    "globo": (1, "globo"),
    "win:truco": (10, "truco"),
    "allin": (1, "allin"),
    "mais99": (1, "mais99"),
    "win:stop": (5, "stop"),
    "telepata": (3, "telepata"),
    "win:rabisco": (10, "rabisco"),
    "win:soquenao": (10, "soquenao"),
}
MITO_TIMES = 3
NIGHTS_FOR_NOTIVAGO = 5
GAMES_FOR_ECLETICO = 8

# especiais: vêm da conta, não de contagem. A pessoa escolhe se mostra (antes o Pioneiro aparecia à força).
PIONEER_UNTIL = datetime(2027, 1, 1, tzinfo=timezone.utc)
SPECIALS: dict[str, tuple[tuple[str, ...], str, str]] = {
    "pioneiro": (("plate:pioneiro", "nameplate:pioneiro"), "Pioneiro da turma", "Criou a conta no primeiro ano do Call dos Games."),
}
BRT = timezone(timedelta(hours=-3))
BRT_OFFSET = -3 * 3600  # Brasília (sem horário de verão desde 2019)
SLOTS = ("name", "ring", "banner", "plate", "deco", "effect", "nameplate")


def unlocked_from(values: dict[str, float]) -> list[str]:
    """Os enfeites liberados para esses números (na ordem das trilhas)."""
    return [reward for t in TRACKS for at, reward in t["steps"] if values.get(t["id"], 0) >= at]


async def values_of(user_id: int) -> dict[str, float]:
    row = await pool().fetchrow("SELECT call_seconds, share_seconds, watch_seconds FROM user_stats WHERE user_id = $1", user_id)
    servers = await pool().fetchval("SELECT count(*) FROM servers WHERE owner_id = $1", user_id)
    wins = await pool().fetchval("SELECT n FROM user_counters WHERE user_id = $1 AND key = 'wins'", user_id)
    # horas exatas: arredondar aqui liberava a etapa de 5 h com 4h57
    h = lambda s: (s or 0) / 3600  # noqa: E731
    return {
        "call": h(row and row["call_seconds"]),
        "share": h(row and row["share_seconds"]),
        "watch": h(row and row["watch_seconds"]),
        "servers": float(servers or 0),
        "wins": float(wins or 0),
    }


def clean_flair(raw: Any, unlocked: list[str]) -> dict[str, str]:
    """Só fica o que a pessoa já liberou e no lugar certo (nome com efeito de nome, placa com placa...)."""
    data = raw if isinstance(raw, dict) else {}
    out: dict[str, str] = {}
    for slot in SLOTS:
        v = str(data.get(slot) or "")
        if v and f"{slot}:{v}" in unlocked:
            out[slot] = v
    return out


def parse_flair(raw: Any) -> dict[str, str]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            return {}
    return {k: str(v) for k, v in (raw or {}).items() if k in SLOTS and v} if isinstance(raw, dict) else {}


@router.get("/me/conquistas")
async def my_achievements(me: Auth = CurrentUser) -> dict:
    values = await values_of(me.id)
    try:
        await sync_fantasy([me.id])  # mito e campeão de antes desta versão também valem
    except Exception as e:  # noqa: BLE001
        log.warning("conquistas: não deu para olhar o Fantasy (%s)", type(e).__name__)
    got = await secrets_of(me.id)
    special = await specials_of(me.id)
    hunts = await hunts_of(me.id)
    unlocked = unlocked_from(values) + secret_rewards(got) + special_rewards(special) + [r for h in hunts for r in cacadas.rewards_of(h)]
    flair = parse_flair(await pool().fetchval("SELECT flair FROM users WHERE id = $1", me.id))
    tracks = [
        {
            "id": t["id"],
            "name": t["name"],
            "group": GROUP_OF_TRACK.get(t["id"], "call"),
            "unit": t["unit"],
            "value": round(values[t["id"]], 1) if t["unit"] else values[t["id"]],
            "max": t["steps"][-1][0],
            "steps": [
                {"at": at, "reward": r, "label": REWARDS[r], "rarity": rarity_of(r), "unlocked": values[t["id"]] >= at} for at, r in t["steps"]
            ],
        }
        for t in TRACKS
    ]
    hidden = [_card(c, SECRETS[c]) for c in SECRETS if c in got]
    specials = [_card(c, SPECIALS[c]) for c in SPECIALS if c in special]
    return {"tracks": tracks, "unlocked": unlocked, "flair": flair, "secrets": hidden, "secrets_total": len(SECRETS), "specials": specials, "cacadas": _hunt_cards(hunts, await first_finds(me.id) if hunts else set()), **await _when(me.id)}


async def _when(user_id: int) -> dict:
    """Quando cada coisa foi ganha: secretas e itens por código (com o ano), e os selos dos eventos."""
    rows = await pool().fetch("SELECT code, unlocked_at FROM user_secrets WHERE user_id = $1", user_id)
    badges = await pool().fetch("SELECT event, year, earned_at FROM event_badges WHERE user_id = $1 AND earned_at IS NOT NULL ORDER BY earned_at", user_id)
    return {
        "when": {r["code"]: r["unlocked_at"].astimezone(BRT).date().isoformat() for r in rows},
        "selos": [{"event": r["event"], "year": r["year"], "at": r["earned_at"].astimezone(BRT).date().isoformat()} for r in badges],
    }


def _hunt_cards(found: list[str], first: set[str]) -> list[dict]:
    """Uma por data. O que está escondido só aparece depois de achar."""
    from .routes.eventos_servidor import today_br

    today = today_br()
    live = cacadas.live_on(today)
    out = []
    for h, x in cacadas.HUNTS.items():
        # evento que não volta mais e a pessoa não ganhou: não fica lembrando do que ela perdeu
        if h not in found and cacadas.is_over(h, today):
            continue
        row: dict[str, Any] = {"id": h, "date": x.date, "live": h in live, "unlocked": h in found}
        if h in cacadas.ONCE:
            row["year"] = cacadas.ONCE[h][0]
        if h in found:
            r = cacadas.reward_of(h)
            row["card"] = {
                "code": f"{cacadas.PREFIX}{h}", "name": x.title, "group": "cacada", "how": f"{x.how}.", "reward": r, "label": REWARDS[r],
                "rewards": [{"reward": q, "label": REWARDS[q], "rarity": rarity_of(q)} for q in cacadas.rewards_of(h)], "rarity": rarity_of(r), "unlocked": True, "first": h in first,
            }
        out.append(row)
    return out


def _card(code: str, entry: tuple[tuple[str, ...], str, str]) -> dict:
    rewards, name, how = entry
    return {
        "code": code,
        "name": name,
        "group": GROUP_OF_SECRET.get(code, "jogos") if code in SECRETS else "especial",
        "how": how,
        "reward": rewards[0],
        "label": REWARDS[rewards[0]],
        "rewards": [{"reward": r, "label": REWARDS[r], "rarity": rarity_of(r)} for r in rewards],
        "rarity": max((rarity_of(r) for r in rewards), key=RARITY_ORDER.index),
        "unlocked": True,
    }


def secret_rewards(codes: list[str]) -> list[str]:
    return [r for c in codes if c in SECRETS for r in SECRETS[c][0]]


def special_rewards(codes: list[str]) -> list[str]:
    return [r for c in codes if c in SPECIALS for r in SPECIALS[c][0]]


def specials_from(created_at: Any) -> list[str]:
    """Especiais que a conta tem pela data de criação."""
    if isinstance(created_at, datetime):
        when = created_at if created_at.tzinfo else created_at.replace(tzinfo=timezone.utc)
        if when < PIONEER_UNTIL:
            return ["pioneiro"]
    return []


async def specials_of(user_id: int) -> list[str]:
    return specials_from(await pool().fetchval("SELECT created_at FROM users WHERE id = $1", user_id))


async def secrets_of(user_id: int) -> list[str]:
    rows = await pool().fetch("SELECT code FROM user_secrets WHERE user_id = $1", user_id)
    return [r["code"] for r in rows if r["code"] in SECRETS]


async def hunts_of(user_id: int) -> list[str]:
    rows = await pool().fetch("SELECT code FROM user_secrets WHERE user_id = $1 AND starts_with(code, $2)", user_id, cacadas.PREFIX)
    return cacadas.found_in(r["code"] for r in rows)


async def unlocked_for(user_id: int) -> list[str]:
    """Tudo que a pessoa pode usar: trilhas + secretas + especiais + caçadas."""
    base = unlocked_from(await values_of(user_id)) + secret_rewards(await secrets_of(user_id)) + special_rewards(await specials_of(user_id))
    return base + [r for h in await hunts_of(user_id) for r in cacadas.rewards_of(h)]


_known_secrets: set[tuple[int, str]] = set()


async def unlock_secret(user_id: int, code: str) -> bool:
    if code not in SECRETS or (user_id, code) in _known_secrets:
        return False
    new = await pool().fetchval(
        "INSERT INTO user_secrets (user_id, code) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING code", user_id, code
    )
    _known_secrets.add((user_id, code))
    if new:
        rewards, name, how = SECRETS[code]
        await hub.send([user_id], "conquista", {**unlock_event(rewards, name=name, how=how, secret=True), "code": code})
    return bool(new)


_ADD_COUNTER = """INSERT INTO user_counters (user_id, key, n) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, key) DO UPDATE SET n = user_counters.n + EXCLUDED.n RETURNING n"""


async def _after_bump(user_id: int, key: str, n: int, total: int) -> None:
    """Depois que o contador foi gravado: libera a secreta ligada a ele e avisa a etapa nova da trilha."""
    rule = COUNTERS.get(key)
    if rule and total >= rule[0]:
        await unlock_secret(user_id, rule[1])
    # trilha que anda por contador (partidas vencidas): avisa na hora que passa de etapa
    track = next((t for t in TRACKS if t["id"] == key), None)
    if track:
        fresh = [r for at, r in track["steps"] if total - n < at <= total]
        await announce(user_id, fresh)


async def bump(user_id: int, key: str, n: int = 1) -> int:
    """Soma num contador (jogos) e libera a secreta ligada a ele quando chega lá."""
    total = int(await pool().fetchval(_ADD_COUNTER, user_id, key, n) or 0)
    await _after_bump(user_id, key, n, total)
    return total


async def record_win(server_id: int | None, user_id: int, game: str = "") -> None:
    """Uma vitória de minijogo: ranking do mês, total de vitórias e vitórias daquele jogo.

    Os três contadores andam juntos numa transação, então nunca ficam um à frente do outro;
    os avisos (secreta, etapa da trilha) só saem depois que tudo foi gravado.
    """
    keys = ["wins"] + ([f"win:{game}"] if game else [])
    async with pool().acquire() as con, con.transaction():
        if server_id:
            await con.execute(
                """INSERT INTO stats_monthly (server_id, user_id, month, games_won) VALUES ($1, $2, $3, 1)
                   ON CONFLICT (server_id, user_id, month) DO UPDATE SET games_won = stats_monthly.games_won + 1""",
                server_id, user_id, month_of(),
            )
        totals = [(k, int(await con.fetchval(_ADD_COUNTER, user_id, k, 1) or 0)) for k in keys]
    for k, total in totals:
        await _after_bump(user_id, k, 1, total)
    # Eclético: a primeira vitória num jogo novo pode completar os 8 jogos diferentes
    if game and dict(totals).get(f"win:{game}") == 1:
        kinds = await pool().fetchval("SELECT count(*) FROM user_counters WHERE user_id = $1 AND key LIKE 'win:%' AND n > 0", user_id)
        if int(kinds or 0) >= GAMES_FOR_ECLETICO:
            await unlock_secret(user_id, "ecletico")


async def sync_fantasy(user_ids: list[int]) -> None:
    """Secretas do Fantasy, tiradas das rodadas já pontuadas: mito 3 vezes e campeão de uma temporada."""
    if not user_ids:
        return
    rows = await pool().fetch(
        """
        SELECT u.id,
               EXISTS (SELECT 1 FROM fantasy_champions c WHERE c.user_id = u.id) AS champ,
               (SELECT count(*) FROM fantasy_lineups l
                 WHERE l.user_id = u.id AND l.points IS NOT NULL
                   AND l.points >= (SELECT max(o.points) FROM fantasy_lineups o
                                     WHERE (o.server_id, o.comp, o.season, o.round) = (l.server_id, l.comp, l.season, l.round))
                   AND (SELECT count(*) FROM fantasy_lineups o
                         WHERE (o.server_id, o.comp, o.season, o.round) = (l.server_id, l.comp, l.season, l.round)
                           AND o.points IS NOT NULL) >= 2) AS mitos
        FROM unnest($1::bigint[]) AS u(id)
        """,
        list(set(user_ids)),
    )
    for r in rows:
        if r["champ"]:
            await unlock_secret(r["id"], "campeao")
        if int(r["mitos"] or 0) >= MITO_TIMES:
            await unlock_secret(r["id"], "mito")


def month_of(ts: float | None = None) -> str:
    t = time.gmtime((ts or time.time()) + BRT_OFFSET)
    return f"{t.tm_year:04d}-{t.tm_mon:02d}"


# ------------------------------------------------------------------ contagem
def credits(voice: dict[int, dict[int, dict]], seconds: float) -> dict[int, list[float]]:
    """Quanto somar para cada pessoa agora: [call, transmitindo, assistindo]."""
    out: dict[int, list[float]] = {}
    for members in voice.values():
        if len(members) < 2:
            continue
        streamers = {uid for uid, st in members.items() if st.get("stream")}
        for uid in members:
            c = out.setdefault(uid, [0.0, 0.0, 0.0])
            c[0] += seconds
            if uid in streamers:
                c[1] += seconds
            if streamers - {uid}:
                c[2] += seconds
    return out


async def add_time(per_user: dict[int, list[float]]) -> list[tuple[int, list[str]]]:
    """Soma no banco e devolve quem liberou enfeite novo agora."""
    news: list[tuple[int, list[str]]] = []
    for uid, (c, s, w) in per_user.items():
        row = await pool().fetchrow(
            """INSERT INTO user_stats (user_id, call_seconds, share_seconds, watch_seconds) VALUES ($1, $2, $3, $4)
               ON CONFLICT (user_id) DO UPDATE SET call_seconds = user_stats.call_seconds + EXCLUDED.call_seconds,
                 share_seconds = user_stats.share_seconds + EXCLUDED.share_seconds,
                 watch_seconds = user_stats.watch_seconds + EXCLUDED.watch_seconds
               RETURNING call_seconds, share_seconds, watch_seconds""",
            uid, int(c), int(s), int(w),
        )
        if not row:
            continue
        after = {"call": row["call_seconds"] / 3600, "share": row["share_seconds"] / 3600, "watch": row["watch_seconds"] / 3600}
        before = {"call": (row["call_seconds"] - int(c)) / 3600, "share": (row["share_seconds"] - int(s)) / 3600, "watch": (row["watch_seconds"] - int(w)) / 3600}
        fresh = [r for r in unlocked_from(after) if r not in unlocked_from(before)]
        if fresh:
            news.append((uid, fresh))
    return news


def unlock_event(rewards: tuple[str, ...] | list[str], *, name: str = "", how: str = "", secret: bool = False) -> dict:
    """O que o app recebe ao liberar: dá para mostrar a carta da conquista, com raridade e o que veio junto."""
    items = [{"reward": r, "label": REWARDS.get(r, r), "rarity": rarity_of(r)} for r in rewards]
    top = max((i["rarity"] for i in items), key=RARITY_ORDER.index) if items else "comum"
    title = name or (items[0]["label"] if items else "")
    return {"reward": items[0]["reward"] if items else "", "label": title, "name": title, "how": how, "secret": secret, "rarity": top, "rewards": items}


async def announce(user_id: int, rewards: list[str]) -> None:
    """Uma carta só, mesmo que a etapa libere mais de um enfeite (ex.: 3 servidores = placa + moldura)."""
    if rewards:
        await hub.send([user_id], "conquista", unlock_event(rewards))


async def server_created(user_id: int) -> None:
    """Chamado ao criar servidor: a placa Fundador chega na hora."""
    n = await pool().fetchval("SELECT count(*) FROM servers WHERE owner_id = $1", user_id)
    fresh = [r for at, r in TRACKS[3]["steps"] if n == at]
    if fresh:
        await announce(user_id, fresh)


async def stats_loop() -> None:
    last = time.monotonic()
    while True:
        await asyncio.sleep(TICK)
        now = time.monotonic()
        step, last = min(now - last, MAX_STEP), now
        try:
            for uid, fresh in await add_time(credits(hub.voice, step)):
                await announce(uid, fresh)
        except Exception as e:  # noqa: BLE001
            log.warning("conquistas: não deu para somar o tempo (%s)", type(e).__name__)
        try:
            await add_hours(step)
        except Exception as e:  # noqa: BLE001
            log.warning("conquistas: não deu para somar o painel (%s)", type(e).__name__)
        try:
            from . import selos  # noqa: PLC0415
            from .routes.eventos_servidor import today_br  # noqa: PLC0415

            await selos.tick(step, today_br())
        except Exception as e:  # noqa: BLE001
            log.warning("selos: não deu para somar o tempo (%s)", type(e).__name__)
        try:
            await add_month(step)
            now = time.time()
            for uid, code in night_and_marathon(hub.voice, now):
                await unlock_secret(uid, code)
                if code == "coruja":
                    await count_night(uid, now)
        except Exception as e:  # noqa: BLE001
            log.warning("conquistas: não deu para somar o mês (%s)", type(e).__name__)


async def count_night(user_id: int, now: float) -> None:
    """Uma noite de madrugada em call (uma marca por dia de Brasília); 5 noites diferentes dão o Notívago."""
    day = time.strftime("%Y%m%d", time.gmtime(now + BRT_OFFSET))
    await pool().execute(
        "INSERT INTO user_counters (user_id, key, n) VALUES ($1, $2, 1) ON CONFLICT DO NOTHING", user_id, f"noite:{day}"
    )
    nights = await pool().fetchval("SELECT count(*) FROM user_counters WHERE user_id = $1 AND key LIKE 'noite:%'", user_id)
    if int(nights or 0) >= NIGHTS_FOR_NOTIVAGO:
        await unlock_secret(user_id, "notivago")


async def badge_of(user_id: int, code: str) -> str:
    """O selo que vai para users.secret_badge: só uma secreta que a pessoa já achou ("" tira)."""
    code = (code or "").strip()
    if not code:
        return ""
    if code.startswith(cacadas.PREFIX):
        hunt = code[len(cacadas.PREFIX):]
        first = await pool().fetchval(
            "SELECT min(unlocked_at) FROM user_secrets WHERE user_id = $1 AND starts_with(code, $2)", user_id, f"{code}-"
        ) if hunt in cacadas.HUNTS else None
        if first is None:
            raise err(400, "Você ainda não achou esse item.")
        return json.dumps({"code": code, "name": cacadas.HUNTS[hunt].title, "at": first.date().isoformat()})
    when = await pool().fetchval("SELECT unlocked_at FROM user_secrets WHERE user_id = $1 AND code = $2", user_id, code)
    if code not in SECRETS or when is None:
        raise err(400, "Você ainda não achou essa conquista secreta.")
    return json.dumps({"code": code, "name": SECRETS[code][1], "at": when.date().isoformat()})


SHOWCASE_MAX = 3
# placa -> código em user_secrets (as das trilhas e as especiais não têm data guardada)
_SECRET_OF_PLATE = {r[len("plate:"):]: code for code, (rewards, _, _) in SECRETS.items() for r in rewards if r.startswith("plate:")}
_HUNT_OF_PLATE = {cacadas.reward_of(h)[len("plate:"):]: h for h in cacadas.HUNTS}


async def showcase_of(user_id: int, picked: list[tuple[str, str]], unlocked: list[str]) -> str:
    """O texto de users.showcase: até 3 em cada lugar ("destaque", "placa" escrita, "selo" ao lado do nome), sem repetir no mesmo.
    O site só usa uma placa e um selo; quem guardou mais que isso antes continua com o que tinha."""
    plates = [p for p, _ in picked]
    per_mode = Counter(m for _, m in picked)
    if len(set(picked)) != len(picked) or any(n > SHOWCASE_MAX for n in per_mode.values()):
        raise err(400, f"Escolha até {SHOWCASE_MAX} conquistas diferentes.")
    if any(f"plate:{p}" not in unlocked for p in plates):
        raise err(400, "Essa conquista ainda não foi liberada.")
    when = {r["code"]: r["unlocked_at"].date().isoformat() for r in await pool().fetch("SELECT code, unlocked_at FROM user_secrets WHERE user_id = $1", user_id)}
    first = await first_finds(user_id) if any(p in _HUNT_OF_PLATE for p in plates) else set()
    out: list[dict[str, Any]] = []
    for plate, mode in picked:
        item: dict[str, Any] = {"plate": plate, "mode": mode}
        hunt = _HUNT_OF_PLATE.get(plate)
        dates = [d for c, d in when.items() if (c.rsplit("-", 1)[0] == f"{cacadas.PREFIX}{hunt}" if hunt else c == _SECRET_OF_PLATE.get(plate))]
        if dates:
            item["at"] = min(dates)
        if hunt in first:
            item["first"] = True
        out.append(item)
    return json.dumps(out)


async def first_finds(user_id: int) -> set[str]:
    """Caçadas em que a pessoa foi a primeira do app a achar, em algum ano. Todo mundo que acha ganha; só ela tem o destaque."""
    rows = await pool().fetch(
        """SELECT code FROM (
               SELECT DISTINCT ON (code) code, user_id FROM user_secrets
               WHERE code IN (SELECT code FROM user_secrets WHERE user_id = $1 AND starts_with(code, $2))
               ORDER BY code, unlocked_at, user_id
           ) f WHERE user_id = $1""",
        user_id, cacadas.PREFIX,
    )
    return set(cacadas.found_in(r["code"] for r in rows))


def night_and_marathon(voice: dict[int, dict[int, dict]], now: float) -> list[tuple[int, str]]:
    """Quem ganha Coruja (call com mais gente entre 3h e 5h de Brasília) e Maratonista (6 h seguidas)."""
    hour = time.gmtime(now + BRT_OFFSET).tm_hour
    out: list[tuple[int, str]] = []
    for members in voice.values():
        if len(members) < 2:
            continue
        for uid, st in members.items():
            if 3 <= hour < 5:
                out.append((uid, "coruja"))
            since = st.get("since")
            if isinstance(since, (int, float)) and now * 1000 - since >= 6 * 3600 * 1000:
                out.append((uid, "maratona"))
    return out


_server_of_channel: dict[int, tuple[int | None, bool, float]] = {}
CHANNEL_CACHE_SECONDS = 300


async def _public_server_of(cid: int) -> int | None:
    """Servidor da call, mas só se ela for aberta a todos (call com cargo na visão não entra na retrospectiva)."""
    now = time.monotonic()
    hit = _server_of_channel.get(cid)
    if not hit or now - hit[2] > CHANNEL_CACHE_SECONDS:
        row = await pool().fetchrow("SELECT server_id, cardinality(view_roles) = 0 AS open FROM channels WHERE id = $1", cid)
        hit = (row["server_id"] if row else None, bool(row and row["open"]), now)
        _server_of_channel[cid] = hit
    return hit[0] if hit[1] else None


def forget_channels(*, cid: int | None = None, server_id: int | None = None) -> None:
    """Permissão de canal mudou (ou canal/cargo saiu): a próxima conta relê do banco, sem esperar o cache vencer."""
    for c, hit in list(_server_of_channel.items()):
        if c == cid or (server_id is not None and hit[0] == server_id):
            _server_of_channel.pop(c, None)


async def add_month(seconds: float) -> None:
    """Os mesmos minutos, separados por servidor e mês: base da retrospectiva (só calls abertas a todos)."""
    month = month_of()
    for cid in [c for c in _server_of_channel if c not in hub.voice]:
        _server_of_channel.pop(cid, None)
    for cid, members in list(hub.voice.items()):
        server_id = await _public_server_of(cid)
        if not server_id:
            continue
        for uid, (c, sh, w) in credits({cid: members}, seconds).items():
            await pool().execute(
                """INSERT INTO stats_monthly (server_id, user_id, month, call_seconds, share_seconds, watch_seconds)
                   VALUES ($1, $2, $3, $4, $5, $6)
                   ON CONFLICT (server_id, user_id, month) DO UPDATE SET
                     call_seconds = stats_monthly.call_seconds + EXCLUDED.call_seconds,
                     share_seconds = stats_monthly.share_seconds + EXCLUDED.share_seconds,
                     watch_seconds = stats_monthly.watch_seconds + EXCLUDED.watch_seconds""",
                server_id, uid, month, int(c), int(sh), int(w),
            )


_any_server_of: dict[int, tuple[int | None, float]] = {}


async def add_hours(seconds: float) -> None:
    """Painel do admin: tempo de cada call (com 2+ pessoas) somado na hora cheia, inclusive calls privadas."""
    now = time.monotonic()
    for cid, members in list(hub.voice.items()):
        n = len(members)
        if n < 2:
            continue
        hit = _any_server_of.get(cid)
        if not hit or now - hit[1] > CHANNEL_CACHE_SECONDS:
            hit = (await pool().fetchval("SELECT server_id FROM channels WHERE id = $1", cid), now)
            _any_server_of[cid] = hit
        if not hit[0]:
            continue
        s = int(seconds)
        await pool().execute(
            """INSERT INTO call_hours (server_id, channel_id, hour, occupied_seconds, person_seconds, peak)
               VALUES ($1, $2, date_trunc('hour', now()), $3, $4, $5)
               ON CONFLICT (server_id, channel_id, hour) DO UPDATE SET
                 occupied_seconds = call_hours.occupied_seconds + EXCLUDED.occupied_seconds,
                 person_seconds = call_hours.person_seconds + EXCLUDED.person_seconds,
                 peak = GREATEST(call_hours.peak, EXCLUDED.peak)""",
            hit[0], cid, s, s * n, n,
        )
