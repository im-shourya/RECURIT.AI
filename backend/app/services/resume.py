"""
Résumés from the apply form: read, scrub, parse in the background, expire.

The résumé is advisory. It gives recruiters an ATS keyword match and gives the
interviewer real experience to ask about; it never ranks or screens anyone
(screen_fit does not read it). Contact details are scrubbed before anything is
stored, and the scrubbed text itself is deleted once parsing ends.
"""

import io
import logging
import re
from datetime import datetime, timedelta, timezone

from anyio import to_thread

from app.models.documents import Applicant, Drive, DriveStatus
from app.services import interview_ai, storage_service

log = logging.getLogger("recruit.resume")

MAX_BYTES = storage_service.MAX_RESUME_BYTES
MAX_PAGES = 10
MAX_CHARS = 20_000
PARSE_ATTEMPTS = 3
RETENTION = timedelta(days=90)
UNREADABLE = "We couldn't read that file; upload a text-based PDF or a Word document"
MAGIC = {".pdf": b"%PDF", ".docx": b"PK\x03\x04"}


class Unreadable(ValueError):
    """The file is the right type on paper but has no text we can read."""


def extension(filename: str) -> str:
    """'.pdf' or '.docx' from the client's filename, else ''."""
    name = (filename or "").strip().lower()
    return next((ext for ext in MAGIC if name.endswith(ext)), "")


def extract_text(data: bytes, ext: str) -> str:
    """Plain text of a PDF (first pages) or DOCX. Blocking; run in a worker thread. No OCR."""
    if not data.startswith(MAGIC[ext]):
        raise Unreadable(UNREADABLE)
    try:
        if ext == ".pdf":
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(data))
            if reader.is_encrypted:
                raise Unreadable(UNREADABLE)
            text = "\n".join(page.extract_text() or "" for page in reader.pages[:MAX_PAGES])
        else:
            from docx import Document

            doc = Document(io.BytesIO(data))
            cells = (c.text for t in doc.tables for row in t.rows for c in row.cells)
            text = "\n".join([p.text for p in doc.paragraphs] + list(cells))
    except Unreadable:
        raise
    except Exception as exc:  # any parser error on untrusted bytes is "unreadable"
        raise Unreadable(UNREADABLE) from exc
    text = text[:MAX_CHARS]
    if not text.strip():
        raise Unreadable(UNREADABLE)
    return text


_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
# A bare domain counts only with a path ("github.com/me"), so skill names
# like Node.js, ASP.NET or Socket.io survive.
_URL = re.compile(r"(?i)\b(?:https?://\S+|www\.\S+|[\w-]+(?:\.[\w-]+)*\.(?:com|in|io|dev|me|org|net|co|ai|app|xyz|page|site)/\S*)")
_PHONE = re.compile(r"\+?\(?\d[\d \t().-]{6,}\d")
_ADDRESS = re.compile(
    r"(?i)\b\d{1,5}[\w\s.,/#-]{0,40}?\b(?:street|st|road|rd|avenue|ave|lane|ln|nagar|marg|"
    r"sector|block|apartment|apt|flat|floor|colony)\b\.?[^\n]*"
)


def _link(match: re.Match) -> str:
    url = match.group(0).lower()
    if "github.com" in url:
        return "github profile"
    if "linkedin.com" in url:
        return "linkedin profile"
    return "[link]"


def _phone(match: re.Match) -> str:
    # 9-15 digits is a phone number; fewer is a date range like 2019 - 2023.
    return "[phone]" if 9 <= sum(c.isdigit() for c in match.group(0)) <= 15 else match.group(0)


def scrub(text: str, name: str) -> str:
    """Remove contact details before anything is stored or sent to a model. Best-effort."""
    lines = (text or "").strip().splitlines()
    if lines and lines[0].strip().casefold() == (name or "").strip().casefold():
        lines = lines[1:]
    text = "\n".join(lines)
    text = _EMAIL.sub("[email]", text)
    text = _URL.sub(_link, text)
    text = _PHONE.sub(_phone, text)
    return _ADDRESS.sub("[address]", text)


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
