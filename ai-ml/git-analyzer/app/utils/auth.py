"""Shared-secret check for service-to-service calls (header X-Api-Key)."""
import hmac
import os

from fastapi import HTTPException
from starlette.requests import HTTPConnection

from app.utils.logger import get_logger

logger = get_logger(__name__)


def _is_open_mode_allowed() -> bool:
    """Fail closed: open access only when ENVIRONMENT is explicitly development or test."""
    return (os.getenv("ENVIRONMENT") or "").lower() in ("development", "test")


async def require_api_key(conn: HTTPConnection) -> None:
    """Works for both HTTP routes and the websocket route."""
    expected = os.getenv("GITANALYSER_API_KEY")
    if not expected:
        if not _is_open_mode_allowed():
            logger.error("GITANALYSER_API_KEY is not set; refusing request")
            raise HTTPException(status_code=503, detail="Service not configured")
        logger.warning("GITANALYSER_API_KEY not set; endpoints are open (development/test only)")
        return
    supplied = conn.headers.get("x-api-key", "")
    if not hmac.compare_digest(supplied.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")
