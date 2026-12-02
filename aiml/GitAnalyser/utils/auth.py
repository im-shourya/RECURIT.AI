"""Shared-secret check for service-to-service calls (header X-Api-Key)."""
import hmac
import os

from fastapi import HTTPException
from starlette.requests import HTTPConnection

from utils.logger import get_logger

logger = get_logger(__name__)


def _is_production() -> bool:
    env = (os.getenv("ENVIRONMENT") or os.getenv("RAILWAY_ENVIRONMENT") or "").lower()
    return env in ("production", "prod")


async def require_api_key(conn: HTTPConnection) -> None:
    """Works for both HTTP routes and the websocket route."""
    expected = os.getenv("GITANALYSER_API_KEY")
    if not expected:
        if _is_production():
            logger.error("GITANALYSER_API_KEY is not set in production; refusing request")
            raise HTTPException(status_code=503, detail="Service not configured")
        logger.warning("GITANALYSER_API_KEY not set; endpoints are open (development only)")
        return
    supplied = conn.headers.get("x-api-key", "")
    if not hmac.compare_digest(supplied.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")
