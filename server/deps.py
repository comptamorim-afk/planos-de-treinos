import uuid
from dataclasses import dataclass

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .db import get_db, utcnow
from .models import AuthSession, User
from .security import tokens

UNAUTHORIZED = HTTPException(status_code=401, detail="Sessão expirada. Entre de novo.", headers={"WWW-Authenticate": "Bearer"})


@dataclass
class Auth:
    user: User
    session: AuthSession


def current_auth(request: Request, db: Session = Depends(get_db)) -> Auth:
    header = request.headers.get("authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise UNAUTHORIZED
    claims = tokens.decode(token, "access")
    if not claims:
        raise UNAUTHORIZED
    try:
        user_id, session_id = uuid.UUID(claims["sub"]), uuid.UUID(claims["sid"])
    except (KeyError, ValueError):
        raise UNAUTHORIZED
    session = db.get(AuthSession, session_id)
    if not session or session.user_id != user_id or session.revoked_at or session.expires_at <= utcnow():
        raise UNAUTHORIZED
    user = session.user
    if user.token_version != claims.get("ver"):
        raise UNAUTHORIZED
    return Auth(user=user, session=session)


def current_user(auth: Auth = Depends(current_auth)) -> User:
    return auth.user
