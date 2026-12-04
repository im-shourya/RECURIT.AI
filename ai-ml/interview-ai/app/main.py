"""
Interview AI service: questions, follow-ups, scoring, fit screening, résumé
reading, voice and snapshot checks for RECRUIT.AI.

Only the RECRUIT.AI backend calls it (X-Api-Key). It stores nothing: every
call is answered from the request and the model providers.
"""

import json
import logging
import sys
import time
import uuid

from anyio import to_thread
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile

from app import interview, resume_text, vision, voice
from app.auth import require_api_key
from app.config import get_settings
from app.schemas import (
    FitRequest, FollowUpRequest, QuestionsRequest, ResumeParseRequest, Result, ScoreRequest,
    SpeakRequest,
)

VERSION = "1.0.0"
MAX_SNAPSHOT_BYTES = 1024 * 1024
MAX_AUDIO_BYTES = 1024 * 1024


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {"level": record.levelname, "logger": record.name, "message": record.getMessage()}
        for key in ("request_id", "path", "status", "ms", "error", "provider"):
            if hasattr(record, key):
                payload[key] = getattr(record, key)
        return json.dumps(payload, default=str)


def _configure_logging() -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(get_settings().LOG_LEVEL.upper())


_configure_logging()
log = logging.getLogger("interview_ai")
settings = get_settings()
docs = {} if settings.open_access else {"docs_url": None, "redoc_url": None, "openapi_url": None}
app = FastAPI(title="RECRUIT.AI interview AI", version=VERSION, **docs)


@app.middleware("http")
async def request_id(request: Request, call_next):
    """Keep the backend's request ID, so one interview answer can be traced across both logs."""
    rid = request.headers.get("x-request-id", "")[:64] or uuid.uuid4().hex
    started = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Request-ID"] = rid
    if request.url.path != "/health":
        log.info("request", extra={"request_id": rid, "path": request.url.path,
                                   "status": response.status_code,
                                   "ms": round((time.perf_counter() - started) * 1000)})
    return response


@app.get("/health")
async def health():
    """Liveness only. The backend also calls this to wake a sleeping free instance."""
    return {"status": "ok", "service": "interview-ai", "version": VERSION}


v1 = Depends(require_api_key)


async def _read_capped(file: UploadFile, limit: int, what: str) -> bytes:
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(status_code=413, detail=f"{what} is too large")
    return data


@app.post("/v1/interview/questions", dependencies=[v1], response_model=Result)
async def questions(body: QuestionsRequest):
    qs = await interview.generate_questions(
        body.drive, body.candidate, body.repo_summary, interview.resume_summary(body.resume)
    )
    return {"result": [{"round": r, "text": t} for r, t in qs] if qs else None}


@app.post("/v1/interview/follow-up", dependencies=[v1], response_model=Result)
async def follow_up(body: FollowUpRequest):
    return {"result": await interview.follow_up(body.question, body.answer)}


@app.post("/v1/interview/score", dependencies=[v1], response_model=Result)
async def score(body: ScoreRequest):
    return {"result": await interview.score_transcript(body.transcript)}


@app.post("/v1/screening/fit", dependencies=[v1], response_model=Result)
async def fit(body: FitRequest):
    return {"result": await interview.screen_fit(body.drive, body.candidate)}


@app.post("/v1/resume/extract", dependencies=[v1], response_model=Result)
async def resume_extract(file: UploadFile = File(...), ext: str = Form(...), name: str = Form("")):
    """Scrubbed text of a résumé, or 422 when the file has no readable text."""
    if ext not in resume_text.MAGIC:
        raise HTTPException(status_code=422, detail=resume_text.UNREADABLE)
    data = await _read_capped(file, resume_text.MAX_BYTES, "Résumé")
    try:
        text = await to_thread.run_sync(resume_text.extract_text, data, ext)
    except resume_text.Unreadable as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    return {"result": resume_text.scrub(text, name[:255])}


@app.post("/v1/resume/parse", dependencies=[v1], response_model=Result)
async def resume_parse(body: ResumeParseRequest):
    return {"result": await interview.parse_resume(body.drive, body.text)}


@app.post("/v1/voice/speak", dependencies=[v1])
async def speak(body: SpeakRequest):
    """WAV audio, or 204 when no voice provider can speak."""
    audio = await voice.speak(body.text)
    if not audio:
        return Response(status_code=204)
    return Response(content=audio, media_type="audio/wav")


@app.post("/v1/voice/transcribe", dependencies=[v1], response_model=Result)
async def transcribe(file: UploadFile = File(...), domain: str = Form("")):
    """Text of one spoken answer, or null. `domain` is the drive's, to help spell its terms."""
    audio = await _read_capped(file, MAX_AUDIO_BYTES, "Answer audio")
    hint = voice.stt_hint(domain[:255])
    return {"result": await voice.transcribe(audio, file.filename or "answer.webm", hint)}


@app.post("/v1/vision/snapshot", dependencies=[v1])
async def snapshot(file: UploadFile = File(...)):
    """
    The snapshot re-encoded from pixels (no EXIF), with face and phone counts in
    X-Faces and X-Phones (empty when a detector was unavailable).
    """
    data = await _read_capped(file, MAX_SNAPSHOT_BYTES, "Snapshot")
    cleaned = await to_thread.run_sync(vision.analyse_snapshot, data)
    if cleaned is None:
        raise HTTPException(status_code=422, detail="Snapshot could not be read")
    jpeg, faces, phones = cleaned
    headers = {"X-Faces": "" if faces is None else str(faces),
               "X-Phones": "" if phones is None else str(phones)}
    return Response(content=jpeg, media_type="image/jpeg", headers=headers)
