"""Sliding-window rate limiting backed by the database.

Serverless functions (Vercel) run in many short-lived instances that share no memory,
so an in-memory limiter would not work; every instance sees the same Postgres table.
Keys are hashed, so no IP or e-mail is stored in clear text.
"""
import hashlib
import math
import random
from datetime import timedelta

from fastapi import HTTPException, Request
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import utcnow
from ..models import RateLimitHit


def client_ip(request: Request) -> str:
    header = get_settings().ip_header
    if header:
        value = request.headers.get(header, "")
        if value:
            # x-forwarded-for: "client, proxy1, proxy2" -> the first entry is the client.
            return value.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _key(scope: str, ident: str) -> str:
    return f"{scope}:{hashlib.sha256(ident.encode()).hexdigest()[:40]}"


def hit(db: Session, scope: str, ident: str, limit: int, window_seconds: int) -> None:
    """Counts one request for (scope, ident); raises 429 once `limit` is reached in the window."""
    key = _key(scope, ident)
    now = utcnow()
    since = now - timedelta(seconds=window_seconds)
    count, oldest = db.execute(
        select(func.count(), func.min(RateLimitHit.created_at)).where(
            RateLimitHit.key == key, RateLimitHit.created_at >= since
        )
    ).one()
    if count >= limit:
        retry = window_seconds
        if oldest is not None:  # timezone-aware: func.min keeps the UTCDateTime column type
            retry = max(1, math.ceil((oldest + timedelta(seconds=window_seconds) - now).total_seconds()))
        raise HTTPException(
            status_code=429,
            detail="Muitas tentativas. Aguarde um pouco e tente de novo.",
            headers={"Retry-After": str(retry)},
        )
    db.add(RateLimitHit(key=key, created_at=now))
    if random.random() < 0.02:  # housekeeping: drop rows older than a day
        db.execute(delete(RateLimitHit).where(RateLimitHit.created_at < now - timedelta(days=1)))
    db.commit()


def limit_ip(db: Session, request: Request, scope: str, limit: int, window_seconds: int) -> None:
    hit(db, scope, client_ip(request), limit, window_seconds)
