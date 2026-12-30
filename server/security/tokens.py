"""Short-lived signed JWTs: access tokens and the 'second step' token of a 2FA login."""
import uuid
from datetime import datetime, timedelta, timezone

import jwt

from ..config import get_settings

ALGORITHM = "HS256"
ISSUER = "facility-soccer"


def _encode(claims: dict, minutes: int) -> str:
    now = datetime.now(timezone.utc)
    payload = {**claims, "iss": ISSUER, "iat": now, "exp": now + timedelta(minutes=minutes), "jti": uuid.uuid4().hex}
    return jwt.encode(payload, get_settings().jwt_secret.get_secret_value(), algorithm=ALGORITHM)


def access_token(user_id: uuid.UUID, session_id: uuid.UUID, version: int) -> str:
    s = get_settings()
    return _encode({"sub": str(user_id), "sid": str(session_id), "ver": version, "typ": "access"}, s.access_token_minutes)


def mfa_token(user_id: uuid.UUID, version: int) -> str:
    s = get_settings()
    return _encode({"sub": str(user_id), "ver": version, "typ": "mfa"}, s.mfa_token_minutes)


def decode(token: str, expected_type: str) -> dict | None:
    try:
        claims = jwt.decode(
            token,
            get_settings().jwt_secret.get_secret_value(),
            algorithms=[ALGORITHM],  # fixed list: blocks the "alg: none" and algorithm-swap attacks
            issuer=ISSUER,
            options={"require": ["exp", "iat", "sub", "typ"]},
        )
    except jwt.PyJWTError:
        return None
    if claims.get("typ") != expected_type:
        return None
    return claims
