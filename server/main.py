import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from .config import get_settings
from .routers import auth, drills, me

log = logging.getLogger("facility")
MAX_BODY = 256 * 1024  # bytes; the biggest legit payload is a ~60 KB profile photo
MAX_DRILL = 1024 * 1024  # drills have as many steps as the coach wants: this is some 800 steps of an 11 x 11

SECURITY_HEADERS = {
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cache-Control": "no-store",  # API answers carry personal data: never cache them
}


class SecurityMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        length = request.headers.get("content-length")
        if length and (not length.isdigit() or int(length) > (MAX_DRILL if request.url.path.startswith("/api/drills") else MAX_BODY)):
            return JSONResponse({"detail": "Conteúdo grande demais."}, status_code=413)
        response = await call_next(request)
        for k, v in SECURITY_HEADERS.items():
            response.headers.setdefault(k, v)
        return response


def create_app() -> FastAPI:
    s = get_settings()  # fails fast on missing/weak secrets
    app = FastAPI(
        title="Facility Soccer API",
        docs_url=None if s.is_prod else "/api/docs",
        redoc_url=None,
        openapi_url=None if s.is_prod else "/api/openapi.json",
    )

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        # Short message for the form; no echo of the submitted values (could be a password).
        first = exc.errors()[0] if exc.errors() else {}
        msg = str(first.get("msg", "Dados inválidos.")).removeprefix("Value error, ")
        field = ".".join(str(p) for p in first.get("loc", [])[1:])
        return JSONResponse({"detail": msg, "field": field}, status_code=422)

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, exc: Exception):
        log.exception("Unhandled error")
        return JSONResponse({"detail": "Erro inesperado. Tente de novo."}, status_code=500)

    app.add_middleware(SecurityMiddleware)
    if s.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=s.cors_origins,  # explicit list, never "*" together with credentials
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
            allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
        )

    app.include_router(auth.router)
    app.include_router(me.router)
    app.include_router(drills.router)

    @app.get("/api/health")
    def health() -> dict:
        return {"ok": True}

    return app


app = create_app()
