"""
Client for the interview AI service (ai-ml/interview-ai): questions, follow-ups,
scoring, fit screening, résumé reading, voice and snapshot checks.

Never raises on an outage. When the service is off, asleep, slow or broken,
each call returns None and the caller uses its non-AI path: fixed questions,
a completion score, typed answers. Only a definite "this file is unreadable"
answer raises (Unreadable), because that is about the candidate's file.
"""

import logging
from typing import Any

import httpx
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, TypeAdapter, ValidationError

from app.config import get_settings
from app.integrations import request_id_header

log = logging.getLogger("recruit.interview_ai")

# The service tries two model providers at 12s each before giving up.
LLM_TIMEOUT = 30
NEXT_TIMEOUT = 20  # a candidate is waiting; after this a spare question is asked
VOICE_TIMEOUT = 35
VISION_TIMEOUT = 10
EXTRACT_TIMEOUT = 15
WAKE_TIMEOUT = 5
# Creating a workspace runs the challenge's setup (interview-ai caps it at 270 s);
# a command may run 120 s; grading builds a fresh sandbox, then runs the tests.
WORKSPACE_SETUP_TIMEOUT = 300
WORKSPACE_RUN_TIMEOUT = 135
WORKSPACE_GRADE_TIMEOUT = 420
WORKSPACE_TIMEOUT = 30


class Unreadable(ValueError):
    """The service read the file and found it unusable (its message is user-facing)."""


class _Question(BaseModel):
    round: str
    text: str


class _Next(BaseModel):
    rating: str
    enough: bool = False
    follow_up: str = ""
    round: str = ""
    text: str = ""
    kind: str = ""


class _Round(BaseModel):
    score: int
    reason: str = ""


class _Fit(BaseModel):
    fit: bool
    reason: str = ""


class _Resume(BaseModel):
    parsed: dict[str, Any]
    ats: dict[str, Any]
    note: str = ""


_QUESTIONS = TypeAdapter(list[_Question])
_SCORES = TypeAdapter(dict[str, _Round])


def enabled() -> bool:
    return bool(get_settings().INTERVIEW_AI_URL)


async def _post(path: str, timeout: float, **kwargs) -> httpx.Response | None:
    """One call; a refused connection is retried once (no request was processed)."""
    if not enabled():
        return None
    s = get_settings()
    headers = {"X-Api-Key": s.INTERVIEW_AI_API_KEY, **request_id_header()}
    for attempt in (1, 2):
        try:
            async with httpx.AsyncClient(base_url=s.INTERVIEW_AI_URL.rstrip("/"),
                                         timeout=timeout, headers=headers) as client:
                return await client.post(path, **kwargs)
        except httpx.ConnectError as exc:
            if attempt == 2:
                log.warning("interview ai unreachable", extra={"path": path, "error": type(exc).__name__})
        except httpx.HTTPError as exc:  # timeouts included: never repeat a slow model call
            log.warning("interview ai call failed", extra={"path": path, "error": type(exc).__name__})
            return None
    return None


async def _result(path: str, body: dict, timeout: float = LLM_TIMEOUT) -> Any:
    # jsonable_encoder: a stray datetime or UUID must not turn into a crash.
    response = await _post(path, timeout, json=jsonable_encoder(body))
    if response is None:
        return None
    if response.status_code != 200:
        log.warning("interview ai error", extra={"path": path, "status": response.status_code})
        return None
    try:
        return response.json().get("result")
    except (ValueError, AttributeError):
        log.warning("interview ai sent a malformed reply", extra={"path": path})
        return None


def _drive(drive) -> dict:
    return {
        "name": drive.name or "",
        "domain": drive.domain or "",
        "question_level": getattr(drive.question_level, "value", drive.question_level),
        "task_description": drive.task_description or "",
    }


def _candidate(applicant) -> dict:
    sub = applicant.submission
    return {
        "skills": list(applicant.skills or []),
        "primary_domain": applicant.primary_domain or "",
        "github_url": applicant.github_url or "",
        "submission": {
            "github_url": sub.github_url or "",
            "description": sub.description or "",
            "has_file": bool(sub.file_url),
            "repo_summary": str((sub.repolens_analysis or {}).get("summary") or ""),
        } if sub else None,
    }


def _valid(adapter_or_model, value, path: str):
    if value is None:
        return None
    try:
        if isinstance(adapter_or_model, TypeAdapter):
            return adapter_or_model.validate_python(value)
        return adapter_or_model.model_validate(value)
    except ValidationError:
        log.warning("interview ai reply failed validation", extra={"path": path})
        return None


# ── Interview ──
async def generate_questions(drive, applicant, repo_summary: str = "",
                             resume: dict | None = None) -> list[tuple[str, str]] | None:
    path = "/v1/interview/questions"
    raw = await _result(path, {"drive": _drive(drive), "candidate": _candidate(applicant),
                               # Only the parsed facts: never the file key, name or dates.
                               "repo_summary": repo_summary, "resume": {"parsed": (resume or {}).get("parsed") or {}}})
    questions = _valid(_QUESTIONS, raw, path)
    return [(q.round, q.text) for q in questions] if questions else None


async def follow_up(question: str, answer: str) -> str | None:
    raw = await _result("/v1/interview/follow-up", {"question": question, "answer": answer})
    return raw if isinstance(raw, str) and raw.strip() else None


async def next_step(drive, applicant, transcript: list, minutes_left: float) -> dict | None:
    path = "/v1/interview/next"
    repo = (applicant.submission.repolens_analysis if applicant.submission else None) or {}
    raw = await _result(path, {
        "drive": _drive(drive), "candidate": _candidate(applicant), "transcript": transcript,
        "minutes_left": minutes_left, "repo_summary": str(repo.get("summary") or ""),
        "resume": {"parsed": (applicant.resume or {}).get("parsed") or {}}}, NEXT_TIMEOUT)
    step = _valid(_Next, raw, path)
    return step.model_dump() if step else None


async def score_transcript(transcript: list) -> dict | None:
    path = "/v1/interview/score"
    scores = _valid(_SCORES, await _result(path, {"transcript": transcript}), path)
    return {r: s.model_dump() for r, s in scores.items()} if scores else None


async def screen_fit(drive, applicant) -> dict | None:
    path = "/v1/screening/fit"
    fit = _valid(_Fit, await _result(path, {"drive": _drive(drive), "candidate": _candidate(applicant)}), path)
    return fit.model_dump() if fit else None


# ── Résumé ──
async def extract_resume(data: bytes, ext: str, name: str) -> str | None:
    """Scrubbed résumé text; None when the service is unavailable. Raises Unreadable."""
    response = await _post("/v1/resume/extract", EXTRACT_TIMEOUT,
                           files={"file": (f"resume{ext}", data)}, data={"ext": ext, "name": name})
    if response is None:
        return None
    if response.status_code == 422:
        raise Unreadable(_detail(response))
    if response.status_code != 200:
        log.warning("resume extract error", extra={"status": response.status_code})
        return None
    text = response.json().get("result")
    return text if isinstance(text, str) else None


async def parse_resume(drive, text: str) -> dict | None:
    path = "/v1/resume/parse"
    parsed = _valid(_Resume, await _result(path, {"drive": _drive(drive), "text": text}), path)
    return parsed.model_dump() if parsed else None


# ── Voice ──
async def speak(text: str) -> bytes | None:
    """WAV audio, or None (no voice configured or the service is unavailable)."""
    response = await _post("/v1/voice/speak", VOICE_TIMEOUT, json={"text": text})
    if response is None or response.status_code != 200 or not response.content:
        return None
    return response.content


async def transcribe(audio: bytes, filename: str, domain: str = "") -> str | None:
    response = await _post("/v1/voice/transcribe", VOICE_TIMEOUT,
                           files={"file": (filename, audio)}, data={"domain": domain})
    if response is None or response.status_code != 200:
        return None
    text = response.json().get("result")
    return text if isinstance(text, str) else None


# ── Snapshots ──
async def analyse_snapshot(image: bytes) -> tuple[bytes, int | None, int | None] | None:
    """
    (JPEG re-encoded without metadata, faces, phones), or None when the service
    is unavailable. Raises Unreadable when the image cannot be decoded.
    """
    response = await _post("/v1/vision/snapshot", VISION_TIMEOUT, files={"file": ("s.jpg", image)})
    if response is None:
        return None
    if response.status_code == 422:
        raise Unreadable(_detail(response))
    if response.status_code != 200 or not response.content.startswith(b"\xff\xd8"):
        log.warning("snapshot check error", extra={"status": response.status_code})
        return None
    return response.content, _count(response.headers.get("X-Faces")), _count(response.headers.get("X-Phones"))


async def workspace_starters() -> list | None:
    return await _result("/v1/workspace/starters", {}, WORKSPACE_TIMEOUT)


def _source(challenge) -> dict:
    return {"starter_id": challenge.starter_id, "repo_url": challenge.repo_url, "ref": challenge.ref}


async def workspace_create(challenge, minutes: int) -> dict | None:
    """A sandbox for the build phase: {sandbox_id, base_sha, statement, port, setup_ok}."""
    body = _source(challenge) | {"minutes": minutes}
    return await _result("/v1/workspace/create", body, WORKSPACE_SETUP_TIMEOUT)


async def workspace_grade(challenge, diff: str) -> dict | None:
    """Apply the diff to a clean copy in a fresh sandbox and run the hidden or recruiter tests."""
    body = _source(challenge) | {"test_cmd": challenge.test_cmd, "diff": diff}
    return await _result("/v1/workspace/grade", body, WORKSPACE_GRADE_TIMEOUT)


async def workspace(op: str, sandbox_id: str, **body) -> Any:
    """One call on a live sandbox: files, file/read, file/write, run, diff, preview, destroy."""
    timeout = WORKSPACE_RUN_TIMEOUT if op == "run" else WORKSPACE_TIMEOUT
    return await _result(f"/v1/workspace/{op}", {"sandbox_id": sandbox_id, **body}, timeout)


async def wake() -> None:
    """Ping /health so a sleeping free instance is up before the first real call."""
    if not enabled():
        return
    try:
        async with httpx.AsyncClient(timeout=WAKE_TIMEOUT) as client:
            await client.get(get_settings().INTERVIEW_AI_URL.rstrip("/") + "/health")
    except httpx.HTTPError:
        pass  # waking is best-effort; the request that matters has its own fallback


def _count(value: str | None) -> int | None:
    return int(value) if value and value.isdigit() else None


def _detail(response: httpx.Response) -> str:
    try:
        return str(response.json().get("detail"))[:300]
    except (ValueError, AttributeError):
        return "The file could not be read"
