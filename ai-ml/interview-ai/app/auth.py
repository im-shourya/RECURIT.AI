"""Shared-secret check for calls from the backend (header X-Api-Key)."""

import hmac
import logging

from fastapi import Header, HTTPException

from app.config import get_settings

log = logging.getLogger("interview_ai.auth")


async def require_api_key(x_api_key: str = Header(default="")) -> None:
    s = get_settings()
    if not s.INTERVIEW_AI_API_KEY:
        if not s.open_access:
            log.error("INTERVIEW_AI_API_KEY is not set; refusing request")
            raise HTTPException(status_code=503, detail="Service not configured")
        return
    if not hmac.compare_digest(x_api_key.encode(), s.INTERVIEW_AI_API_KEY.encode()):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")
