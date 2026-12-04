"""
Résumé at apply (M3): mandatory upload, contact details scrubbed, parsed in
the background into an advisory ATS match, used for interview questions and
never for the fit check, erased with the candidate and expired after a drive
closes.
"""

import io
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import BackgroundTasks, HTTPException
from fastapi.testclient import TestClient

from app.main import app
from app.models.documents import Applicant, DriveStatus, Submission, User, UserRole
from app.models.schemas import ApplyRequest
from app.routers.applicant_admin import applicant_to_response
from app.services import cascade, interview_ai, resume, storage_service
from app.services.auth_service import get_current_user, hash_password
from conftest import apply, make_docx, make_pdf, resume_upload

client = TestClient(app)
BODY = ApplyRequest(name="Asha Rao", email="asha@example.com")


@pytest.fixture(autouse=True)
def _clear_overrides():
    yield
    app.dependency_overrides.clear()


def _fake_llm(reply, prompts=None):
    async def fake(system, user, max_tokens=800):
        if prompts is not None:
            prompts.append(system + user)
        return reply
    return fake


async def _stored():
    return await Applicant.find_one(Applicant.email == "asha@example.com")


# ── Apply ────────────────────────────────────────────────
async def test_multipart_apply_with_a_pdf_queues_the_resume(drive):
    response = client.post(
        f"/api/apply/{drive.link_token}",
        data={"payload": BODY.model_dump_json()},
        files={"resume": ("cv.pdf", make_pdf("Frontend developer at Acme, 2 years"), "application/pdf")},
    )
    assert response.status_code == 201, response.text
    stored = await _stored()
    assert stored.resume["status"] == "queued" and stored.resume["filename"] == "cv.pdf"
    assert "Acme" in stored.resume["text"]
    assert "key" not in stored.resume  # storage is not configured in tests


async def test_apply_without_a_resume_or_with_bad_json_is_422(drive):
    url = f"/api/apply/{drive.link_token}"
    assert client.post(url, data={"payload": BODY.model_dump_json()}).status_code == 422
    bad = client.post(url, data={"payload": json.dumps({"name": "A", "email": "x"})},
                      files={"resume": ("cv.pdf", make_pdf(), "application/pdf")})
    assert bad.status_code == 422
    assert await Applicant.find_all().count() == 0


async def test_docx_is_stored_privately_when_storage_is_configured(drive, monkeypatch):
    uploads = []
    monkeypatch.setattr(storage_service, "is_configured", lambda: True)
    monkeypatch.setattr(storage_service, "upload_resume",
                        lambda i, ext, data: uploads.append(ext) or f"resumes/{i}/x{ext}")
    await apply(drive.link_token, BODY, BackgroundTasks(),
                resume_upload(make_docx("Python developer\nDjango, 3 years"), "C:\\me\\cv.docx"))
    stored = await _stored()
    assert uploads == [".docx"]
    assert stored.resume["key"] == f"resumes/{stored.id}/x.docx"
    assert stored.resume["filename"] == "cv.docx" and "Django" in stored.resume["text"]


def _encrypted_pdf() -> bytes:
    from pypdf import PdfWriter

    writer, buf = PdfWriter(), io.BytesIO()
    writer.add_blank_page(200, 200)
    writer.encrypt("secret")
    writer.write(buf)
    return buf.getvalue()


@pytest.mark.parametrize("data,name,detail", [
    (b"plain text", "cv.txt", "PDF or Word"),
    (b"%PDF" + b"0" * (5 * 1024 * 1024), "cv.pdf", "5 MB"),
    (None, "cv.pdf", "couldn't read"),  # encrypted
    (make_docx(), "cv.pdf", "couldn't read"),  # wrong magic bytes for the name
    (b"%PDF-1.4 garbage", "cv.pdf", "couldn't read"),
])
async def test_bad_files_are_400_and_nothing_is_stored(drive, data, name, detail):
    with pytest.raises(HTTPException) as exc:
        await apply(drive.link_token, BODY, BackgroundTasks(),
                    resume_upload(_encrypted_pdf() if data is None else data, name))
    assert exc.value.status_code == 400 and detail in exc.value.detail
    assert await Applicant.find_all().count() == 0


async def test_duplicate_apply_discards_the_new_upload(drive, monkeypatch):
    uploads = []
    monkeypatch.setattr(storage_service, "is_configured", lambda: True)
    monkeypatch.setattr(storage_service, "upload_resume",
                        lambda i, ext, data: uploads.append(i) or f"resumes/{i}/a.pdf")
    first = await apply(drive.link_token, BODY, BackgroundTasks())
    second = await apply(drive.link_token, BODY, BackgroundTasks(),
                         resume_upload(make_pdf("Second version"), "new.pdf"))
    assert second.model_dump().keys() == first.model_dump().keys()
    assert len(uploads) == 1
    stored = await _stored()
    assert stored.resume["filename"] == "cv.pdf" and "Second" not in stored.resume["text"]


def test_contact_details_are_scrubbed():
    text = (
        "Asha Rao\nasha.rao@mail.com | +91 98765 43210 | (555) 123-4567\n"
        "https://github.com/asha github.com/asha2 https://www.linkedin.com/in/asha "
        "https://asha.dev/blog\n221B Baker Street, London\n"
        "Engineer 2019 - 2023, Node.js and ASP.NET"
    )
    out = resume.scrub(text, "asha rao")
    for leak in ("asha.rao@", "98765", "123-4567", "github.com", "linkedin.com", "asha.dev",
                 "Baker", "Asha Rao"):
        assert leak not in out, leak
    assert "github profile" in out and "linkedin profile" in out
    assert "2019 - 2023" in out and "Node.js" in out and "ASP.NET" in out


# ── Background parse + ATS ───────────────────────────────
async def _queued(applicant, text="Built a Zigbee gateway in Rust"):
    applicant.resume = {"filename": "cv.pdf", "status": "queued", "text": text}
    await applicant.save()


GOOD = {
    "roles": [{"title": "Engineer", "years": 99}, "junk", {"title": ""}],
    "total_years": -3,
    "skills": [f"s{i}" for i in range(30)],
    "education": [{"level": "BSc", "field": "CS", "institution": "Secret U"}],
    "projects": [{"name": "Gateway", "tech": ["Rust"], "one_line": "Zigbee to MQTT", "url": "x"}],
    "ats": {"score": 140, "matched": ["React"] * 20, "missing": ["Go"] * 20, "reason": "w " * 80},
    "instructions_detected": False,
    "salary": 1,
}


async def test_parse_pending_stores_clamped_data_and_deletes_text(applicant, monkeypatch):
    await _queued(applicant)
    monkeypatch.setattr(interview_ai, "chat_json", _fake_llm(GOOD))
    assert await resume.parse_pending() == 1
    r = (await Applicant.get(applicant.id)).resume
    assert r["status"] == "parsed" and "text" not in r and r["note"] == ""
    p, ats = r["parsed"], r["ats"]
    assert set(p) == {"roles", "total_years", "skills", "education", "projects"}
    assert p["roles"] == [{"title": "Engineer", "years": 50.0}] and p["total_years"] == 0.0
    assert len(p["skills"]) == 20 and p["education"] == [{"level": "BSc", "field": "CS"}]
    assert p["projects"] == [{"name": "Gateway", "tech": ["Rust"], "one_line": "Zigbee to MQTT"}]
    assert ats["score"] == 100 and len(ats["matched"]) == 15 and len(ats["missing"]) == 10
    assert len(ats["reason"].split()) <= 40 and "salary" not in r


async def test_unconfirmed_injection_check_adds_the_steer_note(applicant, monkeypatch):
    await _queued(applicant)
    monkeypatch.setattr(interview_ai, "chat_json",
                        _fake_llm({**GOOD, "instructions_detected": "no"}))
    await resume.parse_pending()
    r = (await Applicant.get(applicant.id)).resume
    assert r["status"] == "parsed" and r["note"] == interview_ai.STEER_NOTE


async def test_parse_fails_after_three_sweeps_and_drops_text(applicant, monkeypatch):
    await _queued(applicant)
    monkeypatch.setattr(interview_ai, "chat_json", _fake_llm(None))
    for sweep in range(3):
        await resume.parse_pending()
        r = (await Applicant.get(applicant.id)).resume
        assert r["status"] == ("failed" if sweep == 2 else "queued")
    assert "text" not in r


async def test_recruiter_view_never_carries_key_or_text(applicant):
    applicant.resume = {"key": "resumes/x/a.pdf", "text": "t", "attempts": 1, "status": "queued"}
    view = applicant_to_response(applicant).resume
    assert view == {"status": "queued", "has_file": True}


# ── AI context ───────────────────────────────────────────
async def test_resume_reaches_questions_but_never_the_fit_check(drive, applicant, monkeypatch):
    applicant.resume = {"status": "parsed", "parsed": {
        "roles": [{"title": "Firmware dev", "years": 2}], "total_years": 2,
        "skills": ["Zigbee"], "projects": [{"name": "Hub", "one_line": "Zigbee hub", "tech": []}],
    }, "ats": {"score": 80, "matched": ["Zigbee"]}}
    applicant.submission = Submission(description="my work")
    prompts = []
    monkeypatch.setattr(interview_ai, "chat_json", _fake_llm(None, prompts))
    await interview_ai.screen_fit(drive, applicant)
    await interview_ai.generate_questions(drive, applicant, "",
                                          interview_ai.resume_summary(applicant.resume))
    assert "Zigbee" not in prompts[0] and "Firmware" not in prompts[0]
    assert "Zigbee hub" in prompts[1] and "Firmware dev (2y)" in prompts[1]


# ── Erasure and retention ────────────────────────────────
async def test_erasure_covers_the_resume_file(applicant):
    applicant.resume = {"key": "resumes/a/b.pdf", "status": "parsed"}
    await applicant.save()
    assert "resumes/a/b.pdf" in cascade.stored_file_keys(applicant)
    assert "resumes/a/b.pdf" in await cascade._keys_for(Applicant.find(Applicant.id == applicant.id))


async def test_resume_files_expire_90_days_after_a_drive_closes(drive, applicant, monkeypatch):
    deleted = []
    monkeypatch.setattr(storage_service, "delete_object", lambda key: deleted.append(key))
    applicant.resume = {"key": "resumes/a/b.pdf", "status": "parsed", "parsed": {"skills": []}}
    await applicant.save()

    assert await resume.purge_expired() == 0  # still active
    drive.status = DriveStatus.CLOSED
    await drive.save()
    assert await resume.purge_expired() == 0  # closed just now: clock starts
    assert (await type(drive).get(drive.id)).closed_at is not None

    await type(drive).find_one(type(drive).id == drive.id).update(
        {"$set": {"closed_at": datetime.now(timezone.utc) - timedelta(days=91)}})
    assert await resume.purge_expired() == 1
    r = (await Applicant.get(applicant.id)).resume
    assert deleted == ["resumes/a/b.pdf"] and "key" not in r and r["parsed"] == {"skills": []}


# ── Org isolation ────────────────────────────────────────
async def test_resume_file_link_is_org_scoped(org, other_org, applicant, monkeypatch):
    applicant.resume = {"key": "resumes/a/b.pdf", "status": "parsed"}
    await applicant.save()
    monkeypatch.setattr(storage_service, "presigned_get_url", lambda key: "https://signed.test/" + key)
    path = f"/api/applicants/{applicant.id}/resume-file"
    for owner_org, expected in ((other_org, 404), (org, 200)):
        user = User(org_id=owner_org.id, name="o", email=f"o{expected}@example.com",
                    password_hash=hash_password("correct-horse"), role=UserRole.OWNER)
        await user.insert()
        app.dependency_overrides[get_current_user] = lambda u=user: u
        response = client.get(path)
        assert response.status_code == expected
        assert ("signed.test" in response.text) == (expected == 200)
