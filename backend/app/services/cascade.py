"""
RECRUIT.AI — Deletion Cascades

PostgreSQL enforced these with ON DELETE CASCADE. MongoDB has no equivalent,
so every cascade the schema used to guarantee now lives here.

This is the main thing the move to MongoDB gives away, so it is deliberately
in one file rather than scattered through the routers: if a delete is added
elsewhere and forgets to come through here, orphaned documents are the result,
and the database will not object.

Embedded documents — submission, interview, email logs — need no handling.
They are part of the applicant document and go with it.

Ordering is children-first throughout. Deleting a parent first would leave
orphans behind if a later step fails, and an orphan is harder to find than a
parent that is still there.

Where the database supports transactions (a replica set) each cascade also
runs in one, so it is all-or-nothing; elsewhere the children-first order above
is what keeps a partial failure retryable.

Stored files are the exception: their keys are collected first, but the
objects are removed only after the documents are gone. A storage error must
not leave a record in place, and an orphaned object is recoverable where a
half-deleted candidate is not.
"""

import logging
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Optional
from uuid import UUID

from anyio import to_thread
from pydantic import BaseModel

from app import db
from app.models.documents import (
    Applicant,
    AuditLog,
    Drive,
    EmailOutbox,
    Notification,
    Organisation,
    PasswordResetToken,
    User,
)
from app.services import storage_service

log = logging.getLogger("recruit.cascade")


class _StoredFiles(BaseModel):
    """Only the fields that hold object keys, so transcripts are never loaded."""

    submission: Optional[dict[str, Any]] = None
    interview: Optional[dict[str, Any]] = None
    resume: Optional[dict[str, Any]] = None

    class Settings:
        projection = {
            "submission.file_url": 1,
            "interview.recording_url": 1,
            "interview.snapshots.key": 1,
            "resume.key": 1,
        }


class _MailIds(BaseModel):
    email_logs: list[dict[str, Any]] = []

    class Settings:
        projection = {"email_logs.outbox_id": 1}


def stored_file_keys(applicant: Applicant | _StoredFiles) -> list[str]:
    """Every object key an applicant's document points at."""
    submission, interview = applicant.submission, applicant.interview
    if isinstance(submission, BaseModel):
        submission = submission.model_dump()
    if isinstance(interview, BaseModel):
        interview = interview.model_dump()

    keys = [
        (submission or {}).get("file_url") or "",
        (interview or {}).get("recording_url") or "",
        (applicant.resume or {}).get("key") or "",
    ] +[snap.get("key") or "" for snap in (interview or {}).get("snapshots") or []]
    return [key for key in keys if key]


async def _keys_for(query) -> list[str]:
    keys: list[str] = []
    async for record in query.project(_StoredFiles):
        keys.extend(stored_file_keys(record))
    return keys


def _delete_all(keys: list[str]) -> int:
    """Blocking; run in a worker thread. Returns how many were left behind."""
    failed = 0
    for key in keys:
        try:
            storage_service.delete_object(key)
        except Exception as exc:
            failed += 1
            log.error(
                "stored file left behind after deletion",
                extra={"key": key, "error": type(exc).__name__},
            )
    return failed


async def delete_stored_files(keys: Iterable[str]) -> int:
    """
    Best-effort removal of stored objects. Never raises.

    boto3 is synchronous, so the deletes run in a worker thread rather than
    stalling the event loop for every other request. Returns the number that
    could not be removed.
    """
    keys = list(keys)
    if not keys:
        return 0
    return await to_thread.run_sync(_delete_all, keys)


# Promised in the privacy policy; the S3 lifecycle rule is only a backstop.
SNAPSHOT_RETENTION = timedelta(days=60)


async def purge_old_snapshots(limit: int = 50) -> int:
    """
    Delete interview photos older than SNAPSHOT_RETENTION, files first. A row
    whose files could not all be deleted keeps its references and is retried
    on the next sweep. Returns the number of snapshots removed.
    """
    # Snapshot times are stored as UTC ISO strings, so they compare as text.
    cutoff = (datetime.now(timezone.utc) - SNAPSHOT_RETENTION).isoformat()
    rows = await Applicant.find(
        {"interview.snapshots": {"$elemMatch": {"at": {"$lt": cutoff}}}}
    ).limit(limit).to_list()
    removed = 0
    for row in rows:
        old = [s for s in row.interview.snapshots if (s.get("at") or "") < cutoff]
        if await delete_stored_files(s["key"] for s in old if s.get("key")):
            continue
        await Applicant.find_one(Applicant.id == row.id).update(
            {"$pull": {"interview.snapshots": {"at": {"$lt": cutoff}}}})
        removed += len(old)
    return removed


@asynccontextmanager
async def _atomic():
    """A transaction session on a replica set, else None (children-first order applies)."""
    if not db.transactions_supported:
        yield None
        return
    async with await db.get_client().start_session() as session:
        async with session.start_transaction():  # Motor: not awaited
            yield session


async def delete_drive(drive: Drive) -> int:
    """
    Delete a drive and every applicant under it.

    Returns how many applicants went with it, so the caller can record that in
    the audit entry.
    """
    keys = await _keys_for(Applicant.find(Applicant.drive_id == drive.id))
    # The outbox holds candidates' names and addresses, so it goes with them.
    mail = [
        entry["outbox_id"]
        async for row in Applicant.find(Applicant.drive_id == drive.id).project(_MailIds)
        for entry in row.email_logs
        if entry.get("outbox_id")
    ]

    async with _atomic() as session:
        await EmailOutbox.find({"_id": {"$in": mail}}).delete(session=session)
        result = await Applicant.find(Applicant.drive_id == drive.id).delete(session=session)
        removed = getattr(result, "deleted_count", 0) or 0
        await Notification.find(Notification.drive_id == drive.id).delete(session=session)
        await drive.delete(session=session)
    await delete_stored_files(keys)
    log.info(
        "drive deleted",
        extra={
            "drive_id": str(drive.id),
            "applicants_deleted": removed,
            "stored_files": len(keys),
        },
    )
    return removed


async def delete_organisation(org: Organisation) -> dict[str, int]:
    """
    Delete an organisation and everything beneath it.

    The audit log goes too. It outlives individual applicants on purpose, but
    not the organisation itself: once the account is gone there is nobody left
    with the standing to read it, and keeping it would mean retaining records
    about people after the controller has been removed.
    """
    counts: dict[str, int] = {}

    keys = await _keys_for(Applicant.find(Applicant.org_id == org.id))
    if org.logo_url:
        # delete_object ignores anything that is not one of our keys, so a
        # logo supplied as a plain URL is left alone.
        keys.append(org.logo_url)

    async with _atomic() as session:
        for label, query in (
            ("applicants", Applicant.find(Applicant.org_id == org.id)),
            ("drives", Drive.find(Drive.org_id == org.id)),
            ("reset_tokens", PasswordResetToken.find(PasswordResetToken.org_id == org.id)),
            ("audit_entries", AuditLog.find(AuditLog.org_id == org.id)),
            ("notifications", Notification.find(Notification.org_id == org.id)),
            ("outbox", EmailOutbox.find(EmailOutbox.org_id == org.id)),
            ("users", User.find(User.org_id == org.id)),
        ):
            result = await query.delete(session=session)
            counts[label] = getattr(result, "deleted_count", 0) or 0
        await org.delete(session=session)
    await delete_stored_files(keys)
    counts["stored_files"] = len(keys)
    log.info("organisation deleted", extra={"org_id": str(org.id), **counts})
    return counts


async def delete_applicant_notifications(applicant_id: UUID, session=None) -> None:
    """
    Remove the notifications that name a candidate.

    They carry the candidate's name, so leaving them would undo an erasure
    request for as long as they lasted.
    """
    await Notification.find(Notification.applicant_id == applicant_id).delete(session=session)


async def delete_applicant_outbox(applicant: Applicant, session=None) -> None:
    """Remove the queued and sent mail rows, which hold the candidate's email and name."""
    ids = [e.outbox_id for e in applicant.email_logs if e.outbox_id]
    if ids:
        await EmailOutbox.find({"_id": {"$in": ids}}).delete(session=session)


async def delete_applicant(applicant: Applicant) -> None:
    """Erase an applicant with their notifications and queued mail, all or nothing where supported."""
    async with _atomic() as session:
        await delete_applicant_notifications(applicant.id, session)
        await delete_applicant_outbox(applicant, session)
        await applicant.delete(session=session)


async def delete_user(user: User) -> None:
    """
    Remove a member.

    Their outstanding reset tokens go with them: an invitation or reset link
    still sitting in an inbox must stop working the moment access is revoked,
    otherwise removal is reversible by whoever holds the link.
    """
    await PasswordResetToken.find(PasswordResetToken.user_id == user.id).delete()
    await user.delete()
    log.info("user deleted", extra={"user_id": str(user.id)})


async def count_orphans() -> dict[str, int]:
    """
    Count documents whose parent no longer exists.

    Diagnostic only. The database cannot enforce these relationships any more,
    so this is how a bug that skips the cascades above becomes visible instead
    of silently accumulating.

    Each count is one aggregation that joins every child to its parent by id
    inside MongoDB and returns a single number. Nothing is loaded into this
    process, so it stays usable on a large deployment. The earlier version
    built id sets from whole collections in memory.
    """
    return {
        "drives": await _count_missing_parent(Drive, "org_id", Organisation),
        "applicants": await _count_missing_parent(Applicant, "drive_id", Drive),
        "users": await _count_missing_parent(User, "org_id", Organisation),
    }


async def _count_missing_parent(child, field: str, parent) -> int:
    """How many `child` documents point, through `field`, at no `parent`."""
    rows = await child.find_all().aggregate([
        # Only the reference travels through the rest of the pipeline.
        {"$project": {field: 1}},
        {"$lookup": {
            "from": parent.get_settings().name,
            "localField": field,
            "foreignField": "_id",
            "as": "parent",
        }},
        {"$match": {"parent": {"$size": 0}}},
        {"$count": "n"},
    ]).to_list()
    return rows[0]["n"] if rows else 0
