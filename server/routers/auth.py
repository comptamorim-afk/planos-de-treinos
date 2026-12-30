import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .. import sessions
from ..config import get_settings
from ..db import get_db, utcnow
from ..mailer import send_password_reset
from ..mfa import check_code
from ..models import AuthSession, PasswordReset, User
from ..schemas import (
    USERNAME_RE, ForgotIn, LoginIn, Message, MfaLoginIn, MfaRequiredOut, RegisterIn, ResetIn, TokenOut,
)
from ..security import tokens
from ..security.crypto import blind_index, new_token, token_hash
from ..security.passwords import hash_password, needs_rehash, password_problem, verify_password
from ..security.ratelimit import client_ip, hit, limit_ip

router = APIRouter(prefix="/api/auth", tags=["auth"])

BAD_LOGIN = "E-mail ou senha incorretos."
MAX_FAILED = 10
LOCK_MINUTES = 15


def email_hash(email: str) -> str:
    return blind_index(email, "email")


def require_ajax(request: Request) -> None:
    """Cookie-authenticated routes need a custom header. Browsers only let other sites send
    custom headers after a CORS preflight, which this API refuses: a second CSRF barrier."""
    if request.headers.get("x-requested-with") != "fetch":
        raise HTTPException(403, "Requisição recusada.")


@router.get("/username-available")
def username_available(u: str, request: Request, db: Session = Depends(get_db)) -> dict:
    limit_ip(db, request, "username-check", 30, 60)
    if not USERNAME_RE.fullmatch(u):
        return {"available": False}
    taken = db.scalar(select(User.id).where(User.username_lower == u.lower()))
    return {"available": taken is None}


@router.post("/register", response_model=TokenOut, status_code=201)
def register(body: RegisterIn, request: Request, response: Response, db: Session = Depends(get_db)):
    limit_ip(db, request, "register", 5, 3600)
    problem = password_problem(body.password, username=body.username, email=body.email)
    if problem:
        raise HTTPException(422, problem)
    if db.scalar(select(User.id).where(User.username_lower == body.username.lower())):
        raise HTTPException(409, "Esse nome de usuário já está em uso.")
    if db.scalar(select(User.id).where(User.email_hash == email_hash(body.email))):
        raise HTTPException(409, "Não foi possível criar a conta com esse e-mail.")
    user = User(
        username=body.username,
        username_lower=body.username.lower(),
        email=body.email.lower(),
        email_hash=email_hash(body.email),
        password_hash=hash_password(body.password),
    )
    db.add(user)
    db.commit()
    return sessions.start(db, user, request, response)


@router.post("/login", response_model=TokenOut | MfaRequiredOut)
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = client_ip(request)
    eh = email_hash(body.email)
    hit(db, "login-ip", ip, 30, 900)            # one address trying many accounts
    hit(db, "login-acct", f"{ip}|{eh}", 5, 60)   # one address hammering one account
    user = db.scalar(select(User).where(User.email_hash == eh))
    now = utcnow()
    if user and user.locked_until and user.locked_until > now:
        raise HTTPException(429, "Muitas tentativas. Aguarde alguns minutos e tente de novo.")
    if not verify_password(user.password_hash if user else None, body.password) or user is None:
        if user is not None:
            user.failed_logins += 1
            if user.failed_logins >= MAX_FAILED:
                user.locked_until = now + timedelta(minutes=LOCK_MINUTES)
                user.failed_logins = 0
            db.commit()
        raise HTTPException(401, BAD_LOGIN)
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)
        db.commit()
    if user.totp_enabled:
        return MfaRequiredOut(mfa_token=tokens.mfa_token(user.id, user.token_version))
    return sessions.start(db, user, request, response)


@router.post("/login/mfa", response_model=TokenOut)
def login_mfa(body: MfaLoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    limit_ip(db, request, "mfa-ip", 20, 900)
    claims = tokens.decode(body.mfa_token, "mfa")
    if not claims:
        raise HTTPException(401, "O tempo para digitar o código acabou. Entre de novo.")
    user = db.get(User, uuid.UUID(claims["sub"]))
    if not user or user.token_version != claims.get("ver") or not user.totp_enabled:
        raise HTTPException(401, "O tempo para digitar o código acabou. Entre de novo.")
    hit(db, "mfa-user", str(user.id), 5, 300)  # 6-digit codes: brute force must stay impossible
    if not check_code(db, user, body.code):
        raise HTTPException(401, "Código inválido.")
    return sessions.start(db, user, request, response)


@router.post("/refresh", response_model=TokenOut, dependencies=[Depends(require_ajax)])
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    limit_ip(db, request, "refresh", 60, 60)
    token = request.cookies.get(sessions.COOKIE)
    if not token:
        raise HTTPException(401, "Sessão expirada. Entre de novo.")
    return sessions.rotate(db, token, response)


@router.post("/logout", status_code=204, dependencies=[Depends(require_ajax)])
def logout(request: Request, db: Session = Depends(get_db)):
    token = request.cookies.get(sessions.COOKIE)
    if token:
        s = db.scalar(select(AuthSession).where(AuthSession.token_hash == token_hash(token)))
        if s and not s.revoked_at:
            sessions.revoke(db, s)
    response = Response(status_code=204)
    sessions.clear_cookie(response)
    return response


@router.post("/password/forgot", response_model=Message)
def forgot(body: ForgotIn, request: Request, db: Session = Depends(get_db)):
    limit_ip(db, request, "forgot-ip", 10, 3600)
    eh = email_hash(body.email)
    hit(db, "forgot-acct", eh, 3, 3600)
    user = db.scalar(select(User).where(User.email_hash == eh))
    if user:
        db.execute(update(PasswordReset).where(PasswordReset.user_id == user.id, PasswordReset.used_at.is_(None))
                   .values(used_at=utcnow()))  # only the newest link works
        raw = new_token()
        db.add(PasswordReset(
            user_id=user.id, token_hash=token_hash(raw),
            expires_at=utcnow() + timedelta(minutes=get_settings().reset_token_minutes),
        ))
        db.commit()
        # Token goes in the #fragment: browsers never send it to servers or write it to logs.
        send_password_reset(user.email, user.username, f"{get_settings().app_url}/redefinir-senha#token={raw}")
    # Same answer either way, so nobody can test which e-mails have an account.
    return Message(detail="Se esse e-mail tiver conta, enviamos um link para criar uma nova senha.")


@router.post("/password/reset", response_model=Message)
def reset(body: ResetIn, request: Request, db: Session = Depends(get_db)):
    limit_ip(db, request, "reset", 10, 3600)
    pr = db.scalar(select(PasswordReset).where(PasswordReset.token_hash == token_hash(body.token)))
    if not pr or pr.used_at or pr.expires_at <= utcnow():
        raise HTTPException(400, "Link inválido ou expirado. Peça um novo.")
    user = db.get(User, pr.user_id)
    problem = password_problem(body.new_password, username=user.username, email=user.email)
    if problem:
        raise HTTPException(422, problem)
    pr.used_at = utcnow()
    user.password_hash = hash_password(body.new_password)
    user.token_version += 1
    user.failed_logins = 0
    user.locked_until = None
    db.commit()
    sessions.revoke_all(db, user)  # log out every device
    return Message(detail="Senha alterada. Entre com a nova senha.")
