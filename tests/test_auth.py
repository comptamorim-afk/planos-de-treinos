import time

import pyotp
from sqlalchemy import text

from server.db import get_engine

from .conftest import AJAX, PASSWORD, bearer, register


def test_register_login_and_me(client):
    out = register(client)
    assert out["user"]["username"] == "treinador1"
    assert "fs_refresh" in client.cookies
    r = client.get("/api/me", headers=bearer(out["access_token"]))
    assert r.status_code == 200 and r.json()["email"] == "coach@example.com"

    r = client.post("/api/auth/login", json={"email": "COACH@example.com", "password": PASSWORD})
    assert r.status_code == 200 and "access_token" in r.json()


def test_personal_data_is_encrypted_at_rest(client):
    register(client)
    with get_engine().connect() as c:
        row = c.execute(text("select email, email_hash, password_hash from users")).one()
    assert "coach" not in row.email and row.email.startswith("gAAAA")  # Fernet token
    assert "coach" not in row.email_hash
    assert row.password_hash.startswith("$argon2id$")


def test_weak_password_and_duplicates(client):
    r = client.post("/api/auth/register", json={"username": "abc", "email": "a@example.com", "password": "123"})
    assert r.status_code == 422
    register(client)
    r = client.post("/api/auth/register", json={"username": "Treinador1", "email": "x@example.com", "password": PASSWORD})
    assert r.status_code == 409
    r = client.post("/api/auth/register", json={"username": "outro", "email": "coach@example.com", "password": PASSWORD})
    assert r.status_code == 409


def test_wrong_password_and_unknown_email_look_the_same(client):
    register(client)
    a = client.post("/api/auth/login", json={"email": "coach@example.com", "password": "errada-errada"})
    b = client.post("/api/auth/login", json={"email": "ninguem@example.com", "password": "errada-errada"})
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json()


def test_login_rate_limit(client):
    register(client)
    codes = [client.post("/api/auth/login", json={"email": "coach@example.com", "password": "x" * 12}).status_code
             for _ in range(6)]
    assert codes[:5] == [401] * 5 and codes[5] == 429


def test_rate_limit_is_per_ip(client):
    register(client)
    for _ in range(5):
        client.post("/api/auth/login", json={"email": "coach@example.com", "password": "x" * 12},
                    headers={"x-forwarded-for": "1.1.1.1"})
    r = client.post("/api/auth/login", json={"email": "coach@example.com", "password": PASSWORD},
                    headers={"x-forwarded-for": "2.2.2.2"})
    assert r.status_code == 200


def test_refresh_rotation_and_reuse_detection(client):
    register(client)
    old = client.cookies.get("fs_refresh")
    r = client.post("/api/auth/refresh", headers=AJAX)
    assert r.status_code == 200
    new = client.cookies.get("fs_refresh")
    assert new and new != old

    client.cookies.set("fs_refresh", old, path="/api/auth")  # attacker replays the old token
    assert client.post("/api/auth/refresh", headers=AJAX).status_code == 401
    client.cookies.set("fs_refresh", new, path="/api/auth")  # the whole session is now dead
    assert client.post("/api/auth/refresh", headers=AJAX).status_code == 401


def test_refresh_requires_custom_header(client):
    register(client)
    assert client.post("/api/auth/refresh").status_code == 403


def test_logout_kills_access_token(client):
    out = register(client)
    client.post("/api/auth/logout", headers=AJAX)
    assert client.get("/api/me", headers=bearer(out["access_token"])).status_code == 401


def test_tampered_token_rejected(client):
    out = register(client)
    t = out["access_token"]
    assert client.get("/api/me", headers=bearer(t[:-2] + ("AA" if t[-2:] != "AA" else "BB"))).status_code == 401


def _enable_2fa(client, token):
    r = client.post("/api/me/2fa/setup", json={"password": PASSWORD}, headers=bearer(token))
    assert r.status_code == 200
    secret = r.json()["secret"]
    assert r.json()["otpauth_uri"].startswith("otpauth://totp/")
    r = client.post("/api/me/2fa/enable", json={"code": pyotp.TOTP(secret).now()}, headers=bearer(token))
    assert r.status_code == 200
    return secret, r.json()["recovery_codes"]


def test_two_factor_flow(client):
    out = register(client)
    secret, codes = _enable_2fa(client, out["access_token"])
    assert len(codes) == 10

    r = client.post("/api/auth/login", json={"email": "coach@example.com", "password": PASSWORD})
    assert r.json()["mfa_required"] is True and "access_token" not in r.json()
    mfa = r.json()["mfa_token"]

    # the code used to enable 2FA cannot be replayed
    assert client.post("/api/auth/login/mfa", json={"mfa_token": mfa, "code": pyotp.TOTP(secret).now()}).status_code == 401
    # a recovery code works once
    r = client.post("/api/auth/login/mfa", json={"mfa_token": mfa, "code": codes[0]})
    assert r.status_code == 200 and "access_token" in r.json()
    assert client.post("/api/auth/login/mfa", json={"mfa_token": mfa, "code": codes[0]}).status_code == 401


def test_two_factor_secret_encrypted(client):
    out = register(client)
    secret, _ = _enable_2fa(client, out["access_token"])
    with get_engine().connect() as c:
        stored = c.execute(text("select totp_secret from users")).scalar_one()
    assert secret not in stored


def test_mfa_bruteforce_limited(client):
    out = register(client)
    _enable_2fa(client, out["access_token"])
    mfa = client.post("/api/auth/login", json={"email": "coach@example.com", "password": PASSWORD}).json()["mfa_token"]
    statuses = [client.post("/api/auth/login/mfa", json={"mfa_token": mfa, "code": f"{i:06d}"}).status_code
                for i in range(6)]
    assert statuses[-1] == 429


def test_password_reset_flow(client, caplog):
    out = register(client)
    with caplog.at_level("WARNING"):
        r = client.post("/api/auth/password/forgot", json={"email": "coach@example.com"})
    assert r.status_code == 200
    # unknown e-mail gets the same answer
    assert client.post("/api/auth/password/forgot", json={"email": "no@example.com"}).json() == r.json()

    from sqlalchemy import select
    from sqlalchemy.orm import Session
    from server.models import PasswordReset
    with Session(get_engine()) as db:
        assert db.scalar(select(PasswordReset)) is not None

    # build a token the way the server does, then use it
    from server.security.crypto import new_token, token_hash
    raw = new_token()
    with Session(get_engine()) as db:
        pr = db.scalar(select(PasswordReset))
        pr.token_hash = token_hash(raw)
        db.commit()
    r = client.post("/api/auth/password/reset", json={"token": raw, "new_password": "Nova-Senha-Forte-9"})
    assert r.status_code == 200
    assert client.post("/api/auth/password/reset", json={"token": raw, "new_password": "Outra-Senha-Forte-9"}).status_code == 400
    # old access token died with the password change
    assert client.get("/api/me", headers=bearer(out["access_token"])).status_code == 401
    r = client.post("/api/auth/login", json={"email": "coach@example.com", "password": "Nova-Senha-Forte-9"})
    assert r.status_code == 200


def test_avatar_must_be_real_jpeg(client):
    out = register(client)
    import base64
    png = "data:image/jpeg;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 20).decode()
    assert client.patch("/api/me", json={"avatar": png}, headers=bearer(out["access_token"])).status_code == 422
    jpg = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 20).decode()
    r = client.patch("/api/me", json={"avatar": jpg}, headers=bearer(out["access_token"]))
    assert r.status_code == 200 and r.json()["avatar"] == jpg


def test_security_headers_and_body_limit(client):
    r = client.get("/api/health")
    assert r.headers["x-frame-options"] == "DENY"
    assert "max-age" in r.headers["strict-transport-security"]
    r = client.post("/api/auth/login", content=b"x" * (300 * 1024), headers={"content-type": "application/json"})
    assert r.status_code == 413


def test_sessions_list_and_revoke_others(client):
    out = register(client)
    client.post("/api/auth/login", json={"email": "coach@example.com", "password": PASSWORD})
    r = client.get("/api/me/sessions", headers=bearer(out["access_token"]))
    assert len(r.json()) == 2
    client.post("/api/me/sessions/revoke-others", headers=bearer(out["access_token"]))
    assert len(client.get("/api/me/sessions", headers=bearer(out["access_token"])).json()) == 1
