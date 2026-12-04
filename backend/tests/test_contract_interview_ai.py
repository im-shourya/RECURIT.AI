"""
Contract test: the backend's client against a real, running interview AI service.

Skipped unless CONTRACT_INTERVIEW_AI_URL points at one (CI starts it with no
model keys, so every AI answer is the null fallback). Run locally with:

    cd ai-ml/interview-ai && ENVIRONMENT=test uvicorn app.main:app --port 8002
    cd backend && CONTRACT_INTERVIEW_AI_URL=http://localhost:8002 pytest tests/test_contract_interview_ai.py
"""

import base64
import os

import pytest

from app.config import get_settings
from app.integrations import interview_ai
from conftest import make_pdf

URL = os.getenv("CONTRACT_INTERVIEW_AI_URL", "")
pytestmark = pytest.mark.skipif(not URL, reason="set CONTRACT_INTERVIEW_AI_URL to run against a live service")

REAL_EXTRACT_RESUME = interview_ai.extract_resume
# A 32x32 grey JPEG: decodable, no face, no phone.
JPEG = base64.b64decode(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoK"
    "BggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoK"
    "Cgr/wAARCAAgACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQID"
    "AAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlq"
    "c3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3"
    "+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEI"
    "FEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImK"
    "kpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD9"
    "IKKKKACiiigAooooAKKKKAP/2Q=="
)


@pytest.fixture(autouse=True)
def live(monkeypatch):
    monkeypatch.setattr(get_settings(), "INTERVIEW_AI_URL", URL)
    monkeypatch.setattr(get_settings(), "INTERVIEW_AI_API_KEY", os.getenv("CONTRACT_INTERVIEW_AI_API_KEY", ""))
    monkeypatch.setattr(interview_ai, "extract_resume", REAL_EXTRACT_RESUME)


async def test_ai_calls_return_the_fallback_without_model_keys(drive, applicant):
    assert await interview_ai.generate_questions(drive, applicant, "", {}) is None
    assert await interview_ai.follow_up("Tell me about it", "dunno") is None
    assert await interview_ai.score_transcript([{"round": "intro", "question": "q", "answer": "a"}]) is None
    assert await interview_ai.screen_fit(drive, applicant) is None
    assert await interview_ai.parse_resume(drive, "Python developer") is None
    assert await interview_ai.speak("Hello") is None


async def test_resume_is_read_and_scrubbed():
    text = await interview_ai.extract_resume(make_pdf("Mail a@b.com React 3 years"), ".pdf", "Asha")
    assert "React" in text and "a@b.com" not in text
    with pytest.raises(interview_ai.Unreadable):
        await interview_ai.extract_resume(b"%PDF-1.4 garbage", ".pdf", "Asha")


async def test_snapshot_is_reencoded_and_counted():
    jpeg, faces, phones = await interview_ai.analyse_snapshot(JPEG)
    assert jpeg.startswith(b"\xff\xd8") and (faces, phones) == (0, 0)
    with pytest.raises(interview_ai.Unreadable):
        await interview_ai.analyse_snapshot(b"\xff\xd8 not really")
