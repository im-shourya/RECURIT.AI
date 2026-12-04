"""git-analyzer integration: start, poll, deadline, and screening that waits for it."""
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app.models.documents import Applicant, ApplicantStatus, Submission
from app.routers import applicants as ar
from app.integrations import git_analyzer, interview_ai

RESULT = {
    "purpose": "A job board API", "summary": "x", "architecture_pattern": "layered",
    "tech_stack": [{"name": "Python", "category": "language"}, {"name": "FastAPI", "category": "framework"}],
    "components": [{"name": "api", "purpose": "routes"}],
    "key_files": [{"path": "tests/test_a.py"}, {"path": ".github/workflows/ci.yml"}, {"path": "README.md"}],
    "setup_steps": ["a", "b"], "risky_areas": [], "analyzed_at": "2026-01-02T00:00:00",
}


@pytest.fixture
def svc(monkeypatch):
    """Mock git analyzer; `state` drives the fake."""
    monkeypatch.setattr(git_analyzer.settings, "GIT_ANALYZER_API_KEY", "k")
    state = {"status": "processing", "start_ok": True, "calls": []}

    def handler(request):
        state["calls"].append((request.method, request.url.path, request.headers.get("x-api-key")))
        if request.url.path == "/api/analyze-repo":
            return httpx.Response(200, json={"repo_id": "r1"}) if state["start_ok"] else httpx.Response(500)
        if request.url.path.startswith("/api/status/"):
            return httpx.Response(200, json={"status": state["status"]})
        return httpx.Response(200, json=RESULT)

    real = httpx.AsyncClient
    monkeypatch.setattr(git_analyzer, "_client", lambda: real(
        base_url="http://svc", headers={"X-Api-Key": "k"}, transport=httpx.MockTransport(handler)))
    return state


async def _submitted(applicant):
    applicant.submission = Submission(github_url="https://github.com/x/y", description="d")
    applicant.status = ApplicantStatus.SUBMITTED
    await applicant.save()


async def _analysis(applicant):
    return (await Applicant.get(applicant.id)).submission.repolens_analysis


async def test_start_poll_done(applicant, svc):
    await _submitted(applicant)
    assert await ar.analyse_pending() == 1
    assert (await _analysis(applicant))["status"] == "queued"
    await ar.analyse_pending()  # still processing
    assert (await _analysis(applicant))["status"] == "queued"
    svc["status"] = "completed"
    await ar.analyse_pending()
    a = await _analysis(applicant)
    assert a["status"] == "done" and len(a["summary"]) <= 800
    assert "Python" in a["summary"] and "Tests: yes. CI: yes" in a["summary"]
    assert len(json.dumps(a["data"])) <= 4096
    assert all(c[2] == "k" for c in svc["calls"])
    assert await ar.analyse_pending() == 0


async def test_fails_after_three_attempts(applicant, svc):
    svc["start_ok"] = False
    await _submitted(applicant)
    for _ in range(3):
        await ar.analyse_pending()
    assert (await _analysis(applicant))["status"] == "failed"
    assert await ar.analyse_pending() == 0


async def test_lost_job_is_requeued_then_fails(applicant, svc):
    svc["status"] = "not_found"
    await _submitted(applicant)
    await ar.analyse_pending()  # start
    await ar.analyse_pending()  # lost -> attempt 2, requeue
    assert (await _analysis(applicant))["status"] == "queued"
    for _ in range(4):
        await ar.analyse_pending()
    assert (await _analysis(applicant))["status"] == "failed"


async def test_deadline(applicant, svc):
    await _submitted(applicant)
    await ar.analyse_pending()
    old = (datetime.now(timezone.utc) - timedelta(minutes=31)).isoformat()
    await Applicant.find_one(Applicant.id == applicant.id).update(
        {"$set": {"submission.repolens_analysis.started_at": old}})
    await ar.analyse_pending()
    assert (await _analysis(applicant))["status"] == "failed"


async def test_off_without_key(applicant, monkeypatch):
    monkeypatch.setattr(git_analyzer.settings, "GIT_ANALYZER_API_KEY", "")
    await _submitted(applicant)
    assert await ar.analyse_pending() == 0
    assert await git_analyzer.start("https://github.com/x/y") is None


async def test_screening_waits_then_proceeds_with_summary(applicant, svc, monkeypatch):
    seen = []

    async def fake(drive, applicant):
        # What the client would send the interview AI service.
        seen.append(interview_ai._candidate(applicant)["submission"]["repo_summary"])
        return {"fit": False, "reason": "r"}

    monkeypatch.setattr(interview_ai, "screen_fit", fake)
    await _submitted(applicant)
    await ar.screen_and_invite(applicant.id)
    assert not seen and not (await Applicant.get(applicant.id)).screening  # waits
    await ar.analyse_pending()
    svc["status"] = "completed"
    await ar.analyse_pending()
    await ar.screen_and_invite(applicant.id)
    assert seen and "Python" in seen[0]
    stored = await Applicant.get(applicant.id)
    assert stored.screening and "Python" not in stored.submission.description


async def test_failed_analysis_screens_as_before(applicant, svc, monkeypatch):
    seen = []

    async def fake(drive, applicant):
        # What the client would send the interview AI service.
        seen.append(interview_ai._candidate(applicant)["submission"]["repo_summary"])
        return {"fit": False, "reason": "r"}

    monkeypatch.setattr(interview_ai, "screen_fit", fake)
    await _submitted(applicant)
    await Applicant.find_one(Applicant.id == applicant.id).update(
        {"$set": {"submission.repolens_analysis": {"status": "failed"}}})
    await ar.screen_and_invite(applicant.id)
    assert seen == [""]
