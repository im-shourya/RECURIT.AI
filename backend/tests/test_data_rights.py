"""
India DPDP Act controls: 18+ confirmation and consent record at apply,
candidate access, correction and erasure from the status link, and interview
photos deleted after 60 days.
"""

import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import BackgroundTasks, HTTPException
from fastapi.testclient import TestClient

from app.main import app
from app.models.documents import (
    Applicant, AuditAction, AuditLog, Interview, Notification, NotificationKind,
)
from app.models.schemas import ApplyRequest, CorrectionRequest
from app.routers import applicants as ar
from app.services import cascade
from conftest import apply, make_pdf

client = TestClient(app)


# ── 18+ and consent at apply ──
def test_apply_needs_an_explicit_18_plus_confirmation():
    for fields in ({}, {"confirm_age": False}):
        with pytest.raises(ValueError):
            ApplyRequest(name="Asha Rao", email="asha@example.com", **fields)


async def test_apply_without_the_age_confirmation_is_422(drive):
    r = client.post(f"/api/apply/{drive.link_token}",
                    data={"payload": json.dumps({"name": "Asha Rao", "email": "asha@example.com"})},
                    files={"resume": ("cv.pdf", make_pdf(), "application/pdf")})
    assert r.status_code == 422
    assert await Applicant.find_all().count() == 0


async def test_consent_is_recorded(drive):
    await apply(drive.link_token, ApplyRequest(confirm_age=True, name="Asha Rao", email="asha@example.com",
                                               github_url="https://github.com/candidate", linkedin_url="https://linkedin.com/in/candidate"),
                BackgroundTasks())
    consents = (await Applicant.find_one(Applicant.email == "asha@example.com")).consents
    assert consents["age_18_plus"] is True and consents["notice"] == ar.PRIVACY_NOTICE_VERSION
    assert consents["at"]


# ── Access, correction, erasure ──
async def test_export_holds_the_candidates_data_but_no_secrets(applicant):
    applicant.resume = {"filename": "cv.pdf", "status": "parsed", "key": "resumes/a/b.pdf",
                        "text": "raw", "parsed": {"skills": ["React"]}}
    applicant.interview = Interview(token="secret-interview-token", transcript=[{"q": "x"}])
    await applicant.save()
    data = await ar.export_own_data(applicant.submit_token)
    assert data["application"]["email"] == applicant.email
    assert data["resume"] == {"filename": "cv.pdf", "status": "parsed", "parsed": {"skills": ["React"]}}
    assert data["interview"]["transcript"] == [{"q": "x"}]
    dumped = json.dumps(data, default=str)
    for secret in ("resumes/a/b.pdf", "secret-interview-token", applicant.submit_token, "raw"):
        assert secret not in dumped
    assert await AuditLog.find(AuditLog.action == AuditAction.APPLICANT_DATA_EXPORTED).count() == 1


async def test_unknown_token_cannot_export_or_erase():
    with pytest.raises(HTTPException) as exc:
        await ar.export_own_data("nope")
    assert exc.value.status_code == 404
    with pytest.raises(HTTPException):
        await ar.erase_own_data("nope")


async def test_erasure_removes_record_and_files_and_tells_the_org(applicant, monkeypatch):
    deleted = []

    async def fake_delete(keys):
        deleted.extend(keys)
        return 0
    monkeypatch.setattr(cascade, "delete_stored_files", fake_delete)
    applicant.resume = {"key": "resumes/a/b.pdf", "status": "parsed"}
    await applicant.save()

    await ar.erase_own_data(applicant.submit_token)

    assert await Applicant.get(applicant.id) is None
    assert deleted == ["resumes/a/b.pdf"]
    entry = await AuditLog.find_one(AuditLog.action == AuditAction.APPLICANT_SELF_ERASED)
    assert entry and applicant.name not in json.dumps(entry.detail)
    note = await Notification.find_one(Notification.kind == NotificationKind.CANDIDATE_REQUEST)
    assert note and applicant.name not in note.body


async def test_correction_request_reaches_the_org(applicant):
    out = await ar.request_correction(applicant.submit_token, CorrectionRequest(message="My email is wrong"))
    assert out["status"] == "sent" and out["grievance_email"]
    note = await Notification.find_one(Notification.kind == NotificationKind.CANDIDATE_REQUEST)
    assert "My email is wrong" in note.body
    assert await AuditLog.find(AuditLog.action == AuditAction.APPLICANT_CORRECTION_REQUESTED).count() == 1


async def test_status_shows_the_grievance_contact(applicant):
    assert (await ar.get_own_status(applicant.submit_token)).grievance_email


# ── Photos kept 60 days ──
def _snap(key, days_old):
    at = (datetime.now(timezone.utc) - timedelta(days=days_old)).isoformat()
    return {"key": key, "kind": "camera", "at": at, "faces": 1}


async def test_old_snapshots_are_deleted_and_new_ones_kept(applicant, monkeypatch):
    deleted = []

    async def fake_delete(keys):
        deleted.extend(keys)
        return 0
    monkeypatch.setattr(cascade, "delete_stored_files", fake_delete)
    applicant.interview = Interview(token="t", snapshots=[_snap("snapshots/old.jpg", 61), _snap("snapshots/new.jpg", 5)])
    await applicant.save()

    assert await cascade.purge_old_snapshots() == 1
    assert deleted == ["snapshots/old.jpg"]
    assert [s["key"] for s in (await Applicant.get(applicant.id)).interview.snapshots] == ["snapshots/new.jpg"]


async def test_failed_file_delete_keeps_the_reference_for_a_retry(applicant, monkeypatch):
    async def failing(keys):
        list(keys)
        return 1
    monkeypatch.setattr(cascade, "delete_stored_files", failing)
    applicant.interview = Interview(token="t", snapshots=[_snap("snapshots/old.jpg", 90)])
    await applicant.save()

    assert await cascade.purge_old_snapshots() == 0
    assert len((await Applicant.get(applicant.id)).interview.snapshots) == 1
