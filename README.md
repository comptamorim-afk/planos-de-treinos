# Facility Soccer

Platform for soccer coaches, schools/clubs and arenas. Phase 1 (this code): accounts and security.
The original training site (static HTML/JS + Supabase) lives in `legacy/` as a reference only; its features are ported in phase 2.
The `main` branch still holds and serves that original site until this platform is ready.

- `web/`: React + Vite + TypeScript front end
- `server/`: FastAPI (Python) API, SQLAlchemy, Alembic migrations in `migrations/`
- `api/index.py`: Vercel entry point for the API
- `tests/`: API tests (pytest)
- `legacy/`: the original site, kept for reference

## Run locally

Needs Python 3.12+ and Node 20+.

```bash
python -m venv .venv
.venv/Scripts/pip install -r requirements-dev.txt      # macOS/Linux: .venv/bin/pip
cp .env.example .env
python scripts/gen_secrets.py                           # paste the 3 lines into .env
.venv/Scripts/alembic upgrade head                      # creates dev.db (SQLite)
.venv/Scripts/python -m uvicorn server.main:app --port 8000

cd web && npm install && npm run dev                    # http://localhost:5173
```

Without `RESEND_API_KEY`, the password-reset link is printed in the API console (development only).
Tests: `.venv/Scripts/python -m pytest`.

## Deploy (Vercel + Neon Postgres, free tiers)

1. Push the repo to GitHub and import it in Vercel (root directory = repository root; `vercel.json` does the rest).
2. In Vercel > Storage, add a **Neon** Postgres database. It sets `DATABASE_URL` for you (use the pooled URL).
3. In Vercel > Settings > Environment Variables, set, with values from `python scripts/gen_secrets.py`
   (new values, different from your local ones):
   `ENVIRONMENT=production`, `JWT_SECRET`, `ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`,
   `APP_URL=https://your-domain`, `IP_HEADER=x-forwarded-for`, `RESEND_API_KEY`, `EMAIL_FROM`.
4. Create the tables from your machine, pointing at Neon:
   `DATABASE_URL="postgresql://..." ENVIRONMENT=production ... alembic upgrade head`
   (run it again after every change that adds a migration).
5. **Back up `ENCRYPTION_KEYS` and `BLIND_INDEX_KEY` in a password manager.** If they are lost, e-mails,
   photos and 2FA secrets in the database can no longer be read and nobody can log in by e-mail.

## Security

| Area | What is done |
|---|---|
| Secrets | Only in environment variables (`.env` is git-ignored). Held as `SecretStr`, never logged. The app refuses to start with missing or weak keys, or with SQLite/http in production. |
| Passwords | Argon2id, at least 10 characters, cannot contain the username or e-mail. Hashes are upgraded on login when parameters change. |
| Encryption at rest | E-mail, profile photo and 2FA secret are encrypted (Fernet: AES + HMAC) before reaching the database. E-mail lookups use an HMAC "blind index". Keys can be rotated: put the new key first in `ENCRYPTION_KEYS`. |
| Tokens | Access token: JWT valid 15 min, kept only in memory. Refresh token: random, stored hashed, in an `httpOnly` + `Secure` + `SameSite=Strict` cookie limited to `/api/auth`, rotated on every use; reuse of an old token kills the session. Password change/reset logs out every device. |
| Two-factor (2FA) | TOTP (any authenticator app), QR generated in the browser, a used code cannot be replayed, 10 single-use recovery codes (stored hashed). Enabling needs the password; disabling needs password + code. |
| Rate limiting | Stored in Postgres (works across serverless instances). Login: 5/min per IP+account, 30/15 min per IP; account locks 15 min after 10 failures. 2FA: 5 codes per 5 min. Sign-up: 5/hour per IP. Password reset: 3/hour per e-mail. |
| Enumeration | Wrong password and unknown e-mail give the same answer in the same time; "forgot password" answers the same for any e-mail. |
| Web | CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, no referrer, 256 KB body limit, CSRF header check on cookie routes, API docs off in production, photo checked as real JPEG. |

Not done yet: e-mail verification on sign-up, breached-password check (Have I Been Pwned), audit log.
