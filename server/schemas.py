import base64
import re
import uuid
from datetime import datetime
from typing import Annotated, Literal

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


# --- Drills. Coordinates are meters: x from the center of the goal, y from the goal line.
Coord = Annotated[float, Field(ge=-200, le=200, allow_inf_nan=False)]
Line = Annotated[str, Field(max_length=400)]


class DrillPoint(BaseModel):
    x: Coord
    y: Coord
    a: float = Field(default=0, ge=0, le=360, allow_inf_nan=False)  # heading in degrees, clockwise
    cx: Coord | None = None  # control point of the curve that arrives here
    cy: Coord | None = None
    by: Literal["ia", "eu"] | None = None  # who decided this place: the team intelligence or the coach
    high: bool = False  # ball only: this pass goes through the air


# Same list as web/src/drill/tactics.ts
Role = Literal[
    "marcar", "antecipar", "cobrir", "pressionar", "linha", "apoiar", "sobrepor", "fechar", "proteger",
    "interceptar", "cobrir_lateral", "organizar", "infiltrar", "aproximar", "pressionar_saida", "amplitude",
    "profundidade", "pressionar_lateral", "area", "pressionar_zagueiros", "abrir", "sair", "defender", "orientar",
    "segurar", "desmarcar", "diagonal", "trocar", "tabelar", "acompanhar", "fechar_espacos", "bloco", "cobertura",
    "cercar", "seguir_infiltracao",
]
SkillLevel = Annotated[int, Field(ge=1, le=99)]


class DrillSkill(BaseModel):
    vel: SkillLevel  # speed
    ace: SkillLevel  # acceleration
    res: SkillLevel  # stamina
    ata: SkillLevel  # reading of the game in attack
    mar: SkillLevel  # and in defence


class DrillPiece(BaseModel):
    k: Literal["g", "z", "l", "v", "m", "p", "a", "t", "b", "s", "c", "o", "w"]
    pts: list[DrillPoint] = Field(min_length=1, max_length=5000)  # no limit for the coach; the size of the request is what counts
    num: int | None = Field(default=None, ge=1, le=99)  # shirt number, or how many figures a wall ("w") has
    team: Literal["a", "b"] = "a"
    role: Role | None = None
    mark: int | None = Field(default=None, ge=0, le=59)  # role "marcar": index of the opponent he follows
    role_until: int | None = Field(default=None, ge=0, le=4999)  # step where the role ends
    skill: DrillSkill | None = None  # none: the usual attributes of the position


# Same lists as web/src/drill/plans.ts
class DrillTactics(BaseModel):
    mentality: Literal[-2, -1, 0, 1, 2]
    style: Literal["misto", "pontas", "meio", "longa"]
    passing: Literal["curto", "misto", "longo"]
    width: Literal["estreito", "normal", "aberto"]
    tempo: Literal["lento", "normal", "rapido"]
    backs: Literal["ficam", "equilibrio", "sobem"]
    counter: bool
    press: Literal["area", "meio", "alta"]
    line: Literal["baixa", "normal", "alta"]
    marking: Literal["zona", "individual"]
    tackling: Literal["cauteloso", "normal", "agressivo"]
    trap: bool


class DrillPlans(BaseModel):
    a: DrillTactics | None = None
    b: DrillTactics | None = None


class DrillIn(BaseModel):
    name: str = Field(min_length=1, max_length=50)
    minutes: int = Field(default=10, ge=1, le=90)
    goal: str = Field(default="", max_length=140)
    how: list[Line] = Field(default=[], max_length=20)
    tips: list[Line] = Field(default=[], max_length=20)
    material: str = Field(default="", max_length=100)
    field: Literal["area", "meio", "campo"] = "area"
    pieces: list[DrillPiece] = Field(min_length=1, max_length=60)
    smart: Literal["", "a", "b", "ab"] = ""  # teams that move by themselves
    tactics: DrillPlans | None = None  # none: both teams balanced

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Dê um nome ao exercício.")
        return v.strip()


class DrillOut(DrillIn):
    id: uuid.UUID
    updated_at: datetime


class DrillSummary(BaseModel):
    id: uuid.UUID
    name: str
    minutes: int
    goal: str
    updated_at: datetime
