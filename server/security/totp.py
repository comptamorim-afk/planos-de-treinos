"""Two-factor authentication: TOTP (Google Authenticator, Authy, 1Password...) + recovery codes."""
import re
import secrets
import time

import pyotp

from .crypto import blind_index

ISSUER_NAME = "Facility Soccer"
_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"  # no 0/o/1/l/i, easy to copy by hand


def new_secret() -> str:
    return pyotp.random_base32()  # 160 bits


def provisioning_uri(secret: str, account: str) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=account, issuer_name=ISSUER_NAME)


def verify(secret: str, code: str, last_step: int | None) -> int | None:
    """Checks a 6-digit code, accepting one 30 s step of clock drift either way.

    Returns the matched time step, or None. A step that was already used (<= last_step)
    is refused, so an intercepted code cannot be replayed.
    """
    code = re.sub(r"\s", "", code or "")
    if not re.fullmatch(r"\d{6}", code):
        return None
    totp = pyotp.TOTP(secret)
    now_step = int(time.time()) // totp.interval
    for step in (now_step - 1, now_step, now_step + 1):
        if last_step is not None and step <= last_step:
            continue
        if secrets.compare_digest(totp.generate_otp(step), code):
            return step
    return None


def new_recovery_codes(n: int = 10) -> list[str]:
    def one() -> str:
        raw = "".join(secrets.choice(_ALPHABET) for _ in range(10))
        return f"{raw[:5]}-{raw[5:]}"
    return [one() for _ in range(n)]


def recovery_hash(code: str) -> str:
    normalized = re.sub(r"[^a-z0-9]", "", (code or "").lower())
    return blind_index(normalized, "recovery")


def looks_like_recovery_code(code: str) -> bool:
    return bool(re.fullmatch(r"[a-z0-9]{5}-?[a-z0-9]{5}", (code or "").strip().lower()))
