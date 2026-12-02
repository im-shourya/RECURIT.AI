"""
Rate limiting middleware for FastAPI.
Prevents API abuse and ensures fair resource allocation.
"""
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from fastapi import Request
import hmac
import os


def rate_limit_key(request: Request) -> str:
    """Per end user when a caller with a valid API key names one in X-Client-Id, else per IP."""
    expected = os.getenv("GITANALYSER_API_KEY")
    client_id = request.headers.get("x-client-id", "").strip()[:128]
    supplied = request.headers.get("x-api-key", "")
    if expected and client_id and hmac.compare_digest(supplied.encode(), expected.encode()):
        return f"client:{client_id}"
    return get_remote_address(request)


# Initialize rate limiter
limiter = Limiter(
    key_func=rate_limit_key,
    default_limits=[f"{os.getenv('RATE_LIMIT_PER_MINUTE', '10')}/minute"]
)


def get_limiter():
    """Get the rate limiter instance."""
    return limiter
