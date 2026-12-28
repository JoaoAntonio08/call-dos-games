import os
import sys

import pytest

os.environ.setdefault("JWT_SECRET", "test-only-secret-that-is-at-least-32-characters")
os.environ.setdefault("DATABASE_URL", "postgresql://unused")
os.environ.setdefault("UPLOAD_DIR", "/tmp/calldosgames-test-uploads")
os.environ.setdefault("GOOGLE_CLIENT_ID", "test-client.apps.googleusercontent.com")
# testes nunca buscam dados de verdade do Fantasy (o laço fica parado sem a chave)
os.environ["FOOTBALL_DATA_TOKEN"] = ""
# nem buscam prévia de link na internet
os.environ["LINK_PREVIEWS"] = "0"


@pytest.fixture(autouse=True)
def _fresh_auth_rate_limit():
    """Cada teste começa com o limite de login/cadastro zerado: a suíte inteira cria contas do mesmo IP de teste."""
    main = sys.modules.get("app.main")
    if main is not None:
        main._attempts.clear()
    yield
