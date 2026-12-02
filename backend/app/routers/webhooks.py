"""
RECRUIT.AI — Webhooks Router
POST /webhooks/resend — Resend delivery events (bounced, complained)

Not session-authenticated; every call must carry a valid Svix signature
(the scheme Resend documents), made with RESEND_WEBHOOK_SECRET.
"""

import base64
import hashlib
import hmac
import logging
import time

from fastapi import APIRouter, Depends, HTTPException, Request

from app.config import get_settings
from app.models.documents import EmailOutbox, EmailStatus
from app.services.email_outbox import _record_outcome_on_applicant
from app.services.rate_limit import RateLimit

router = APIRouter(prefix="/webhooks", tags=["Webhooks"])
log = logging.getLogger("recruit.webhooks")

TOLERANCE_SECONDS = 300
MAX_BODY_BYTES = 64 * 1024
_EVENTS = {"email.bounced": EmailStatus.BOUNCED, "email.complained": EmailStatus.COMPLAINED}


def _verify(secret: str, msg_id: str, timestamp: str, signatures: str, body: bytes) -> bool:
    try:
        if abs(time.time() - int(timestamp)) > TOLERANCE_SECONDS:
            return False
        key = base64.b64decode(secret.removeprefix("whsec_"))
    except ValueError:
        return False
    signed = f"{msg_id}.{timestamp}.".encode() + body
    expected = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()
    return any(
        hmac.compare_digest(expected, part.partition(",")[2]) for part in signatures.split()
    )


@router.post(
    "/resend",
    status_code=204,
    dependencies=[Depends(RateLimit("resend_webhook", limit=300, window_seconds=60))],
)
async def resend_event(request: Request):
    secret = get_settings().RESEND_WEBHOOK_SECRET
    if not secret:
        raise HTTPException(status_code=503, detail="Webhook is not configured")
    body = await request.body()
    h = request.headers
    if len(body) > MAX_BODY_BYTES or not _verify(
        secret, h.get("svix-id", ""), h.get("svix-timestamp", ""),
        h.get("svix-signature", ""), body,
    ):
        raise HTTPException(status_code=401, detail="Invalid signature")

    try:
        event = await request.json()
        status = _EVENTS.get(event.get("type"))
        message_id = event["data"]["email_id"]
    except (ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(status_code=400, detail="Malformed event")
    if status is None or not isinstance(message_id, str) or not message_id:
        return None  # delivered, opened, etc.: nothing to record

    row = await EmailOutbox.find_one(EmailOutbox.provider_message_id == message_id)
    if row is None:
        return None
    row.status = status
    row.last_error = f"Resend reported {status.value}"
    await row.save()
    await _record_outcome_on_applicant(row)
    log.warning("email %s", status.value, extra={"outbox_id": str(row.id)})
    return None
