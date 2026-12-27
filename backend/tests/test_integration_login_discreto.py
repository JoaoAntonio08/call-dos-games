"""Login que não conta quem tem cadastro, e aviso por e-mail quando a senha muda."""

from __future__ import annotations

import os
import re

import httpx
import pytest
from test_integration_revisao_privacidade import _people

pytestmark = pytest.mark.skipif(os.environ.get("RUN_INTEGRATION") != "1", reason="requer PostgreSQL sintético isolado")

PW = "correct horse battery staple"


@pytest.mark.asyncio
async def test_login_and_forgot_do_not_reveal_accounts(monkeypatch):
    from app import core, main
    from app.main import app
    from app.routes import auth

    monkeypatch.setattr(main.settings, "auth_rate_limit", 1000)
    monkeypatch.setattr(core.settings, "resend_key", "chave-de-teste")
    monkeypatch.setattr(core.settings, "email_from", "teste@example.invalid")
    mails: list[tuple[str, str, str]] = []

    async def fake(to, subject, html):
        mails.append((to, subject, html))

    monkeypatch.setattr(auth, "send_email", fake)
    checked: list[str] = []
    real_check = auth.check_password
    monkeypatch.setattr(auth, "check_password", lambda h, p: checked.append(h) or real_check(h, p))

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            db = core.pool()
            (h1, normal), (h2, google) = await _people(client, 2)
            await db.execute("UPDATE users SET password_hash = NULL, google_sub = $2 WHERE id = $1", int(google), f"g-{google}")
            names = {int(r["id"]): r for r in await db.fetch("SELECT id, username, email FROM users WHERE id = ANY($1::bigint[])", [int(normal), int(google)])}

            # senha errada, conta só do Google e conta que não existe: resposta igual, e a conta de senha é feita nas três
            answers = []
            for who in (names[int(normal)]["username"], names[int(google)]["username"], "ninguem.com.esse.nome"):
                r = await client.post("/auth/login", json={"login": who, "password": "senha errada mesmo"})
                answers.append((r.status_code, r.text))
            assert len(set(answers)) == 1 and answers[0][0] == 401
            assert len(checked) == 3 and all(x and x.startswith("$argon2") for x in checked)
            assert (await client.post("/auth/login", json={"login": names[int(normal)]["username"], "password": PW})).status_code == 200
            client.cookies.clear()

            # esqueci a senha: mesma resposta, e o link só vai para quem existe
            a = await client.post("/auth/forgot", json={"email": names[int(normal)]["email"]})
            b = await client.post("/auth/forgot", json={"email": "ninguem@example.invalid"})
            assert (a.status_code, a.text) == (b.status_code, b.text)
            assert [m[0] for m in mails] == [names[int(normal)]["email"]]
            token = re.search(r"#token=([\w-]+)", mails.pop()[2]).group(1)

            # senha atual errada: não troca nem avisa
            assert (await client.post("/auth/password", headers=h1, json={"current": "errada demais", "new": "senha nova bem longa"})).status_code == 400
            assert mails == []
            # trocou nas configurações, pelo link e criou a primeira: avisa nas três
            assert (await client.post("/auth/password", headers=h1, json={"current": PW, "new": "senha nova bem longa"})).status_code == 200
            assert (await client.post("/auth/reset", json={"token": token, "password": "mais uma senha longa"})).status_code == 200
            assert (await client.post("/auth/password", headers=h2, json={"new": "primeira senha longa"})).status_code == 200
            assert [(m[0], "criada" in m[1]) for m in mails] == [
                (names[int(normal)]["email"], False), (names[int(normal)]["email"], False), (names[int(google)]["email"], True),
            ]
            assert "senha nova bem longa" not in mails[0][2]
            # link usado não troca de novo nem avisa
            assert (await client.post("/auth/reset", json={"token": token, "password": "mais uma senha longa"})).status_code == 400
            assert len(mails) == 3


@pytest.mark.asyncio
async def test_email_failure_never_breaks_the_request(monkeypatch):
    from app.routes import auth

    class Down:
        def __init__(self, **_):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return False

        async def post(self, *_, **__):
            raise httpx.ConnectError("fora do ar")

    monkeypatch.setattr(auth.httpx, "AsyncClient", Down)
    await auth.send_email("a@example.invalid", "x", "y")
