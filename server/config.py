"""Application settings, read only from environment variables (or a local .env file).

Secrets are wrapped in SecretStr so they never show up in logs, tracebacks or repr().
The app refuses to start with missing or weak secrets.
"""
from functools import lru_cache
from typing import Literal

from cryptography.fernet import Fernet
from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict
from typing_extensions import Annotated


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    environment: Literal["development", "production", "test"] = "development"
    database_url: str = "sqlite:///./dev.db"

    jwt_secret: SecretStr
    encryption_keys: SecretStr
    blind_index_key: SecretStr

    app_url: str = "http://localhost:5173"
    cors_origins: Annotated[list[str], NoDecode] = []
    cookie_secure: bool = True
    ip_header: str = ""

    resend_api_key: SecretStr | None = None
    email_from: str = "Facility Soccer <no-reply@example.com>"

    access_token_minutes: int = 15
    refresh_token_days: int = 30
    mfa_token_minutes: int = 5
    reset_token_minutes: int = 30

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, v):
        if isinstance(v, str):
            return [o.strip().rstrip("/") for o in v.split(",") if o.strip()]
        return v

    @field_validator("resend_api_key", mode="before")
    @classmethod
    def _empty_is_none(cls, v):
        return v or None

    @field_validator("database_url")
    @classmethod
    def _psycopg_driver(cls, v: str) -> str:
        # Neon/Vercel hand out postgres:// or postgresql:// URLs; SQLAlchemy needs the driver name.
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix):]
        return v

    @field_validator("jwt_secret", "blind_index_key")
    @classmethod
    def _strong(cls, v: SecretStr) -> SecretStr:
        if len(v.get_secret_value()) < 32:
            raise ValueError("must be at least 32 characters; run scripts/gen_secrets.py")
        return v

    @field_validator("encryption_keys")
    @classmethod
    def _fernet_keys(cls, v: SecretStr) -> SecretStr:
        keys = [k.strip() for k in v.get_secret_value().split(",") if k.strip()]
        if not keys:
            raise ValueError("at least one Fernet key is required; run scripts/gen_secrets.py")
        for k in keys:
            Fernet(k)  # raises if the key is malformed
        return v

    @model_validator(mode="after")
    def _production_rules(self):
        if self.environment == "production":
            if self.database_url.startswith("sqlite"):
                raise ValueError("production needs a Postgres DATABASE_URL")
            if not self.cookie_secure:
                raise ValueError("COOKIE_SECURE must be true in production")
            if not self.app_url.startswith("https://"):
                raise ValueError("APP_URL must use https in production")
        return self

    @property
    def is_prod(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
