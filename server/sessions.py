"""Issuing, rotating and revoking login sessions (refresh tokens in an httpOnly cookie)."""
from datetime import timedelta

from fastapi import HTTPException, Request, Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .config import get_settings
from .db import utcnow
from .models import AuthSession, User
from .schemas import TokenOut, UserOut
from .security import tokens
from .security.crypto import new_token, token_hash

COOKIE = "fs_refresh"
COOKIE_PATH = "/api/auth"


def user_out(user: User) -> UserOut:
    return UserOut(
        id=user.id, username=user.username, email=user.email, avatar=user.avatar,
        totp_enabled=user.totp_enabled, created_at=user.created_at,
    )


def _set_cookie(response: Response, value: str) -> None:
    s = get_settings()
    response.set_cookie(
        COOKIE, value,
        max_age=s.refresh_token_days * 86400,
        path=COOKIE_PATH,       # only sent to /api/auth/*, never to the rest of the API
        httponly=True,          # JavaScript cannot read it, so an XSS cannot steal it
        secure=s.cookie_secure,
        samesite="strict",      # never sent on requests started by other sites (CSRF)
    )


def clear_cookie(response: Response) -> None:
    s = get_settings()
    response.delete_cookie(COOKIE, path=COOKIE_PATH, httponly=True, secure=s.cookie_secure, samesite="strict")


def _tokens_out(user: User, session: AuthSession) -> TokenOut:
    s = get_settings()
    return TokenOut(
        access_token=tokens.access_token(user.id, session.id, user.token_version),
        expires_in=s.access_token_minutes * 60,
        user=user_out(user),
    )


def start(db: Session, user: User, request: Request, response: Response) -> TokenOut:
    s = get_settings()
    refresh = new_token()
    session = AuthSession(
        user_id=user.id,
        token_hash=token_hash(refresh),
        user_agent=(request.headers.get("user-agent") or "")[:200],
        expires_at=utcnow() + timedelta(days=s.refresh_token_days),
    )
    user.failed_logins = 0
    user.locked_until = None
    db.add(session)
    db.commit()
    _set_cookie(response, refresh)
    return _tokens_out(user, session)


def rotate(db: Session, refresh: str, response: Response) -> TokenOut:
    """Swaps the refresh token for a new one. Reusing an old token revokes the whole session."""
    h = token_hash(refresh)
    now = utcnow()
    session = db.scalar(select(AuthSession).where(AuthSession.token_hash == h))
    if session is None:
        stolen = db.scalar(select(AuthSession).where(AuthSession.previous_hash == h))
        if stolen is not None and stolen.revoked_at is None:
            # The previous token came back after it was replaced: someone copied it.
            stolen.revoked_at = now
            db.commit()
        clear_cookie(response)
        raise HTTPException(401, "Sessão expirada. Entre de novo.")
    if session.revoked_at or session.expires_at <= now:
        clear_cookie(response)
        raise HTTPException(401, "Sessão expirada. Entre de novo.")
    new = new_token()
    session.previous_hash = h
    session.token_hash = token_hash(new)
    session.last_used_at = now
    db.commit()
    _set_cookie(response, new)
    return _tokens_out(session.user, session)


def revoke(db: Session, session: AuthSession) -> None:
    session.revoked_at = utcnow()
    db.commit()


def revoke_all(db: Session, user: User, keep: AuthSession | None = None) -> None:
    q = update(AuthSession).where(AuthSession.user_id == user.id, AuthSession.revoked_at.is_(None))
    if keep is not None:
        q = q.where(AuthSession.id != keep.id)
    db.execute(q.values(revoked_at=utcnow()))
    db.commit()
