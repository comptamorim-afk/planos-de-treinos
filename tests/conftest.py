import os
import tempfile

from cryptography.fernet import Fernet

_db = os.path.join(tempfile.mkdtemp(), "test.db")
os.environ.update({
    "ENVIRONMENT": "test",
    "DATABASE_URL": f"sqlite:///{_db}",
    "JWT_SECRET": "t" * 40,
    "ENCRYPTION_KEYS": Fernet.generate_key().decode(),
    "BLIND_INDEX_KEY": "b" * 40,
    "COOKIE_SECURE": "false",  # TestClient talks plain http
    "IP_HEADER": "x-forwarded-for",
    "RESEND_API_KEY": "",
})

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from server.db import Base, get_engine  # noqa: E402
from server.main import app  # noqa: E402

PASSWORD = "Campo-Verde-2026"


@pytest.fixture(autouse=True)
def fresh_db():
    engine = get_engine()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


@pytest.fixture
def client():
    with TestClient(app, base_url="http://testserver") as c:
        yield c


def register(client, username="treinador1", email="coach@example.com", password=PASSWORD):
    r = client.post("/api/auth/register", json={"username": username, "email": email, "password": password})
    assert r.status_code == 201, r.text
    return r.json()


def bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


AJAX = {"X-Requested-With": "fetch"}
