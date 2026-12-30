"""Prints fresh secrets for .env (local) or for the Vercel dashboard (production).

Usage:  python scripts/gen_secrets.py
Use different values in each environment, and never commit them.
"""
import secrets

from cryptography.fernet import Fernet

print(f"JWT_SECRET={secrets.token_urlsafe(48)}")
print(f"ENCRYPTION_KEYS={Fernet.generate_key().decode()}")
print(f"BLIND_INDEX_KEY={secrets.token_urlsafe(48)}")
