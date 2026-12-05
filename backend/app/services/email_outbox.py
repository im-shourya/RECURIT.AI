"""
RECRUIT.AI — Email Outbox

Durability layer in front of the Resend transport.

Every outbound message is written to `email_outbox` before delivery is
attempted, so the *intent* to send survives a process restart even when the
send itself does not. A sweeper retries anything still pending.

Delivery is claimed atomically (pending -> sending with a lease), so several
workers never send the same row twice. This is not a full job queue, but it
closes the failure that actually mattered: an email
silently vanishing with no record it was ever attempted. For a result
notification or a password-reset link that is the worst possible outcome.
"""

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID

from app.config import get_settings
from app.models.documents import (
    Applicant, Drive, DriveStatus, EmailOutbox, EmailStatus, utc_today,
)

settings = get_settings()
log = logging.getLogger("recruit.outbox")

# Give up after this many tries and leave the row as `failed` for inspection,
# rather than retrying a permanently bad address forever.
MAX_ATTEMPTS = 5

# A worker that dies mid-send leaves the row "sending"; after this it can be
# claimed again.
LEASE_SECONDS = 300


async def enqueue(
    *,
    to_email: str,
    subject: str,
    html: str,
    text: str,
    outbox_id: Optional[UUID] = None,
    org_id: Optional[UUID] = None,
) -> EmailOutbox:
    """
    Record an outbound email as pending.

    Written immediately and independently of anything else in flight: the
    decision it notifies the candidate about has usually already been saved,
    so the record of intent must not depend on the rest of the request.

    `outbox_id` is supplied when an applicant's email log already names this
    message, so the outcome can be written back to that entry.
    """
    row = EmailOutbox(
        to_email=to_email, subject=subject, html=html, text=text,
        status=EmailStatus.PENDING, org_id=org_id,
    )
    if outbox_id is not None:
        row.id = outbox_id
    await row.insert()
    return row


async def _record_outcome_on_applicant(row: EmailOutbox) -> None:
    """
    Copy a delivery outcome onto the applicant email-log entry that names it.

    Only mail to candidates has such an entry; for anything else this matches
    nothing. A targeted positional update rather than load-and-save, so it
    cannot overwrite a concurrent change to the rest of the applicant.
    """
    try:
        await Applicant.find({"email_logs.outbox_id": row.id}).update(
            {
                "$set": {
                    "email_logs.$.status": row.status.value,
                    "email_logs.$.sent_at": row.sent_at,
                    "email_logs.$.provider_message_id": row.provider_message_id,
                }
            }
        )
    except Exception as exc:
        log.error(
            "could not record delivery on the email log",
            extra={"outbox_id": str(row.id), "error": type(exc).__name__},
        )


async def deliver(row_id) -> bool:
    """Attempt one delivery and record the outcome. Never raises."""
    # Imported here rather than at module scope: email_service imports this
    # module, so a top-level import would be circular.
    from app.services.email_service import SKIPPED_NO_CONFIG, send_email

    try:
        now = datetime.now(timezone.utc)
        claimed = await EmailOutbox.find_one(
            {
                "_id": row_id,
                "$or": [
                    {"status": EmailStatus.PENDING.value},
                    {
                        "status": EmailStatus.SENDING.value,
                        "claimed_at": {"$lt": now - timedelta(seconds=LEASE_SECONDS)},
                    },
                ],
            }
        ).update({"$set": {"status": EmailStatus.SENDING.value, "claimed_at": now},
                  "$inc": {"attempts": 1}})
        # Missing, already sent, or being sent by another worker: nothing to do.
        if not claimed or claimed.modified_count != 1:
            return True
        row = await EmailOutbox.get(row_id)

        result = await send_email(
            to_email=row.to_email, subject=row.subject, html=row.html, text=row.text
        )

        if result == "failed":
            row.last_error = "transport reported failure"
            # Back off exponentially: delay, 2x, 4x ...
            row.status = EmailStatus.PENDING
            row.next_attempt_at = now + timedelta(
                seconds=settings.OUTBOX_RETRY_DELAY_SECONDS * 2 ** (row.attempts - 1)
            )
            if row.attempts >= MAX_ATTEMPTS:
                row.status = EmailStatus.FAILED
                log.error(
                    "giving up on email after repeated failures",
                    extra={"outbox_id": str(row.id), "attempts": row.attempts},
                )
            await row.save()
            if row.status == EmailStatus.FAILED:
                await _record_outcome_on_applicant(row)
            return False

        if result == SKIPPED_NO_CONFIG and settings.is_production:
            # In production a missing key is a misconfiguration, not a quiet
            # local machine. Recording it as sent would show a clean delivery
            # history while candidates received nothing.
            row.status = EmailStatus.FAILED
            row.last_error = "Resend is not configured"
            log.error("email failed: Resend is not configured", extra={"outbox_id": str(row.id)})
            await row.save()
            await _record_outcome_on_applicant(row)
            return False

        # Elsewhere a skip counts as delivered: there is no provider to retry
        # against, so leaving it pending would accumulate documents forever on
        # a machine that simply has no email configured.
        row.status = EmailStatus.SENT
        row.sent_at = datetime.now(timezone.utc)
        row.provider_message_id = result
        # Delivered: the rendered body is no longer needed, and is the largest
        # (and most personal) field in the row. Pending/failed rows keep it to resend.
        row.html = ""
        row.text = ""
        await row.save()
        await _record_outcome_on_applicant(row)
        return True
    except Exception as exc:
        log.error("outbox delivery raised", extra={"error": type(exc).__name__})
        return False


async def sweep_once(limit: int = 20) -> int:
    """Retry pending documents. Returns how many were attempted."""
    try:
        cutoff = datetime.now(timezone.utc) - timedelta(
            seconds=settings.OUTBOX_RETRY_DELAY_SECONDS
        )
        lease_cutoff = datetime.now(timezone.utc) - timedelta(seconds=LEASE_SECONDS)
        # A worker that died on the final attempt leaves the row "sending"
        # with no attempts left; close it out as failed.
        stuck = await EmailOutbox.find(
            {"status": EmailStatus.SENDING.value, "claimed_at": {"$lt": lease_cutoff}},
            EmailOutbox.attempts >= MAX_ATTEMPTS,
        ).to_list()
        for row in stuck:
            row.status = EmailStatus.FAILED
            row.last_error = "worker stopped during the final attempt"
            await row.save()
            await _record_outcome_on_applicant(row)

        rows = (
            await EmailOutbox.find(
                {"$or": [
                    {"status": EmailStatus.PENDING.value},
                    {"status": EmailStatus.SENDING.value,
                     "claimed_at": {"$lt": lease_cutoff}},
                ]},
                EmailOutbox.attempts < MAX_ATTEMPTS,
                EmailOutbox.created_at < cutoff,
                {"$or": [{"next_attempt_at": None},
                         {"next_attempt_at": {"$lte": datetime.now(timezone.utc)}}]},
            )
            .sort(EmailOutbox.created_at)
            .limit(limit)
            .to_list()
        )
        ids = [r.id for r in rows]
    except Exception as exc:
        log.error("outbox sweep query failed", extra={"error": type(exc).__name__})
        return 0

    for row_id in ids:
        await deliver(row_id)

    if ids:
        log.info("outbox sweep completed", extra={"attempted": len(ids)})
    return len(ids)


async def close_expired_drives() -> None:
    """Close active drives past their apply deadline, so unopened ones do not stay "active"."""
    # shortcut: runs only when OUTBOX_SWEEPER_ENABLED; give it its own loop if the sweeper is ever off.
    await Drive.find(
        Drive.status == DriveStatus.ACTIVE, Drive.apply_deadline < utc_today()
    ).update({"$set": {"status": DriveStatus.CLOSED.value}})


async def run_sweeper(stop: asyncio.Event) -> None:
    """
    Periodically retry pending mail until asked to stop.

    Failures are swallowed and the loop continues: a sweeper that dies on one
    bad row would silently stop retrying everything behind it.
    """
    while not stop.is_set():
        try:
            await sweep_once()
            await close_expired_drives()
            from app.routers.applicants import analyse_pending, screen_pending  # late: routers import this module
            await analyse_pending()
            await screen_pending()
            from app.services import cascade, resume  # late, like the routers above
            await resume.parse_pending()
            await resume.purge_expired()
            await cascade.purge_old_snapshots()
        except Exception as exc:
            log.error("outbox sweeper iteration failed", extra={"error": type(exc).__name__})

        try:
            await asyncio.wait_for(
                stop.wait(), timeout=settings.OUTBOX_SWEEP_INTERVAL_SECONDS
            )
        except asyncio.TimeoutError:
            continue
