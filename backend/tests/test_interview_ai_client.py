"""
The client for the interview AI service: what it sends, and that an outage,
a bad reply or a slow call becomes None (the fallback) instead of an error.
"""

import json

import httpx
import pytest

from app.config import get_settings
from app.integrations import interview_ai, request_id
from app.models.documents import Submission

# Captured before conftest's autouse fake replaces it for the other tests.
REAL_EXTRACT_RESUME = interview_ai.extract_resume


@pytest.fixture
def service(monkeypatch):
    """A fake interview AI service. `replies` maps path -> response or exception."""
    monkeypatch.setattr(get_settings(), "INTERVIEW_AI_URL", "http://ai.test")
    monkeypatch.setattr(get_settings(), "INTERVIEW_AI_API_KEY", "secret")
    monkeypatch.setattr(interview_ai, "extract_resume", REAL_EXTRACT_RESUME)
    state = {"replies": {}, "requests": []}

    def handler(request: httpx.Request):
        state["requests"].append(request)
        reply = state["replies"].get(request.url.path, httpx.Response(200, json={"result": None}))
        if isinstance(reply, Exception):
            raise reply
        return reply

    real = httpx.AsyncClient
    monkeypatch.setattr(interview_ai.httpx, "AsyncClient",
                        lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    return state


def _ok(result):
    return httpx.Response(200, json={"result": result})


async def test_off_without_a_url_and_never_calls():
    assert not interview_ai.enabled()
    assert await interview_ai.follow_up("q", "a") is None
    assert await interview_ai.analyse_snapshot(b"\xff\xd8") is None


async def test_sends_key_request_id_and_only_the_fields_the_model_needs(applicant, drive, service):
    applicant.submission = Submission(github_url="https://github.com/x/y", description="notes",
                                      file_url="submissions/a/b.pdf",
                                      repolens_analysis={"summary": "FastAPI app", "status": "done"})
    service["replies"]["/v1/screening/fit"] = _ok({"fit": True, "reason": "ok"})
    token = request_id.set("req-1")
    try:
        assert await interview_ai.screen_fit(drive, applicant) == {"fit": True, "reason": "ok"}
    finally:
        request_id.reset(token)
    sent = service["requests"][0]
    assert sent.headers["x-api-key"] == "secret" and sent.headers["x-request-id"] == "req-1"
    body = json.loads(sent.content)
    assert body["drive"] == {"name": drive.name, "domain": drive.domain,
                             "question_level": drive.question_level.value,
                             "task_description": drive.task_description or ""}
    assert body["candidate"]["submission"] == {"github_url": "https://github.com/x/y", "description": "notes",
                                               "has_file": True, "repo_summary": "FastAPI app"}
    assert "email" not in body["candidate"] and "name" not in body["candidate"]  # no identity sent


@pytest.mark.parametrize("reply", [
    httpx.Response(500),
    httpx.Response(503, json={"detail": "Service not configured"}),
    httpx.Response(200, text="not json"),
    _ok({"fit": "maybe"}),  # fails validation
    httpx.ReadTimeout("slow"),
    httpx.ConnectError("asleep"),
])
async def test_every_failure_is_the_fallback(applicant, drive, service, reply):
    service["replies"]["/v1/screening/fit"] = reply
    assert await interview_ai.screen_fit(drive, applicant) is None


async def test_refused_connection_is_retried_once_but_a_timeout_never_is(service):
    service["replies"]["/v1/interview/follow-up"] = httpx.ConnectError("refused")
    await interview_ai.follow_up("q", "a")
    assert len(service["requests"]) == 2
    service["requests"].clear()
    service["replies"]["/v1/interview/follow-up"] = httpx.ReadTimeout("slow")
    await interview_ai.follow_up("q", "a")
    assert len(service["requests"]) == 1  # a slow model call is never paid for twice


async def test_questions_send_only_the_parsed_resume(applicant, drive, service):
    from datetime import datetime, timezone

    stored = {"status": "parsed", "key": "resumes/a/b.pdf", "filename": "cv.pdf",
              "uploaded_at": datetime.now(timezone.utc), "parsed": {"skills": ["Rust"]}}
    await interview_ai.generate_questions(drive, applicant, "", stored)
    assert json.loads(service["requests"][0].content)["resume"] == {"parsed": {"skills": ["Rust"]}}


async def test_questions_and_scores_are_validated(applicant, drive, service):
    service["replies"]["/v1/interview/questions"] = _ok([{"round": "intro", "text": "Why React?"}])
    assert await interview_ai.generate_questions(drive, applicant) == [("intro", "Why React?")]
    service["replies"]["/v1/interview/score"] = _ok({"intro": {"score": 70, "reason": "ok"}})
    assert await interview_ai.score_transcript([]) == {"intro": {"score": 70, "reason": "ok"}}
    service["replies"]["/v1/interview/score"] = _ok({"intro": {"reason": "no score"}})
    assert await interview_ai.score_transcript([]) is None


async def test_unreadable_files_raise_but_outages_do_not(service):
    service["replies"]["/v1/resume/extract"] = httpx.Response(422, json={"detail": "We couldn't read that file"})
    with pytest.raises(interview_ai.Unreadable, match="couldn't read"):
        await interview_ai.extract_resume(b"%PDF", ".pdf", "Asha")
    service["replies"]["/v1/resume/extract"] = httpx.Response(502)
    assert await interview_ai.extract_resume(b"%PDF", ".pdf", "Asha") is None

    service["replies"]["/v1/vision/snapshot"] = httpx.Response(422, json={"detail": "Snapshot could not be read"})
    with pytest.raises(interview_ai.Unreadable):
        await interview_ai.analyse_snapshot(b"x")


async def test_snapshot_counts_come_from_headers(service):
    service["replies"]["/v1/vision/snapshot"] = httpx.Response(
        200, content=b"\xff\xd8 clean", headers={"X-Faces": "2", "X-Phones": ""})
    assert await interview_ai.analyse_snapshot(b"\xff\xd8 raw") == (b"\xff\xd8 clean", 2, None)
    service["replies"]["/v1/vision/snapshot"] = httpx.Response(200, content=b"not a jpeg")
    assert await interview_ai.analyse_snapshot(b"\xff\xd8 raw") is None


async def test_speak_returns_audio_or_none(service):
    service["replies"]["/v1/voice/speak"] = httpx.Response(200, content=b"RIFF....")
    assert await interview_ai.speak("hi") == b"RIFF...."
    service["replies"]["/v1/voice/speak"] = httpx.Response(204)
    assert await interview_ai.speak("hi") is None


async def test_wake_is_best_effort(service):
    service["replies"]["/health"] = httpx.ConnectError("asleep")
    await interview_ai.wake()  # never raises
    assert service["requests"][0].url.path == "/health"
