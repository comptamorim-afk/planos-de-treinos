"""Encryption at rest and keyed hashing.

* encrypt/decrypt: Fernet (AES-128-CBC + HMAC-SHA256) through MultiFernet, so keys can be
  rotated: put the new key first in ENCRYPTION_KEYS, keep the old ones after it.
* blind_index: HMAC-SHA256 of a normalized value. Lets us find a user by e-mail without
  storing the e-mail in plain text.
* token_hash: SHA-256 of high-entropy random tokens (refresh tokens, reset links).
"""
import hashlib
import hmac
import secrets
from functools import lru_cache

from cryptography.fernet import Fernet, MultiFernet

from ..config import get_settings


@lru_cache
def _fernet() -> MultiFernet:
    raw = get_settings().encryption_keys.get_secret_value()
    return MultiFernet([Fernet(k.strip()) for k in raw.split(",") if k.strip()])


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode("utf-8")).decode("ascii")


def decrypt(token: str) -> str:
    return _fernet().decrypt(token.encode("ascii")).decode("utf-8")


def blind_index(value: str, purpose: str) -> str:
    key = get_settings().blind_index_key.get_secret_value().encode()
    msg = f"{purpose}:{value.strip().lower()}".encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)
