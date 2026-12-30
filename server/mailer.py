"""Transactional e-mail through Resend (free plan: 3,000 e-mails/month)."""
import html
import logging

import httpx

from .config import get_settings

log = logging.getLogger("facility.mail")


def send_password_reset(to: str, username: str, link: str) -> None:
    s = get_settings()
    if not s.resend_api_key:
        if s.environment == "development":
            log.warning("RESEND_API_KEY not set. Password-reset link for @%s: %s", username, link)
        else:
            log.error("RESEND_API_KEY not set: password-reset e-mail was not sent")
        return
    safe_link = html.escape(link, quote=True)
    body = (
        f"<p>Olá, @{html.escape(username)}.</p>"
        f"<p>Recebemos um pedido para redefinir a sua senha. O link vale por {s.reset_token_minutes} minutos:</p>"
        f'<p><a href="{safe_link}">Escolher nova senha</a></p>'
        "<p>Se não foi você, ignore este e-mail: sua senha continua a mesma.</p>"
    )
    try:
        r = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {s.resend_api_key.get_secret_value()}"},
            json={"from": s.email_from, "to": [to], "subject": "Redefinir sua senha", "html": body},
            timeout=10,
        )
        r.raise_for_status()
    except httpx.HTTPError as e:  # never leak the API key or the address in logs
        log.error("Password-reset e-mail failed: %s", type(e).__name__)
