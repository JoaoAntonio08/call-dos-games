"""Contas: cadastro com e-mail e senha, login com Google, recuperação de senha."""

from __future__ import annotations

import asyncio
import logging
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from html import escape

import asyncpg
import httpx
from fastapi import APIRouter, BackgroundTasks, Request, Response
from google.auth.exceptions import GoogleAuthError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from pydantic import BaseModel, Field

from ..core import (
    SESSION_DAYS, Auth, CurrentUser, check_password, create_session, err, fetch_user, hash_password, new_id, parse_id,
    pool, random_token, settings, sha256, sid, user_out,
)

router = APIRouter(prefix="/auth")
log = logging.getLogger("cdg.auth")

# senha de mentira: conta que não existe leva o mesmo tempo que senha errada
_NO_ACCOUNT_HASH = hash_password(random_token())

USERNAME_RE = re.compile(r"^[a-z0-9_.]{2,32}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def clean_username(s: str) -> str:
    return s.strip().lower().lstrip("@")


def validate_username(u: str) -> str:
    u = clean_username(u)
    if not USERNAME_RE.match(u):
        raise err(400, "Nome de usuário: 2 a 32 caracteres, só letras minúsculas, números, ponto e _.")
    return u


def validate_password(pw: str) -> None:
    if len(pw) < 8:
        raise err(400, "A senha precisa ter pelo menos 8 caracteres.")
    if len(pw) > 200:
        raise err(400, "Senha longa demais.")


def slugify_name(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9_.]+", "", s)
    return s[:24] or "pessoa"


async def unique_username(base: str) -> str:
    base = slugify_name(base)
    if len(base) < 2:
        base = "pessoa"
    candidate = base
    n = 1
    while await pool().fetchval("SELECT 1 FROM users WHERE lower(username) = $1", candidate):
        n += 1
        candidate = f"{base}{n}"
    return candidate


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        "cdg_session",
        token,
        max_age=60 * 86400,
        secure=settings.public_url.startswith("https://"),
        httponly=True,
        samesite="lax",
        path="/",
    )


async def session_payload(user_id: int, request: Request, response: Response) -> dict:
    token = await create_session(user_id, request.headers.get("user-agent", ""))
    set_session_cookie(response, token)
    user = await fetch_user(user_id)
    assert user
    return {"token": token, "user": user_out(user)}


@router.get("/config")
async def auth_config() -> dict:
    return {"google_client_id": settings.google_client_id or None, "email_enabled": bool(settings.resend_key and settings.email_from)}


class RegisterIn(BaseModel):
    email: str
    username: str
    display_name: str = ""
    password: str


@router.post("/register")
async def register(body: RegisterIn, request: Request, response: Response) -> dict:
    email = body.email.strip().lower()
    if not EMAIL_RE.match(email) or len(email) > 200:
        raise err(400, "E-mail inválido.")
    username = validate_username(body.username)
    validate_password(body.password)
    display = (body.display_name.strip() or username)[:32]
    uid = new_id()
    try:
        await pool().execute(
            "INSERT INTO users (id, username, display_name, email, password_hash) VALUES ($1,$2,$3,$4,$5)",
            uid, username, display, email, hash_password(body.password),
        )
    except asyncpg.UniqueViolationError as e:
        if "email" in str(e):
            raise err(409, "Já existe uma conta com esse e-mail.")
        raise err(409, "Esse nome de usuário já está em uso.")
    return await session_payload(uid, request, response)


class LoginIn(BaseModel):
    login: str  # e-mail ou usuário
    password: str


@router.post("/login")
async def login(body: LoginIn, request: Request, response: Response) -> dict:
    who = body.login.strip().lower().lstrip("@")
    row = await pool().fetchrow(
        "SELECT id, password_hash FROM users WHERE lower(email) = $1 OR lower(username) = $1", who
    )
    real = row["password_hash"] if row else None
    ok = check_password(real or _NO_ACCOUNT_HASH, body.password)
    if not row or not real or not ok:
        # a mesma resposta para todos os casos: não conta quem tem cadastro nem como a pessoa entra
        google = " Se você entra com o Google, use o botão do Google." if settings.google_client_id else ""
        raise err(401, f"Usuário ou senha incorretos.{google}")
    return await session_payload(row["id"], request, response)


class GoogleIn(BaseModel):
    credential: str = Field(min_length=100, max_length=8192)


def _verify_google_credential(credential: str) -> dict:
    """Valida assinatura, emissor, expiração e audience usando a biblioteca oficial."""
    try:
        info = google_id_token.verify_oauth2_token(
            credential,
            google_requests.Request(),
            settings.google_client_id,
        )
    except (GoogleAuthError, ValueError):
        raise err(401, "O Google não confirmou o login. Tente de novo.")
    if info.get("iss") not in ("accounts.google.com", "https://accounts.google.com") or not info.get("sub"):
        raise err(401, "Login do Google inválido para este site.")
    return info


async def verify_google_credential(credential: str) -> dict:
    # A verificação pode buscar/atualizar as chaves públicas; não bloqueie o event loop.
    return await asyncio.to_thread(_verify_google_credential, credential)


@router.post("/google")
async def google_login(body: GoogleIn, request: Request, response: Response) -> dict:
    if not settings.google_client_id:
        raise err(400, "Login com Google não está configurado neste servidor.")
    info = await verify_google_credential(body.credential)
    google_sub = info["sub"]
    email = (info.get("email") or "").lower()
    verified = info.get("email_verified") is True or str(info.get("email_verified")).lower() == "true"

    row = await pool().fetchrow("SELECT id FROM users WHERE google_sub = $1", google_sub)
    if row:
        return await session_payload(row["id"], request, response)
    if not email or not verified:
        raise err(401, "O Google não confirmou este e-mail.")

    # E-mail coincidente não prova posse de uma conta local. A vinculação explícita
    # exige sessão autenticada e a senha atual no endpoint abaixo.
    if await pool().fetchval("SELECT 1 FROM users WHERE lower(email) = $1", email):
        raise err(409, "Já existe uma conta com esse e-mail. Entre com a senha e vincule o Google nas configurações.")
    uid = new_id()
    display = (info.get("given_name") or info.get("name") or email.split("@")[0] or "Pessoa")[:32]
    username = await unique_username(email.split("@")[0] if email else display)
    await pool().execute(
        "INSERT INTO users (id, username, display_name, email, google_sub) VALUES ($1,$2,$3,$4,$5)",
        uid, username, display, email, google_sub,
    )
    out = await session_payload(uid, request, response)
    out["new_account"] = True
    return out


class GoogleLinkIn(GoogleIn):
    password: str = Field(min_length=1, max_length=200)


@router.post("/google/link")
async def link_google(body: GoogleLinkIn, me: Auth = CurrentUser) -> dict:
    if not settings.google_client_id:
        raise err(400, "Login com Google não está configurado neste servidor.")
    row = await pool().fetchrow("SELECT email, password_hash, google_sub FROM users WHERE id = $1", me.id)
    if not row or not row["password_hash"] or not check_password(row["password_hash"], body.password):
        raise err(401, "Senha atual incorreta.")
    if row["google_sub"]:
        raise err(409, "Esta conta já está ligada ao Google.")
    info = await verify_google_credential(body.credential)
    email = (info.get("email") or "").lower()
    verified = info.get("email_verified") is True or str(info.get("email_verified")).lower() == "true"
    if not verified or not row["email"] or email != row["email"].lower():
        raise err(409, "Use no Google o mesmo e-mail verificado desta conta.")
    if await pool().fetchval("SELECT 1 FROM users WHERE google_sub = $1", info["sub"]):
        raise err(409, "Esta identidade Google já pertence a outra conta.")
    await pool().execute("UPDATE users SET google_sub = $1 WHERE id = $2", info["sub"], me.id)
    return {"ok": True}


@router.post("/logout")
async def logout(response: Response, me: Auth = CurrentUser) -> dict:
    await pool().execute("DELETE FROM sessions WHERE id = $1", me.session_id)
    response.delete_cookie(
        "cdg_session", path="/", secure=settings.public_url.startswith("https://"), httponly=True, samesite="lax"
    )
    return {"ok": True}


async def send_email(to: str, subject: str, html: str) -> None:
    """Manda pela Resend. Roda depois da resposta: falhar não atrapalha o pedido, só fica no log (sem o endereço)."""
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {settings.resend_key}"},
                json={"from": settings.email_from, "to": [to], "subject": subject, "html": html},
            )
        if r.status_code >= 400:
            log.warning("e-mail recusado pela Resend: %s", r.status_code)
    except httpx.HTTPError as e:
        log.warning("e-mail não enviado: %s", type(e).__name__)


class ForgotIn(BaseModel):
    email: str


@router.post("/forgot")
async def forgot(body: ForgotIn, later: BackgroundTasks) -> dict:
    # tudo depois da resposta: nem o texto nem a demora contam se a conta existe
    later.add_task(send_reset_link, body.email.strip().lower())
    return {"ok": True}


async def send_reset_link(email: str) -> None:
    row = await pool().fetchrow("SELECT id, display_name FROM users WHERE lower(email) = $1", email)
    if row and settings.resend_key and settings.email_from:
        token = random_token()
        await pool().execute(
            "INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, $3)",
            sha256(token), row["id"], datetime.now(timezone.utc) + timedelta(hours=1),
        )
        # O fragmento não é enviado ao servidor web nem aparece em access logs/referrers.
        link = f"{settings.frontend_url}/redefinir-senha#token={token}"
        safe_link = escape(link, quote=True)
        await send_email(
            email,
            "Trocar sua senha · Call dos Games",
            f"<p>Oi, {escape(row['display_name'])}!</p><p>Para criar uma senha nova, abra este link "
            f"(vale por 1 hora):</p><p><a href=\"{safe_link}\">{safe_link}</a></p>"
            "<p>Se não foi você, é só ignorar este e-mail.</p>",
        )


class ResetIn(BaseModel):
    token: str = Field(min_length=20, max_length=512)
    password: str


async def consume_password_reset(token_hash: str, password_hash: str) -> int | None:
    """Consome o token e troca a senha uma única vez, mesmo com pedidos concorrentes."""
    async with pool().acquire() as con, con.transaction():
        row = await con.fetchrow(
            """UPDATE password_resets SET used = TRUE
               WHERE token_hash = $1 AND NOT used AND expires_at > now()
               RETURNING user_id""",
            token_hash,
        )
        if not row:
            return None
        user_id = int(row["user_id"])
        await con.execute("UPDATE users SET password_hash = $1 WHERE id = $2", password_hash, user_id)
        await con.execute("DELETE FROM sessions WHERE user_id = $1", user_id)
        return user_id


@router.post("/reset")
async def reset(body: ResetIn, request: Request, response: Response) -> dict:
    validate_password(body.password)
    user_id = await consume_password_reset(sha256(body.token), hash_password(body.password))
    if user_id is None:
        raise err(400, "Esse link expirou ou já foi usado. Peça outro.")
    from ..realtime import hub  # noqa: PLC0415 (evita import circular)

    await hub.drop_revoked_sessions()  # quem estava dentro sai na hora, não no próximo minuto
    return await session_payload(user_id, request, response)


class PasswordIn(BaseModel):
    current: str = ""
    new: str


@router.post("/password")
async def change_password(body: PasswordIn, me: Auth = CurrentUser) -> dict:
    validate_password(body.new)
    current_hash = await pool().fetchval("SELECT password_hash FROM users WHERE id = $1", me.id)
    if current_hash and not check_password(current_hash, body.current):
        raise err(400, "Senha atual incorreta.")
    await pool().execute("UPDATE users SET password_hash = $1 WHERE id = $2", hash_password(body.new), me.id)
    await end_other_sessions(me)
    return {"ok": True}


# ------------------------------------------------------------------ aparelhos conectados
async def end_other_sessions(me: Auth) -> int:
    """Encerra as outras sessões e fecha na hora as conexões delas."""
    from ..realtime import hub  # noqa: PLC0415 (evita import circular)

    gone = await pool().fetch("DELETE FROM sessions WHERE user_id = $1 AND id <> $2 RETURNING id", me.id, me.session_id)
    # avisos de antes de saberem de qual aparelho são: o aparelho daqui se inscreve de novo ao abrir
    await pool().execute("DELETE FROM push_subscriptions WHERE user_id = $1 AND session_id IS NULL", me.id)
    await hub.drop_revoked_sessions()
    return len(gone)


@router.get("/sessions")
async def list_sessions(me: Auth = CurrentUser) -> list[dict]:
    from ..realtime import hub  # noqa: PLC0415

    rows = await pool().fetch(
        """SELECT id, user_agent, client, created_at, last_seen FROM sessions
           WHERE user_id = $1 AND created_at > now() - make_interval(days => $2)
           ORDER BY id = $3 DESC, last_seen DESC LIMIT 100""",
        me.id, SESSION_DAYS, me.session_id,
    )
    online = set(hub.session_of.values())
    return [
        {
            "id": sid(r["id"]), "user_agent": r["user_agent"], "client": r["client"], "current": r["id"] == me.session_id,
            "online": r["id"] in online, "created_at": r["created_at"].isoformat(), "last_seen": r["last_seen"].isoformat(),
        }
        for r in rows
    ]


@router.delete("/sessions")
async def end_others(me: Auth = CurrentUser) -> dict:
    return {"ended": await end_other_sessions(me)}


@router.delete("/sessions/{session_id}")
async def end_session(session_id: str, me: Auth = CurrentUser) -> dict:
    from ..realtime import hub  # noqa: PLC0415

    target = parse_id(session_id)
    if target == me.session_id:
        raise err(400, "Este é o aparelho que você está usando. Para sair dele, use Sair.")
    if not await pool().fetchval("DELETE FROM sessions WHERE id = $1 AND user_id = $2 RETURNING id", target, me.id):
        raise err(404, "Esse aparelho já não está conectado.")
    await hub.drop_revoked_sessions()
    return {"ok": True}
