import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import sessions
from ..db import get_db
from ..deps import Auth, current_auth, current_user
from ..mfa import check_code
from ..models import AuthSession, RecoveryCode, User
from ..schemas import (
    CodeIn, Message, PasswordChangeIn, PasswordCodeIn, PasswordIn, ProfileIn, RecoveryCodesOut, SessionOut,
    TokenOut, TotpSetupOut, UserOut,
)
from ..security import totp
from ..security.passwords import hash_password, password_problem, verify_password
from ..security.ratelimit import hit

router = APIRouter(prefix="/api/me", tags=["me"])


def _check_password(db: Session, user: User, password: str) -> None:
    hit(db, "reauth", str(user.id), 10, 900)
    if not verify_password(user.password_hash, password):
        raise HTTPException(401, "Senha incorreta.")


def _check_code(db: Session, user: User, code: str) -> None:
    hit(db, "mfa-user", str(user.id), 5, 300)
    if not check_code(db, user, code):
        raise HTTPException(401, "Código inválido.")


def _new_recovery_codes(db: Session, user: User) -> list[str]:
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    codes = totp.new_recovery_codes()
    db.add_all(RecoveryCode(user_id=user.id, code_hash=totp.recovery_hash(c)) for c in codes)
    db.commit()
    return codes


@router.get("", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return sessions.user_out(user)


@router.patch("", response_model=UserOut)
def update_profile(body: ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    hit(db, "profile", str(user.id), 30, 3600)
    user.avatar = body.avatar
    db.commit()
    return sessions.user_out(user)


@router.post("/password", response_model=TokenOut)
def change_password(body: PasswordChangeIn, request: Request, response: Response,
                    auth: Auth = Depends(current_auth), db: Session = Depends(get_db)):
    user = auth.user
    _check_password(db, user, body.current_password)
    problem = password_problem(body.new_password, username=user.username, email=user.email)
    if problem:
        raise HTTPException(422, problem)
    user.password_hash = hash_password(body.new_password)
    user.token_version += 1
    db.commit()
    sessions.revoke_all(db, user)  # every other device must log in again
    return sessions.start(db, user, request, response)


# ---------- two-factor authentication ----------

@router.post("/2fa/setup", response_model=TotpSetupOut)
def totp_setup(body: PasswordIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.totp_enabled:
        raise HTTPException(409, "A verificação em duas etapas já está ativa.")
    _check_password(db, user, body.password)
    secret = totp.new_secret()
    user.totp_pending_secret = secret
    db.commit()
    return TotpSetupOut(secret=secret, otpauth_uri=totp.provisioning_uri(secret, user.username))


@router.post("/2fa/enable", response_model=RecoveryCodesOut)
def totp_enable(body: CodeIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.totp_enabled:
        raise HTTPException(409, "A verificação em duas etapas já está ativa.")
    if not user.totp_pending_secret:
        raise HTTPException(400, "Comece a configuração de novo.")
    hit(db, "mfa-user", str(user.id), 5, 300)
    step = totp.verify(user.totp_pending_secret, body.code, None)
    if step is None:
        raise HTTPException(401, "Código inválido. Confira a hora do celular e tente de novo.")
    user.totp_secret = user.totp_pending_secret
    user.totp_pending_secret = None
    user.totp_enabled = True
    user.totp_last_step = step
    db.commit()
    return RecoveryCodesOut(recovery_codes=_new_recovery_codes(db, user))


@router.post("/2fa/disable", response_model=Message)
def totp_disable(body: PasswordCodeIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not user.totp_enabled:
        raise HTTPException(409, "A verificação em duas etapas não está ativa.")
    _check_password(db, user, body.password)
    _check_code(db, user, body.code)
    user.totp_enabled = False
    user.totp_secret = None
    user.totp_last_step = None
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    db.commit()
    return Message(detail="Verificação em duas etapas desativada.")


@router.post("/2fa/recovery-codes", response_model=RecoveryCodesOut)
def totp_recovery_codes(body: PasswordCodeIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not user.totp_enabled:
        raise HTTPException(409, "A verificação em duas etapas não está ativa.")
    _check_password(db, user, body.password)
    _check_code(db, user, body.code)
    return RecoveryCodesOut(recovery_codes=_new_recovery_codes(db, user))


# ---------- devices ----------

@router.get("/sessions", response_model=list[SessionOut])
def list_sessions(auth: Auth = Depends(current_auth), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(AuthSession).where(AuthSession.user_id == auth.user.id, AuthSession.revoked_at.is_(None))
        .order_by(AuthSession.last_used_at.desc())
    )
    return [SessionOut(id=s.id, user_agent=s.user_agent, created_at=s.created_at, last_used_at=s.last_used_at,
                       current=s.id == auth.session.id) for s in rows]


@router.delete("/sessions/{session_id}", status_code=204)
def end_session(session_id: uuid.UUID, auth: Auth = Depends(current_auth), db: Session = Depends(get_db)):
    s = db.get(AuthSession, session_id)
    if not s or s.user_id != auth.user.id:
        raise HTTPException(404, "Sessão não encontrada.")
    sessions.revoke(db, s)
    return Response(status_code=204)


@router.post("/sessions/revoke-others", response_model=Message)
def end_other_sessions(auth: Auth = Depends(current_auth), db: Session = Depends(get_db)):
    sessions.revoke_all(db, auth.user, keep=auth.session)
    return Message(detail="Os outros aparelhos foram desconectados.")
