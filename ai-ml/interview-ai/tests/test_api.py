"""The HTTP contract the backend relies on."""

import pytest
from fastapi.testclient import TestClient

from app import interview
from app.config import get_settings
from app.main import app
from tests.test_resume_text import make_pdf
from tests.test_vision import jpeg

client = TestClient(app)
DRIVE = {"name": "Frontend Engineer", "domain": "Web", "question_level": "beginner"}


@pytest.fixture
def key(monkeypatch):
    monkeypatch.setattr(get_settings(), "INTERVIEW_AI_API_KEY", "k" * 32)
    return {"X-Api-Key": "k" * 32}


def test_health_is_open_and_echoes_a_request_id():
    r = client.get("/health", headers={"X-Request-ID": "abc"})
    assert r.status_code == 200 and r.json()["status"] == "ok" and r.headers["X-Request-ID"] == "abc"


def test_wrong_or_missing_key_is_401(key):
    body = {"question": "q", "answer": "a"}
    assert client.post("/v1/interview/follow-up", json=body).status_code == 401
    assert client.post("/v1/interview/follow-up", json=body, headers={"X-Api-Key": "nope"}).status_code == 401
    assert client.post("/v1/interview/follow-up", json=body, headers=key).status_code == 200


def test_no_key_outside_development_is_503(monkeypatch):
    monkeypatch.setattr(get_settings(), "ENVIRONMENT", "production")
    r = client.post("/v1/interview/score", json={"transcript": []})
    assert r.status_code == 503


def test_without_a_provider_every_ai_call_is_null(key):
    calls = [
        ("/v1/interview/questions", {"drive": DRIVE, "candidate": {}}),
        ("/v1/interview/follow-up", {"question": "q", "answer": "dunno"}),
        ("/v1/interview/score", {"transcript": [{"round": "intro", "question": "q", "answer": "a"}]}),
        ("/v1/screening/fit", {"drive": DRIVE, "candidate": {"skills": ["React"]}}),
        ("/v1/resume/parse", {"drive": DRIVE, "text": "x"}),
    ]
    for path, body in calls:
        r = client.post(path, json=body, headers=key)
        assert r.status_code == 200 and r.json() == {"result": None}, path
    assert client.post("/v1/voice/speak", json={"text": "hi"}, headers=key).status_code == 204


def test_questions_come_back_as_round_and_text(key, monkeypatch):
    qs = [{"round": r, "text": f"{r} {i}"} for r in interview.ROUNDS for i in range(interview.PER_ROUND[r])]

    async def fake(system, user, max_tokens=800):
        return {"questions": qs}
    monkeypatch.setattr(interview, "chat_json", fake)
    r = client.post("/v1/interview/questions", json={"drive": DRIVE, "candidate": {}}, headers=key)
    assert r.json()["result"][0] == {"round": "intro", "text": "intro 0"}


def test_oversized_input_is_422(key):
    r = client.post("/v1/interview/follow-up", json={"question": "q", "answer": "x" * 30_000}, headers=key)
    assert r.status_code == 422


def test_resume_extract_scrubs_or_refuses(key):
    ok = client.post("/v1/resume/extract", headers=key, data={"ext": ".pdf", "name": "Asha"},
                     files={"file": ("cv.pdf", make_pdf("Reach me at a@b.com, React 2 years"))})
    assert ok.status_code == 200 and "React" in ok.json()["result"] and "a@b.com" not in ok.json()["result"]
    bad = client.post("/v1/resume/extract", headers=key, data={"ext": ".pdf"},
                      files={"file": ("cv.pdf", b"%PDF-1.4 garbage")})
    assert bad.status_code == 422 and "couldn't read" in bad.json()["detail"]
    assert client.post("/v1/resume/extract", headers=key, data={"ext": ".txt"},
                       files={"file": ("cv.txt", b"x")}).status_code == 422


def test_snapshot_returns_clean_jpeg_and_counts(key):
    r = client.post("/v1/vision/snapshot", headers=key, files={"file": ("s.jpg", jpeg())})
    assert r.status_code == 200 and r.content.startswith(b"\xff\xd8")
    assert (r.headers["X-Faces"], r.headers["X-Phones"]) == ("0", "0")
    assert client.post("/v1/vision/snapshot", headers=key,
                       files={"file": ("s.jpg", b"not a jpeg")}).status_code == 422
    big = client.post("/v1/vision/snapshot", headers=key, files={"file": ("s.jpg", b"0" * (1024 * 1024 + 1))})
    assert big.status_code == 413
