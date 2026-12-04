"""
Shared test fixtures.

The Postgres suite could never touch a database: the models needed PostgreSQL
types that SQLite cannot host, and no server was available, so anything
DB-shaped was asserted against fakes or source text.

mongomock_motor runs an in-process MongoDB stand-in that Beanie initialises
against normally, so these tests execute real queries — filters, sorts,
projections and index-backed uniqueness — without a server. Coverage is
genuinely better after the move, not worse.

Known limits of the stand-in: it does not enforce unique indexes. Tests that
care about uniqueness assert the index is *declared*, and the real enforcement
is noted as unverified.
"""

import asyncio
from datetime import date, timedelta

import pytest
import pytest_asyncio
from beanie import init_beanie
from mongomock_motor import AsyncMongoMockClient

from app.models.documents import (
    ALL_DOCUMENTS,
    Applicant,
    Drive,
    Organisation,
    TaskType,
    User,
    UserRole,
)
from app.services.auth_service import hash_password


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(autouse=True)
def no_real_llm(monkeypatch):
    """Tests never call a paid model, even when keys sit in backend/.env."""
    monkeypatch.setattr("app.services.llm._providers", lambda: iter(()))
    monkeypatch.setattr("app.services.local_voice.enabled", lambda: False)
    # Nor real object storage: tests that need it patch is_configured and the upload.
    monkeypatch.setattr("app.services.storage_service.is_configured", lambda: False)


@pytest_asyncio.fixture
async def db():
    """A clean in-process database for each test."""
    client = AsyncMongoMockClient(tz_aware=True)
    await init_beanie(
        database=client["recruit_ai_test"], document_models=ALL_DOCUMENTS
    )
    yield client


@pytest_asyncio.fixture
async def org(db) -> Organisation:
    organisation = Organisation(
        name="Sparkles Ltd",
        email="org@example.com",
        description="We make sparkles.",
        domain_tags=["Web Development"],
    )
    await organisation.insert()
    return organisation


@pytest_asyncio.fixture
async def owner(org) -> User:
    user = User(
        org_id=org.id,
        name="Owner",
        email="owner@example.com",
        password_hash=hash_password("correct-horse"),
        role=UserRole.OWNER,
    )
    await user.insert()
    return user


@pytest_asyncio.fixture
async def other_org(db) -> Organisation:
    """A second organisation, for checking that scoping actually holds."""
    organisation = Organisation(name="Rival Inc", email="rival@example.com")
    await organisation.insert()
    return organisation


@pytest_asyncio.fixture
async def drive(org) -> Drive:
    record = Drive(
        org_id=org.id,
        name="Frontend Engineer",
        domain="Web Development",
        task_type=TaskType.TASK,
        task_description="Build a small dashboard.",
        apply_deadline=date.today() + timedelta(days=7),
        task_deadline=date.today() + timedelta(days=14),
        link_token="drive-link-token",
    )
    await record.insert()
    return record


@pytest_asyncio.fixture
async def applicant(drive) -> Applicant:
    record = Applicant(
        drive_id=drive.id,
        org_id=drive.org_id,
        name="Alex Developer",
        email="alex@example.com",
        reg_no="REG-1",
        skills=["React", "TypeScript"],
        primary_domain="Web Development",
        submit_token="submit-token-alex",
    )
    await record.insert()
    return record


# ──────────────────────────────────────────────
# Résumés (apply requires one)
# ──────────────────────────────────────────────
def make_pdf(text: str = "Frontend developer, 2 years React") -> bytes:
    """A one-page text PDF, built by hand so tests need no fixture files."""
    stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        b"/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for i, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    return out


def make_docx(text: str = "Backend developer, 3 years Python") -> bytes:
    import io

    from docx import Document

    doc, buf = Document(), io.BytesIO()
    for line in text.splitlines():
        doc.add_paragraph(line)
    doc.save(buf)
    return buf.getvalue()


def resume_upload(data: bytes | None = None, filename: str = "cv.pdf"):
    import io

    from fastapi import UploadFile

    return UploadFile(io.BytesIO(make_pdf() if data is None else data), filename=filename)


async def apply(link_token: str, body, background_tasks, resume=None):
    """Call the apply route as FastAPI would: JSON payload plus a résumé."""
    from app.routers.applicants import submit_application

    return await submit_application(
        link_token, background_tasks, payload=body.model_dump_json(),
        resume=resume or resume_upload(),
    )
