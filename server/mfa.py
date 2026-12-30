"""Shared check for a second-factor code: TOTP first, then a single-use recovery code."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import utcnow
from .models import RecoveryCode, User
from .security import totp


def check_code(db: Session, user: User, code: str) -> bool:
    if not user.totp_enabled or not user.totp_secret:
        return False
    step = totp.verify(user.totp_secret, code, user.totp_last_step)
    if step is not None:
        user.totp_last_step = step
        db.commit()
        return True
    if totp.looks_like_recovery_code(code):
        rc = db.scalar(
            select(RecoveryCode).where(
                RecoveryCode.user_id == user.id,
                RecoveryCode.code_hash == totp.recovery_hash(code),
                RecoveryCode.used_at.is_(None),
            )
        )
        if rc is not None:
            rc.used_at = utcnow()
            db.commit()
            return True
    return False
