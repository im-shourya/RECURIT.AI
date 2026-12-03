"""
RECRUIT.AI — Interview Router
GET  /interview/{token}           — Validate token, return config
POST /interview/{token}/start     — Begin the session
POST /interview/{token}/answer    — Submit an answer, get the next question
POST /interview/{token}/end       — End and score
POST /interview/{token}/recording — Upload the recording
GET  /interview/{token}/detail    — Full detail, organisation only

The interview is embedded in the applicant document, so every lookup here is
a query on the parent collection by the indexed nested field.
"""

import asyncio
import logging
from collections import OrderedDict
from datetime import datetime, timezone
from functools import partial

from anyio import to_thread
from fastapi import (
    APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, Response, UploadFile, status,
)

from app.config import get_settings
from app.models.documents import (
    Applicant,
    ApplicantStatus,
    Drive,
    NotificationKind,
    Organisation,
)
from app.models.schemas import (
    InterviewAnswerRequest,
    InterviewAnswerResponse,
    InterviewConfigResponse,
    InterviewDetailResponse,
    InterviewEndRequest,
    InterviewEndResponse,
    InterviewEventRequest,
    InterviewStartResponse,
)
from app.services import face_count, interview_ai, notifications, storage_service, voice
from app.services.auth_service import get_current_org
from app.services.rate_limit import RateLimit
from app.services.email_service import send_interview_completed_email

settings = get_settings()
log = logging.getLogger("recruit.interviews")
router = APIRouter(prefix="/interview", tags=["Interview"])

# Fallback questions, used when no AI provider answers. The server, not the
# client, decides which question an answer belongs to.
QUESTIONS = [
    ("intro", "Tell me about yourself and your background."),
    ("intro", "What motivates you to apply for this role?"),
    ("intro", "What are your key strengths?"),
    ("project", "Walk me through the architecture of your project."),
    ("project", "What was the most challenging part of building this?"),
    ("project", "How would you improve this project if you had more time?"),
    ("domain", "Explain a core concept in your primary domain."),
    ("domain", "How would you approach solving a real-world problem in this area?"),
    ("domain", "What recent trends in this field are you following?"),
]
MAX_TRANSCRIPT_ENTRIES = len(QUESTIONS)  # length of the fallback set
MAX_PROCTOR_EVENTS = 500
# Two snapshots a minute for 30 minutes, with room for retries.
MAX_SNAPSHOTS = 150
MAX_ANSWER_AUDIO_BYTES = 1024 * 1024  # ~2 minutes of opus, the client's segment cap


def _questions(interview) -> list:
    """The interview's own questions, or the fixed set for older interviews."""
    return [tuple(q) for q in interview.questions] or QUESTIONS


async def _by_token(token: str) -> Applicant:
    applicant = await Applicant.find_one({"interview.token": token})
    if not applicant or not applicant.interview:
        raise HTTPException(
            status_code=404, detail="Interview not found or link is invalid"
        )
    return applicant


async def _active(token: str) -> Applicant:
    """
    Look up an interview and reject links that are no longer usable.

    expires_at is optional: interviews created before expiry existed have none
    and are treated as "no expiry set" rather than expired, so the change does
    not invalidate interviews already in flight.
    """
    applicant = await _by_token(token)
    interview = applicant.interview

    if interview.ended_at:
        raise HTTPException(
            status_code=400, detail="This interview has already been completed"
        )

    if interview.expires_at:
        if interview.expires_at <= datetime.now(timezone.utc):
            raise HTTPException(status_code=410, detail="This interview link has expired")

    return applicant


# ──────────────────────────────────────────────
# CONFIG
# ──────────────────────────────────────────────
@router.get(
    "/{token}",
    response_model=InterviewConfigResponse,
    dependencies=[Depends(RateLimit("interview_config", limit=60, window_seconds=3600,
                                    key_param="token"))],
)
async def get_interview_config(token: str):
    applicant = await _active(token)
    drive = await Drive.get(applicant.drive_id)
    if not drive:
        raise HTTPException(status_code=404, detail="Drive not found")

    repolens = {}
    if applicant.submission and applicant.submission.repolens_analysis:
        repolens = applicant.submission.repolens_analysis

    return InterviewConfigResponse(
        interview_id=applicant.id,
        applicant_name=applicant.name,
        drive_name=drive.name,
        domain=drive.domain,
        question_level=drive.question_level.value,
        task_type=drive.task_type.value,
        repolens_analysis=repolens,
        max_duration_seconds=30 * 60,
    )


# ──────────────────────────────────────────────
# START
# ──────────────────────────────────────────────
@router.post(
    "/{token}/start",
    response_model=InterviewStartResponse,
    dependencies=[Depends(RateLimit("interview_start", limit=10, window_seconds=3600,
                                    key_param="token"))],
)
async def start_interview(token: str):
    applicant = await _active(token)

    # Claimed atomically before the model call, so two overlapping /start
    # requests cannot both pay for question generation.
    now = datetime.now(timezone.utc)
    claimed = await Applicant.find_one(
        Applicant.id == applicant.id, {"interview.started_at": None}
    ).update({"$set": {"interview.started_at": now}})
    if not claimed or claimed.modified_count != 1:
        raise HTTPException(status_code=400, detail="Interview has already started")

    drive = await Drive.get(applicant.drive_id)
    repo = (applicant.submission.repolens_analysis if applicant.submission else None) or {}
    summary = str(repo.get("summary") or repo) if repo else ""
    generated = await interview_ai.generate_questions(drive, applicant, summary) if drive else None

    iv = applicant.interview
    iv.started_at = now
    iv.consent_at = iv.started_at  # the client only calls /start after the consent screen
    iv.transcript = []
    iv.questions = [list(q) for q in generated] if generated else []
    applicant.status = ApplicantStatus.INTERVIEWED
    await applicant.save()

    first_round, first = _questions(iv)[0]
    _prefetch(first)  # starts speaking while the page switches to the interview
    return InterviewStartResponse(
        interview_id=applicant.id,
        first_question=first,
        round_name=first_round,
        total_questions=len(_questions(iv)),
    )


# ──────────────────────────────────────────────
# ANSWER
# ──────────────────────────────────────────────
@router.post(
    "/{token}/answer",
    response_model=InterviewAnswerResponse,
    # An interview is nine questions. This allows retries and a reconnect
    # without letting anyone append to a transcript indefinitely.
    dependencies=[Depends(RateLimit("interview_answer", limit=60, window_seconds=3600,
                                    key_param="token"))],
)
async def submit_answer(token: str, body: InterviewAnswerRequest):
    applicant = await _active(token)

    if not applicant.interview.started_at:
        raise HTTPException(status_code=400, detail="Interview has not started yet")

    # The answer belongs to the next unanswered question; the client's
    # question_text and round_name are ignored. The push only lands if the
    # transcript is still the length we read (compare-and-set), so concurrent
    # answers cannot overwrite each other; the loser re-reads and retries.
    for _ in range(3):
        questions = _questions(applicant.interview)
        count = len(applicant.interview.transcript or [])
        if count >= len(questions):
            raise HTTPException(status_code=409, detail="This interview has no more questions")
        round_name, question = questions[count]
        result = await Applicant.find_one(
            Applicant.id == applicant.id,
            {"interview.transcript": {"$size": count}},
        ).update({"$push": {"interview.transcript": {
            "round": round_name,
            "question": question,
            "answer": body.answer_text,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }}})
        if result and result.modified_count == 1:
            break
        applicant = await _active(token)
    else:
        raise HTTPException(status_code=409, detail="Please send that answer again")

    answered = count + 1
    if answered < len(questions):
        next_round, next_question = questions[answered]
        return InterviewAnswerResponse(
            next_question=next_question, round_name=next_round, is_last=False
        )
    return InterviewAnswerResponse(
        next_question="Thank you! That concludes your interview.",
        round_name=round_name,
        is_last=True,
    )


# ──────────────────────────────────────────────
# END
# ──────────────────────────────────────────────
@router.post(
    "/{token}/end",
    response_model=InterviewEndResponse,
    dependencies=[Depends(RateLimit("interview_end", limit=10, window_seconds=3600,
                                    key_param="token"))],
)
async def end_interview(
    token: str,
    body: InterviewEndRequest,
    background_tasks: BackgroundTasks,
):
    """
    Deliberately does not apply the expiry check: a candidate whose link
    expires mid-interview must still be able to finish and be scored.
    """
    applicant = await _by_token(token)
    interview = applicant.interview

    # Claimed atomically: overlapping /end calls must not each pay for scoring
    # or each email the recruiter.
    now = datetime.now(timezone.utc)
    claimed = await Applicant.find_one(
        Applicant.id == applicant.id, {"interview.ended_at": None}
    ).update({"$set": {"interview.ended_at": now}})
    if not claimed or claimed.modified_count != 1:
        raise HTTPException(status_code=400, detail="Interview already ended")

    interview.ended_at = now

    transcript = interview.transcript or []
    ai = await interview_ai.score_transcript(transcript)
    if ai:
        # Advisory only: shown to the recruiter with reasons; a person decides.
        interview.score_source = "ai"
        interview.ai_feedback = ai
        interview.score_intro = ai["intro"]["score"]
        interview.score_project = ai["project"]["score"]
        interview.score_domain = ai["domain"]["score"]
    else:
        # Completion, not quality: share of each round's questions answered.
        interview.score_source = "completion"
        asked = _questions(interview)
        for r in ("intro", "project", "domain"):
            total = sum(1 for q in asked if q[0] == r) or 1
            done = sum(1 for t in transcript if t["round"] == r)
            setattr(interview, f"score_{r}", min(done * 100 // total, 100))
    interview.total_score = (
        interview.score_intro + interview.score_project + interview.score_domain
    ) // 3

    # Only the score fields: a whole-document save would drop snapshots and
    # events pushed while the model was scoring.
    await Applicant.find_one(Applicant.id == applicant.id).update({"$set": {
        f"interview.{field}": getattr(interview, field)
        for field in ("score_source", "ai_feedback", "score_intro", "score_project",
                      "score_domain", "total_score")
    }})

    # Tell the recruiter. Without this they only learn an interview finished
    # by opening the dashboard and looking.
    org = await Organisation.get(applicant.org_id)
    drive = await Drive.get(applicant.drive_id)

    # In the dashboard regardless of the email preference: that setting is
    # about the inbox, and the bell is where people look while working.
    await notifications.about_applicant(
        applicant,
        NotificationKind.INTERVIEW_COMPLETED,
        title="Interview completed",
        body=f"{applicant.name} finished their interview"
        + (f" for {drive.name}" if drive else ""),
    )

    if org and org.notify_on_interview and org.email:
        background_tasks.add_task(
            send_interview_completed_email,
            to_email=org.email,
            to_name=org.name,
            applicant_name=applicant.name,
            drive_name=drive.name if drive else "",
            total_score=interview.total_score or 0,
            review_url=f"{settings.FRONTEND_URL}/dashboard/drives/{applicant.drive_id}",
            org_id=applicant.org_id,
            score_label=(
                "AI score (advice only)" if interview.score_source == "ai" else "Questions answered"
            ),
        )

    return InterviewEndResponse()


# ──────────────────────────────────────────────
# INTEGRITY EVENTS
# ──────────────────────────────────────────────
@router.post(
    "/{token}/event",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(RateLimit("interview_event", limit=300, window_seconds=3600,
                                    key_param="token"))],
)
async def record_event(token: str, body: InterviewEventRequest):
    """A flag for a person to review, never an automatic fail."""
    applicant = await _active(token)
    if not applicant.interview.started_at:
        raise HTTPException(status_code=400, detail="Interview has not started yet")
    await Applicant.find_one(Applicant.id == applicant.id).update({"$push": {
        "interview.proctor_events": {"$each": [{
            "type": body.type,
            "detail": body.detail,
            "at": datetime.now(timezone.utc).isoformat(),
        }], "$slice": -MAX_PROCTOR_EVENTS},
    }})
    return None


# ──────────────────────────────────────────────
# VOICE
# ──────────────────────────────────────────────
# Spoken questions, keyed by the question text. While the candidate answers
# question N, question N+1 is synthesised in the background, so the next one
# plays the moment it is shown. Never sent to anyone before its turn.
# shortcut: per-process cache; another worker just synthesises on a miss.
_AUDIO_CACHE: "OrderedDict[str, bytes]" = OrderedDict()
_AUDIO_CACHE_MAX = 200  # ~130KB each, ~26MB at most
_AUDIO_PENDING: dict[str, asyncio.Task] = {}
CLOSING_LINE = "Thank you. That concludes your interview."


async def _spoken(text: str) -> bytes | None:
    if text in _AUDIO_CACHE:
        _AUDIO_CACHE.move_to_end(text)
        return _AUDIO_CACHE[text]
    task = _AUDIO_PENDING.get(text)
    if task is None:
        task = _AUDIO_PENDING[text] = asyncio.create_task(voice.speak(text))
        task.add_done_callback(lambda _t: _AUDIO_PENDING.pop(text, None))
    audio = await asyncio.shield(task)
    if audio:
        _AUDIO_CACHE[text] = audio
        while len(_AUDIO_CACHE) > _AUDIO_CACHE_MAX:
            _AUDIO_CACHE.popitem(last=False)
    return audio


def _prefetch(text: str) -> None:
    if text not in _AUDIO_CACHE and text not in _AUDIO_PENDING:
        asyncio.create_task(_spoken(text))


@router.get(
    "/{token}/question-audio",
    dependencies=[Depends(RateLimit("interview_tts", limit=40, window_seconds=3600,
                                    key_param="token"))],
)
async def question_audio(token: str):
    """
    The current question, spoken. The server picks the text, so this cannot be
    used to synthesise arbitrary speech on our key. 204 when voice is unavailable.
    """
    applicant = await _active(token)
    iv = applicant.interview
    if not iv.started_at:
        raise HTTPException(status_code=400, detail="Interview has not started yet")
    questions = _questions(iv)
    count = len(iv.transcript or [])
    text = questions[count][1] if count < len(questions) else CLOSING_LINE
    audio = await _spoken(text)
    if count + 1 <= len(questions):
        _prefetch(questions[count + 1][1] if count + 1 < len(questions) else CLOSING_LINE)
    if not audio:
        return Response(status_code=204)
    return Response(content=audio, media_type="audio/wav", headers={"Cache-Control": "no-store"})


@router.post(
    "/{token}/transcribe",
    dependencies=[Depends(RateLimit("interview_stt", limit=30, window_seconds=3600,
                                    key_param="token"))],
)
async def transcribe_answer(token: str, file: UploadFile = File(...)):
    """One spoken answer segment in, its text out. Nothing is stored here."""
    applicant = await _active(token)
    if not applicant.interview.started_at:
        raise HTTPException(status_code=400, detail="Interview has not started yet")
    audio = await file.read(MAX_ANSWER_AUDIO_BYTES + 1)
    if len(audio) > MAX_ANSWER_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Answer audio is too long")
    drive = await Drive.get(applicant.drive_id)
    hint = voice.stt_hint(drive.domain if drive else "")
    text = await voice.transcribe(audio, file.filename or "answer.webm", hint)
    if text is None:
        raise HTTPException(status_code=503, detail="Voice transcription is unavailable; please type")
    return {"text": text}


# ──────────────────────────────────────────────
# SNAPSHOTS (replace continuous recording)
# ──────────────────────────────────────────────
@router.post(
    "/{token}/snapshot",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(RateLimit("interview_snapshot", limit=MAX_SNAPSHOTS,
                                    window_seconds=3600, key_param="token"))],
)
async def upload_snapshot(
    token: str,
    file: UploadFile = File(...),
    kind: str = Query(..., pattern="^(camera|screen)$"),
):
    """
    A JPEG taken at a random moment. Camera frames get a local face count;
    no face or more than one face becomes a flag for a person to review.
    """
    applicant = await _active(token)
    iv = applicant.interview
    if not iv.started_at:
        raise HTTPException(status_code=400, detail="Interview has not started yet")
    if len(iv.snapshots) >= MAX_SNAPSHOTS:
        return None
    if not storage_service.is_configured():
        raise HTTPException(status_code=503, detail="Snapshot storage is not configured")

    data = await file.read(storage_service.MAX_SNAPSHOT_BYTES + 1)
    if len(data) > storage_service.MAX_SNAPSHOT_BYTES:
        raise HTTPException(status_code=413, detail="Snapshot is too large")
    if not data.startswith(b"\xff\xd8"):
        raise HTTPException(status_code=400, detail="Snapshot must be a JPEG")

    # Re-encoded from pixels, so EXIF (location, device) in the upload is never stored.
    cleaned = await to_thread.run_sync(face_count.clean_jpeg, data)
    if cleaned is None:
        raise HTTPException(status_code=400, detail="Snapshot could not be read")
    jpeg, faces = cleaned
    if kind != "camera":
        faces = None
    try:
        key = await to_thread.run_sync(
            partial(storage_service.upload_snapshot, applicant.id, kind, jpeg)
        )
    except (storage_service.StorageError, ValueError) as exc:
        log.error("snapshot upload failed", extra={"applicant_id": str(applicant.id), "error": str(exc)})
        raise HTTPException(status_code=502, detail="Snapshot upload failed")

    now = datetime.now(timezone.utc).isoformat()
    update = {"interview.snapshots": {"key": key, "kind": kind, "at": now, "faces": faces}}
    if faces is not None and faces != 1:
        update["interview.proctor_events"] = {
            "type": "no_face" if faces == 0 else "multiple_faces",
            "detail": f"{faces} faces in camera snapshot",
            "at": now,
        }
    # The cap is part of the update condition, so concurrent uploads cannot exceed it.
    result = await Applicant.find_one(
        Applicant.id == applicant.id,
        {f"interview.snapshots.{MAX_SNAPSHOTS - 1}": {"$exists": False}},
    ).update({"$push": update})
    if not result.modified_count:
        await to_thread.run_sync(storage_service.delete_object, key)
    return None


# ──────────────────────────────────────────────
# RECORDING
# ──────────────────────────────────────────────
@router.post(
    "/{token}/recording",
    status_code=status.HTTP_204_NO_CONTENT,
    # Each accepted recording is up to 200MB. Without a cap this endpoint is
    # the cheapest way to run up an object-storage bill.
    dependencies=[Depends(RateLimit("interview_recording", limit=5, window_seconds=3600,
                                    key_param="token"))],
)
async def upload_recording(token: str, file: UploadFile = File(...)):
    """
    recording_url used to be a string accepted on /end and stored verbatim, so
    the client decided what it pointed at. The file now goes to object storage
    under a server-generated key.

    Not gated on expiry: a candidate finishing on the boundary must still be
    able to upload what they just recorded.
    """
    applicant = await _by_token(token)

    if not storage_service.is_configured():
        raise HTTPException(
            status_code=503,
            detail="Recording upload is unavailable: object storage is not configured",
        )

    try:
        # Blocking S3 I/O: run it in a worker thread so one slow upload does
        # not stall every other request on this worker.
        key = await to_thread.run_sync(
            partial(
                storage_service.upload_recording,
                interview_id=applicant.id,
                filename=file.filename or "",
                stream=file.file,
            )
        )
    except storage_service.UnsupportedFileType as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except storage_service.UploadTooLarge as exc:
        raise HTTPException(status_code=413, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except storage_service.StorageError as exc:
        log.error(
            "recording upload failed",
            extra={"applicant_id": str(applicant.id), "error": str(exc)},
        )
        raise HTTPException(status_code=502, detail="Upload failed, please try again")

    applicant.interview.recording_url = key
    await applicant.save()
    return None


# ──────────────────────────────────────────────
# DETAIL (organisation only)
# ──────────────────────────────────────────────
@router.get("/{token}/detail", response_model=InterviewDetailResponse)
async def get_interview_detail(
    token: str,
    org: Organisation = Depends(get_current_org),
):
    """
    This was unauthenticated despite its own docstring saying "for org
    dashboard": anyone holding an interview token could read the transcript,
    the scores.

    An unknown token and another organisation's token both return 404, so it
    cannot be used to probe for valid tokens.
    """
    applicant = await Applicant.find_one(
        {"interview.token": token, "org_id": org.id}
    )
    if not applicant or not applicant.interview:
        raise HTTPException(status_code=404, detail="Interview not found")

    drive = await Drive.get(applicant.drive_id)
    return interview_detail_response(applicant, drive.name if drive else "")


def interview_detail_response(applicant: Applicant, drive_name: str) -> InterviewDetailResponse:
    """The recruiter's view of one interview. Shared with the applicants router."""
    interview = applicant.interview
    return InterviewDetailResponse(
        id=applicant.id,
        started_at=interview.started_at,
        ended_at=interview.ended_at,
        recording_url=interview.recording_url or "",
        transcript=interview.transcript or [],
        score_intro=interview.score_intro,
        score_project=interview.score_project,
        score_domain=interview.score_domain,
        total_score=interview.total_score,
        score_source=interview.score_source,
        ai_feedback=interview.ai_feedback,
        consent_at=interview.consent_at,
        proctor_events=interview.proctor_events,
        snapshot_count=len(interview.snapshots),
        applicant_name=applicant.name,
        drive_name=drive_name,
    )
