"""
RECRUIT.AI — Main Application Entry Point
Registers routers, configures CORS, and manages the MongoDB connection.
"""

import asyncio
import logging
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware

from app import db, integrations
from app.config import get_settings
from app.error_tracking import configure_error_tracking
from app.logging_config import configure_logging
from app.routers import (
    analytics, applicant_admin, applicants, audit, auth, drives, interviews, notifications,
    oauth, team, webhooks,
)
from app.security_headers import SecurityHeadersMiddleware
from app.services import email_outbox, email_service, rate_limit

settings = get_settings()

configure_logging()
configure_error_tracking()
log = logging.getLogger("recruit.startup")


@asynccontextmanager
async def lifespan(app: FastAPI):
    log.info("starting up", extra={"environment": settings.ENVIRONMENT})

    # Opens the connection pool and creates the indexes declared on each
    # document. Those indexes are what still enforce the uniqueness rules that
    # used to be table constraints, so this is not optional setup.
    await db.connect()
    log.info("database ready; indexes applied")
    # Background so a large backfill cannot outlast the host's start timeout.
    migration_task = asyncio.create_task(db.migrate())

    if settings.is_production and not email_service.is_configured():
        log.error(
            "RESEND_API_KEY or RESEND_FROM_EMAIL is not set: no email will be "
            "sent, and every message will be recorded as failed"
        )

    if settings.is_production and not rate_limit.uses_redis():
        logging.getLogger("recruit.ratelimit").error(
            "REDIS_URL is unset or unreachable: rate limits are per-process, "
            "so with N workers every limit (sign-in included) is N times looser"
        )

    sweeper_stop = asyncio.Event()
    sweeper_task = None
    if settings.OUTBOX_SWEEPER_ENABLED:
        sweeper_task = asyncio.create_task(email_outbox.run_sweeper(sweeper_stop))
        log.info("email outbox sweeper started")

    yield

    if sweeper_task is not None:
        sweeper_stop.set()
        try:
            # Bounded so a stuck sweep cannot hold shutdown open indefinitely.
            await asyncio.wait_for(sweeper_task, timeout=5)
        except (asyncio.TimeoutError, asyncio.CancelledError):
            sweeper_task.cancel()

    migration_task.cancel()
    await db.disconnect()
    log.info("shutting down")


def docs_urls(production: bool) -> dict:
    """
    Where the interactive docs and schema are served, or nowhere.

    In production they are free reconnaissance: every route, model and field
    name, readable by anyone. Local development keeps them.
    """
    if production:
        return {"docs_url": None, "redoc_url": None, "openapi_url": None}
    return {"docs_url": "/docs", "redoc_url": "/redoc", "openapi_url": "/openapi.json"}


app = FastAPI(
    title="RECRUIT.AI",
    description="AI-assisted hiring platform for companies and teams",
    version="1.1.0",
    lifespan=lifespan,
    **docs_urls(settings.is_production),
)


# ── CORS ──
# "*" cannot be combined with allow_credentials: the CORS spec forbids a
# wildcard on a credentialed response, so browsers reject every such request.
_origins = [o.strip() for o in settings.CORS_ALLOWED_ORIGINS.split(",") if o.strip()]

if "*" in _origins:
    raise RuntimeError(
        "CORS_ALLOWED_ORIGINS cannot be '*': a wildcard origin is invalid on "
        "credentialed requests and browsers will reject it. List the exact "
        "origins instead, comma-separated."
    )

app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
)

@app.middleware("http")
async def request_id(request: Request, call_next):
    """One ID per request, kept from the caller if sent, passed on to the AI services."""
    rid = request.headers.get("x-request-id", "")[:64] or uuid.uuid4().hex
    token = integrations.request_id.set(rid)
    try:
        response = await call_next(request)
    finally:
        integrations.request_id.reset(token)
    response.headers["X-Request-ID"] = rid
    return response


# Added after CORS, so it wraps it and CORS preflight responses carry the
# headers too.
app.add_middleware(
    SecurityHeadersMiddleware,
    production=settings.ENVIRONMENT.strip().lower() == "production",
)


# ── Routers ──
app.include_router(auth.router, prefix="/api")
app.include_router(oauth.router, prefix="/api")
app.include_router(drives.router, prefix="/api")
app.include_router(applicants.router, prefix="/api")
app.include_router(applicant_admin.router, prefix="/api")
app.include_router(interviews.router, prefix="/api")
app.include_router(analytics.router, prefix="/api")
app.include_router(audit.router, prefix="/api")
app.include_router(team.router, prefix="/api")
app.include_router(notifications.router, prefix="/api")
app.include_router(webhooks.router, prefix="/api")


# ── Health ──
@app.get("/", tags=["Health"])
def root():
    return {
        "service": "RECRUIT.AI Backend",
        "status": "running",
        "version": app.version,
        "docs": app.docs_url,
    }


@app.get("/health", tags=["Health"])
async def health_check(response: Response):
    """
    Liveness plus a real dependency check.

    This used to return healthy unconditionally, so it stayed green while the
    database was unreachable — exactly when an orchestrator most needs to
    know.
    """
    checks = {"database": "ok"}
    healthy = True

    try:
        await db.ping()
    except Exception as exc:
        # The reason is logged; the response stays generic so an
        # unauthenticated probe cannot read connection strings back.
        healthy = False
        checks["database"] = "unavailable"
        logging.getLogger("recruit.health").error(
            "database health check failed", extra={"error": type(exc).__name__}
        )

    if not healthy:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    return {"status": "healthy" if healthy else "degraded", "checks": checks}
