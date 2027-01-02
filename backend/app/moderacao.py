"""Moderação do servidor, como no Discord: registro de auditoria, banimentos, castigo, nível de verificação e AutoMod.

Dono e admins não passam pelo AutoMod nem pelo nível de verificação (como no Discord, quem gerencia o servidor fica de fora).
O AutoMod olha só mensagens de canais de servidor (conversa direta não tem moderação).
"""

from __future__ import annotations

import json
import logging
import re
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Any

from .core import err, new_id, pool, sid

log = logging.getLogger("moderacao")

# ------------------------------------------------------------------ registro de auditoria
ACTIONS: dict[str, str] = {
    "server_update": "Mudou o servidor",
    "channel_create": "Criou canal",
    "channel_update": "Mudou canal",
    "channel_delete": "Apagou canal",
    "category_create": "Criou categoria",
    "category_update": "Renomeou categoria",
    "category_delete": "Apagou categoria",
    "channel_layout": "Reorganizou os canais",
    "guide_update": "Mexeu no guia do servidor",
    "role_create": "Criou cargo",
    "role_update": "Mudou cargo",
    "role_delete": "Apagou cargo",
    "member_roles": "Mudou os cargos de alguém",
    "member_update": "Mudou um membro",
    "member_kick": "Expulsou",
    "member_ban": "Baniu",
    "member_unban": "Revogou banimento",
    "member_timeout": "Pôs de castigo",
    "member_untimeout": "Tirou do castigo",
    "invite_create": "Criou convite",
    "invite_delete": "Apagou convite",
    "emoji_create": "Adicionou emoji",
    "emoji_delete": "Apagou emoji",
    "sound_create": "Adicionou som",
    "sound_delete": "Apagou som",
    "automod_block": "AutoMod bloqueou",
    "moderation_update": "Mudou a moderação",
    "access_update": "Mudou o acesso",
    "request_approve": "Aprovou pedido de entrada",
    "request_deny": "Recusou pedido de entrada",
}


async def audit(server_id: int | None, actor_id: int | None, action: str, target: str = "", detail: str = "") -> None:
    """Guarda uma linha no registro. Nunca derruba a ação que está sendo registrada."""
    if not server_id:
        return
    try:
        await pool().execute(
            "INSERT INTO audit_log (id, server_id, actor_id, action, target, detail) VALUES ($1, $2, $3, $4, $5, $6)",
            new_id(), server_id, actor_id, action, target[:120], detail[:300],
        )
    except Exception:  # noqa: BLE001
        pass


# ------------------------------------------------------------------ nível de verificação
LEVELS: dict[str, tuple[str, str]] = {
    "nenhum": ("Nenhum", "Sem restrições."),
    "baixo": ("Baixo", "A conta precisa existir há mais de 5 minutos."),
    "medio": ("Médio", "A pessoa precisa estar no servidor há mais de 10 minutos."),
    "alto": ("Alto", "Conta com mais de 1 semana e no servidor há mais de 10 minutos."),
}


def verification_wait(level: str, account_created: datetime, joined: datetime, now: datetime) -> str:
    """Vazio = pode falar. Senão, o motivo (com quanto falta)."""

    def left(until: datetime) -> str:
        m = max(1, int((until - now).total_seconds() // 60) + 1)
        return f"{m} min" if m < 120 else f"{m // 60} h" if m < 48 * 60 else f"{m // 1440} dias"

    need_account = {"baixo": timedelta(minutes=5), "alto": timedelta(days=7)}.get(level)
    need_member = timedelta(minutes=10) if level in ("medio", "alto") else None
    if need_account and now - account_created < need_account:
        return f"Este servidor pede contas mais antigas para conversar. Falta {left(account_created + need_account)}."
    if need_member and now - joined < need_member:
        return f"Quem acabou de entrar espera um pouco antes de conversar aqui. Falta {left(joined + need_member)}."
    return ""


# ------------------------------------------------------------------ AutoMod
TIMEOUTS = (1, 5, 10, 60, 1440, 10080)  # minutos que dá para escolher de castigo
DEFAULT_AUTOMOD: dict[str, Any] = {
    "mentions": {"on": False, "limit": 5, "alert": True, "timeout": False},
    "spam": {"on": False, "alert": True, "timeout": False},
    "words": {"on": False, "list": [], "alert": True, "timeout": False},
    "links": {"on": False, "allow": [], "alert": False, "timeout": False},
    "alert_channel": None,
    "timeout_minutes": 10,
}
RULE_NAMES = {"mentions": "spam de menções", "spam": "spam", "words": "palavra bloqueada", "links": "link"}
MENTION_RE = re.compile(r"<@[!&]?\d+>|@(?:everyone|here|todos)\b|@[a-z0-9_.]{2,32}", re.I)
LINK_RE = re.compile(r"\b(?:https?://|www\.)([^\s/]+)|\b((?:discord\.gg|discord\.com/invite)/\S+)", re.I)


def clean_automod(raw: Any) -> dict[str, Any]:
    """Junta o que veio com o padrão e corta tudo que não faz sentido (lista de palavras, limites, canal)."""
    data = raw if isinstance(raw, dict) else {}
    out = json.loads(json.dumps(DEFAULT_AUTOMOD))
    for key in ("mentions", "spam", "words", "links"):
        rule = data.get(key) if isinstance(data.get(key), dict) else {}
        for flag in ("on", "alert", "timeout"):
            if flag in rule:
                out[key][flag] = bool(rule[flag])
    lim = data.get("mentions", {}).get("limit") if isinstance(data.get("mentions"), dict) else None
    if isinstance(lim, int):
        out["mentions"]["limit"] = max(2, min(50, lim))
    words = data.get("words", {}).get("list") if isinstance(data.get("words"), dict) else None
    if isinstance(words, list):
        seen: list[str] = []
        for w in words:
            w = str(w).strip().lower()[:40]
            if w and w not in seen:
                seen.append(w)
        out["words"]["list"] = seen[:200]
    allow = data.get("links", {}).get("allow") if isinstance(data.get("links"), dict) else None
    if isinstance(allow, list):
        out["links"]["allow"] = [str(d).strip().lower().removeprefix("www.")[:80] for d in allow if str(d).strip()][:50]
    ch = data.get("alert_channel")
    out["alert_channel"] = str(ch) if isinstance(ch, (str, int)) and str(ch).isdigit() else None
    mins = data.get("timeout_minutes")
    out["timeout_minutes"] = mins if mins in TIMEOUTS else 10
    return out


def _fold(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(c))


def word_hit(content: str, words: list[str]) -> str | None:
    """A palavra da lista que aparece na mensagem (inteira; "palavra*" pega o começo). Sem acento e sem maiúscula."""
    text = _fold(content)
    for w in words:
        base = _fold(w)
        prefix = base.endswith("*")
        base = base.rstrip("*")
        if not base:
            continue
        pat = rf"(?<!\w){re.escape(base)}" + ("" if prefix else r"(?!\w)")
        if re.search(pat, text):
            return w
    return None


def link_hit(content: str, allow: list[str]) -> str | None:
    for m in LINK_RE.finditer(content):
        if m.group(2):
            return m.group(2)
        host = m.group(1).lower().removeprefix("www.").split(":")[0]
        if not any(host == d or host.endswith("." + d) for d in allow):
            return host
    return None


class SpamWatch:
    """Muitas mensagens em poucos segundos, ou a mesma mensagem várias vezes seguidas."""

    def __init__(self) -> None:
        self.recent: dict[tuple[int, int], list[tuple[float, str]]] = {}

    def hit(self, server_id: int, user_id: int, content: str, now: float | None = None) -> bool:
        now = now or time.monotonic()
        key = (server_id, user_id)
        items = [(t, c) for t, c in self.recent.get(key, []) if now - t < 60]
        items.append((now, content.strip().lower()))
        self.recent[key] = items[-20:]
        fast = sum(1 for t, _ in items if now - t < 5) > 5
        same = bool(content.strip()) and sum(1 for t, c in items if c == content.strip().lower() and now - t < 30) >= 3
        return fast or same


spam = SpamWatch()


def automod_verdict(cfg: dict[str, Any], server_id: int, user_id: int, content: str, *, count: bool = True) -> tuple[str, str] | None:
    """(regra, o que pegou) se a mensagem deve ser bloqueada."""
    if cfg["mentions"]["on"] and len(MENTION_RE.findall(content)) > cfg["mentions"]["limit"]:
        return "mentions", f"{len(MENTION_RE.findall(content))} menções"
    if cfg["words"]["on"]:
        w = word_hit(content, cfg["words"]["list"])
        if w:
            return "words", w
    if cfg["links"]["on"]:
        h = link_hit(content, cfg["links"]["allow"])
        if h:
            return "links", h
    if count and cfg["spam"]["on"] and spam.hit(server_id, user_id, content):
        return "spam", "mensagens repetidas ou rápidas demais"
    return None


async def timeout_member(server_id: int, user_id: int, minutes: int | None) -> datetime | None:
    until = datetime.now(timezone.utc) + timedelta(minutes=minutes) if minutes else None
    await pool().execute("UPDATE members SET timeout_until = $3 WHERE server_id = $1 AND user_id = $2", server_id, user_id, until)
    return until


def timeout_text(until: datetime, now: datetime) -> str:
    m = max(1, int((until - now).total_seconds() // 60) + 1)
    left = f"{m} min" if m < 120 else f"{m // 60} h" if m < 48 * 60 else f"{m // 1440} dias"
    return f"Você está de castigo neste servidor. Pode voltar a escrever em {left}."


SLOW_CHOICES = (0, 5, 10, 15, 30, 60, 120, 300, 600)
# quando cada um pode escrever de novo em cada canal com modo lento. Só em memória: reiniciou o servidor, todo mundo começa livre
_slow_until: dict[tuple[int, int], float] = {}


async def slow_gate(ch: dict, user_id: int) -> float | None:
    """Modo lento: uma mensagem por vez, com espera. Chamar por último, logo antes de gravar (conta a partir daqui).
    Devolve a vez gasta, para `slow_free` se a mensagem não sair."""
    left, turn = await slow_take(ch, user_id)
    if left > 0:
        raise err(429, f"Modo lento: espere {int(left) + 1} s para mandar outra.")
    return turn


async def slow_take(ch: dict, user_id: int) -> tuple[float, float | None]:
    """Gasta a vez da pessoa e devolve (0, a vez). Se ainda não é a vez dela, não gasta nada: (segundos que faltam, None).
    Quem não espera também não gasta: (0, None)."""
    wait = int(ch.get("slow_seconds") or 0)
    if not wait or ch.get("server_id") is None:
        return 0, None
    from .perms import member  # noqa: PLC0415  (evita ciclo)

    who = await member(int(ch["server_id"]), user_id)
    if who and (who.can("fixar") or who.can("moderar_voz")):  # dono, admins e quem modera não esperam
        return 0, None
    now = time.monotonic()
    key = (int(ch["id"]), user_id)
    # sem await daqui para baixo: duas mensagens ao mesmo tempo não passam juntas. O tempo escolhido agora vale para quem já esperava
    left = min(_slow_until.get(key, 0.0) - now, wait)
    if left > 0:
        return left, None
    if len(_slow_until) > 5000:
        for k in [k for k, t in _slow_until.items() if t <= now]:
            del _slow_until[k]
    _slow_until[key] = now + wait
    return 0, now + wait


def slow_free(ch: dict, user_id: int, turn: float | None) -> None:
    """Devolve a vez que este envio gastou (e só ela): a mensagem acabou não saindo."""
    key = (int(ch["id"]), user_id)
    if turn is not None and _slow_until.get(key) == turn:
        del _slow_until[key]


async def check_text(ch: dict, user_id: int, content: str) -> None:
    """Texto que não entra como mensagem nova (edição, votação, agendada): as mesmas regras, mais o filtro do bot.
    Não conta para a regra de spam."""
    await check_send(ch, user_id, content, count=False)
    await check_filter(ch, content)


async def check_filter(ch: dict, content: str) -> None:
    """O filtro de palavras do bot, antes de gravar."""
    if ch.get("server_id") is not None and content:
        from .routes.bots import filter_warning  # noqa: PLC0415  (evita ciclo)

        warning = await filter_warning(ch, content)
        if warning is not None:
            raise err(403, warning or "O filtro deste servidor bloqueou o texto.")


async def check_send(ch: dict, user_id: int, content: str, *, count: bool = True) -> None:
    """Antes de gravar uma mensagem num canal de servidor: castigo, nível de verificação e AutoMod."""
    server_id = ch.get("server_id")
    if server_id is None:
        return
    server_id = int(server_id)
    row = await pool().fetchrow(
        """SELECT m.role, m.joined_at, m.timeout_until, u.created_at, u.display_name, s.verification, s.automod
           FROM members m JOIN users u ON u.id = m.user_id JOIN servers s ON s.id = m.server_id
           WHERE m.server_id = $1 AND m.user_id = $2""",
        server_id, user_id,
    )
    if not row or row["role"] in ("owner", "admin"):
        return
    now = datetime.now(timezone.utc)
    if row["timeout_until"] and row["timeout_until"] > now:
        raise err(403, timeout_text(row["timeout_until"], now))
    wait = verification_wait(row["verification"], row["created_at"], row["joined_at"], now)
    if wait:
        raise err(403, wait)
    raw = row["automod"]
    cfg = clean_automod(json.loads(raw) if isinstance(raw, str) else raw)
    found = automod_verdict(cfg, server_id, user_id, content, count=count)
    if not found:
        return
    rule, what = found
    # o que foi bloqueado e onde fica só na auditoria: dono e admins leem, e eles já veem todos os canais
    quote = " ".join(content.split())
    quote = quote if len(quote) <= 160 else quote[:160] + "…"
    await audit(server_id, None, "automod_block", row["display_name"], f"{RULE_NAMES[rule]}: {what[:60]} · #{ch.get('name') or 'canal'} · “{quote}”")
    if cfg[rule]["timeout"]:
        await timeout_member(server_id, user_id, cfg["timeout_minutes"])
        await audit(server_id, None, "member_timeout", row["display_name"], f"{cfg['timeout_minutes']} min pelo AutoMod")
    if cfg[rule]["alert"] and cfg["alert_channel"]:
        alert = int(cfg["alert_channel"])
        if await pool().fetchval("SELECT 1 FROM channels WHERE id = $1 AND server_id = $2 AND type = 'text'", alert, server_id):
            from .routes.messages import post_webhook_message  # noqa: PLC0415  (evita ciclo)

            try:
                # genérico de propósito: o canal de alertas pode ser aberto a mais gente depois, e o histórico vai junto
                await post_webhook_message(
                    alert, 0, "AutoMod",
                    f"🛡️ Bloqueei uma mensagem de **{row['display_name']}** ({RULE_NAMES[rule]}). Os detalhes estão no registro de auditoria.",
                )
            except Exception as e:  # noqa: BLE001 — sem o alerta, a mensagem continua bloqueada
                log.warning("alerta do AutoMod não saiu (%s)", type(e).__name__)
    raise err(403, f"O AutoMod deste servidor bloqueou a mensagem ({RULE_NAMES[rule]}).")
