import base64
import re
import uuid
from datetime import datetime

from pydantic import BaseModel, EmailStr, Field, field_validator

USERNAME_RE = re.compile(r"^[A-Za-z0-9_]{3,20}$")
AVATAR_RE = re.compile(r"^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$")
AVATAR_MAX = 60_000


class RegisterIn(BaseModel):
    username: str = Field(min_length=3, max_length=20)
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("username")
    @classmethod
    def _username(cls, v: str) -> str:
        if not USERNAME_RE.fullmatch(v):
            raise ValueError("Use de 3 a 20 letras, números ou _.")
        return v


class LoginIn(BaseModel):
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)


class MfaLoginIn(BaseModel):
    mfa_token: str = Field(max_length=2000)
    code: str = Field(max_length=20)


class ForgotIn(BaseModel):
    email: EmailStr = Field(max_length=254)


class ResetIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    new_password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    id: uuid.UUID
    username: str
    email: str
    avatar: str | None
    totp_enabled: bool
    created_at: datetime


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


class MfaRequiredOut(BaseModel):
    mfa_required: bool = True
    mfa_token: str


class ProfileIn(BaseModel):
    avatar: str | None = Field(default=None, max_length=AVATAR_MAX)

    @field_validator("avatar")
    @classmethod
    def _avatar(cls, v: str | None) -> str | None:
        if v is None:
            return v
        if not AVATAR_RE.fullmatch(v):
            raise ValueError("A foto precisa ser JPEG.")
        raw = base64.b64decode(v.split(",", 1)[1], validate=True)
        if not raw.startswith(b"\xff\xd8\xff"):  # JPEG magic bytes: content must match the label
            raise ValueError("A foto precisa ser JPEG.")
        return v


class PasswordChangeIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=1, max_length=128)


class PasswordIn(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class CodeIn(BaseModel):
    code: str = Field(max_length=20)


class PasswordCodeIn(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    code: str = Field(max_length=20)


class TotpSetupOut(BaseModel):
    secret: str
    otpauth_uri: str


class RecoveryCodesOut(BaseModel):
    recovery_codes: list[str]


class SessionOut(BaseModel):
    id: uuid.UUID
    user_agent: str
    created_at: datetime
    last_used_at: datetime
    current: bool


class Message(BaseModel):
    detail: str
