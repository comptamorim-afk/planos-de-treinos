"""Password hashing with Argon2id (memory-hard, the current OWASP recommendation)."""
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

_hasher = PasswordHasher()  # argon2id, t=3, m=64 MiB, p=4

# Used when the account does not exist, so a failed login takes the same time either way
# (otherwise response time would reveal which e-mails are registered).
_DUMMY_HASH = _hasher.hash("timing-equalizer-not-a-real-password")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


def password_problem(password: str, *, username: str = "", email: str = "") -> str | None:
    """Returns a message in Portuguese when the password is too weak, else None."""
    if len(password) < 10:
        return "A senha precisa ter pelo menos 10 caracteres."
    if len(password) > 128:
        return "A senha pode ter no máximo 128 caracteres."
    low = password.lower()
    if username and username.lower() in low:
        return "A senha não pode conter o nome de usuário."
    local = email.split("@")[0].lower() if email else ""
    if len(local) >= 4 and local in low:
        return "A senha não pode conter o seu e-mail."
    if len(set(password)) < 5:
        return "A senha é muito repetitiva."
    return None
