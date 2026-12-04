"""
Résumé text: read a PDF or Word document and scrub contact details.

The files are untrusted, so parsing runs here, away from the API that holds
the database. Blocking: call in a worker thread.
"""

import io
import re

MAX_BYTES = 5 * 1024 * 1024  # matches the backend's upload cap
MAX_PAGES = 10
MAX_CHARS = 20_000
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
