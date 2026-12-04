"""
Résumés from the apply form: queue, parse in the background, expire.

Reading the file, scrubbing contact details and parsing are done by the
interview AI service (ai-ml/interview-ai); this module only keeps the queue
and the stored file.

The résumé is advisory. It gives recruiters an ATS keyword match and gives the
interviewer real experience to ask about; it never ranks or screens anyone
(screen_fit does not read it). Contact details are scrubbed before anything is
stored, and the scrubbed text itself is deleted once parsing ends.
"""

import logging
from datetime import datetime, timedelta, timezone

from anyio import to_thread

from app.integrations import interview_ai
from app.models.documents import Applicant, Drive, DriveStatus
from app.services import storage_service

log = logging.getLogger("recruit.resume")

MAX_BYTES = storage_service.MAX_RESUME_BYTES
PARSE_ATTEMPTS = 3
RETENTION = timedelta(days=90)
UNREADABLE = "We couldn't read that file; upload a text-based PDF or a Word document"
MAGIC = {".pdf": b"%PDF", ".docx": b"PK\x03\x04"}


def extension(filename: str) -> str:
    """'.pdf' or '.docx' from the client's filename, else ''."""
    name = (filename or "").strip().lower()
    return next((ext for ext in MAGIC if name.endswith(ext)), "")


async def parse_pending(limit: int = 5) -> int:
    """Parse queued résumés: one model call each. Never raises per row."""
    rows = await Applicant.find({"resume.status": "queued"}).limit(limit).to_list()
    for row in rows:
        try:
            resume = dict(row.resume)
            drive = await Drive.get(row.drive_id)
            result = await interview_ai.parse_resume(drive, resume.get("text", "")) if drive else None
            resume["attempts"] = resume.get("attempts", 0) + 1
            if result:
                resume.update(status="parsed", **result)
            elif resume["attempts"] >= PARSE_ATTEMPTS:
                resume["status"] = "failed"
            if resume["status"] != "queued":
                resume.pop("text", None)
            await Applicant.find_one(Applicant.id == row.id).update({"$set": {"resume": resume}})
        except Exception as exc:
            log.error("resume parsing failed", extra={"error": type(exc).__name__})
    return len(rows)


async def purge_expired(limit: int = 50) -> int:
    """Delete résumé files for drives closed more than RETENTION ago. Parsed data stays."""
    now = datetime.now(timezone.utc)
    # Stamped here rather than at each close path, so every way a drive closes
    # (manual, edit, deadline, sweeper) starts the clock, and reopening stops it.
    await Drive.find(Drive.status == DriveStatus.CLOSED, {"closed_at": None}).update(
        {"$set": {"closed_at": now}})
    await Drive.find(Drive.status == DriveStatus.ACTIVE, {"closed_at": {"$ne": None}}).update(
        {"$set": {"closed_at": None}})
    drives = await Drive.find(Drive.status == DriveStatus.CLOSED,
                              {"closed_at": {"$lt": now - RETENTION}}).to_list()
    if not drives:
        return 0
    rows = await Applicant.find(
        {"drive_id": {"$in": [d.id for d in drives]}, "resume.key": {"$nin": ["", None]}}
    ).limit(limit).to_list()
    removed = 0
    for row in rows:
        try:
            await to_thread.run_sync(storage_service.delete_object, row.resume["key"])
            await Applicant.find_one(Applicant.id == row.id).update({"$unset": {"resume.key": ""}})
            removed += 1
        except Exception as exc:
            log.error("resume file not deleted", extra={"error": type(exc).__name__})
    return removed
