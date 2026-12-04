"""
RECRUIT.AI — Interview Router
GET  /interview/{token}           — Validate token, return config
POST /interview/{token}/start     — Begin the session
POST /interview/{token}/answer    — Submit an answer, get the next question
POST /interview/{token}/end       — End and score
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
from app.integrations import interview_ai
from app.services import notifications, storage_service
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
MAX_DURATION_SECONDS = 30 * 60
# After the last question the candidate may ask or add something. Noted for
# the hiring team, never answered (the interviewer cannot invent company facts),
# never scored, and bounded so the transcript stays small.
MAX_CLOSING_TURNS = 3
MAX_FOLLOW_UPS = 3  # per interview, at most one per question, never after the last
SIDE_ROUNDS = ("follow_up", "closing")  # transcript entries that are not planned questions

WRAP_UP_LINE = "That was my last question. Do you have any questions for us, or anything you'd like to add?"
MORE_LINE = "Sure, go ahead."
NOTED_LINE = "Thanks, I've noted that for the hiring team."
NOTED_QUESTION_LINE = "Good question. I've noted it for the hiring team, and they'll get back to you."
CONFIRM_LINE = "Would you like to end the interview now?"
FINAL_LINE = "That's all we have time for, so let's end the interview here."
OUT_OF_TIME_LINE = "We're out of time. Thank you for your answers."
_QUESTION_WORDS = {"what", "how", "when", "where", "why", "who", "which", "will", "would",
                   "can", "could", "is", "are", "do", "does", "should"}


def _questions(interview) -> list:
    """The interview's own questions, or the fixed set for older interviews."""
    return [tuple(q) for q in interview.questions] or QUESTIONS


def _main_count(transcript: list) -> int:
    return sum(1 for t in transcript if t.get("round") not in SIDE_ROUNDS)


def _closing(transcript: list) -> list:
    return [t for t in transcript if t.get("round") == "closing"]


def _is_question(text: str) -> bool:
    words = text.strip().lower().split()
    return "?" in text or bool(words and words[0].strip(",.!") in _QUESTION_WORDS)


def _phase(iv) -> tuple[str, str]:
    """
    What the interviewer says now, derived from the transcript, so there is no
    separate state to drift. The greeting text is added by _prompt.
    """
    transcript = iv.transcript or []
    questions = _questions(iv)
    asked = _main_count(transcript)
    # A planned answer that earned a follow-up carries it until it is answered.
    if transcript and transcript[-1].get("round") not in SIDE_ROUNDS and transcript[-1].get("follow_up"):
        return "follow_up", transcript[-1]["follow_up"]
    if asked < len(questions):
        return ("question" if transcript else "greeting"), questions[asked][1]
    closing = _closing(transcript)
    if not closing:
        return "wrap_up", WRAP_UP_LINE
    if closing[-1].get("more"):
        return "more", MORE_LINE
    noted = NOTED_QUESTION_LINE if _is_question(closing[-1].get("answer", "")) else NOTED_LINE
    final = len(closing) >= MAX_CLOSING_TURNS
    return "confirm_end", f"{noted} {FINAL_LINE if final else CONFIRM_LINE}"


def _greeting(applicant: Applicant, drive_name: str, total: int) -> str:
    first = (applicant.name or "").split()[0][:40] if (applicant.name or "").strip() else "there"
    role = f" for {drive_name[:120]}" if drive_name else ""
    return (f"Hello {first}, welcome to your interview{role}. I'll ask about {total} questions; "
            "answer by speaking or typing. Let's begin. ")


async def _prompt(applicant: Applicant) -> tuple[str, str]:
    """The single source of what the interviewer says now, as (phase, text)."""
    iv = applicant.interview
    started = iv.started_at if iv.started_at.tzinfo else iv.started_at.replace(tzinfo=timezone.utc)
    # A few seconds early, so the page's own clock reaching zero gets this line.
    if (datetime.now(timezone.utc) - started).total_seconds() >= MAX_DURATION_SECONDS - 5:
        return "out_of_time", OUT_OF_TIME_LINE
    phase, text = _phase(iv)
    if phase == "greeting":
        drive = await Drive.get(applicant.drive_id)
        text = _greeting(applicant, drive.name if drive else "", len(_questions(iv))) + text
    return phase, text


def _reply(iv) -> InterviewAnswerResponse:
    phase, text = _phase(iv)
    questions = _questions(iv)
    asked = _main_count(iv.transcript or []) - (phase == "follow_up")  # a follow-up keeps its parent's round
    return InterviewAnswerResponse(
        next_question=text,
        round_name=questions[asked][0] if asked < len(questions) else "closing",
        phase=phase,
        is_last=phase == "confirm_end" and len(_closing(iv.transcript or [])) >= MAX_CLOSING_TURNS,
    )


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
async def get_interview_config(token: str, background_tasks: BackgroundTasks):
    applicant = await _active(token)
    # A free AI instance sleeps when idle; wake it while the candidate reads the consent screen.
    background_tasks.add_task(interview_ai.wake)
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
        max_duration_seconds=MAX_DURATION_SECONDS,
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
    summary = str(repo.get("summary") or "")
    generated = await interview_ai.generate_questions(
        drive, applicant, summary, applicant.resume
    ) if drive else None

    iv = applicant.interview
    iv.started_at = now
    iv.consent_at = iv.started_at  # the client only calls /start after the consent screen
    iv.transcript = []
    iv.questions = [list(q) for q in generated] if generated else []
    applicant.status = ApplicantStatus.INTERVIEWED
    await applicant.save()

    first_round, first = _questions(iv)[0]
    first = _greeting(applicant, drive.name if drive else "", len(_questions(iv))) + first
    _prefetch(first)  # starts speaking while the page switches to the interview
    return InterviewStartResponse(
        interview_id=applicant.id,
        first_question=first,
        round_name=first_round,
        total_questions=len(_questions(iv)),
        phase="greeting",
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

    # The answer belongs to whatever the server last asked; the client's
    # question_text and round_name are ignored. Every write only lands if the
    # transcript is still the length we read (compare-and-set), so concurrent
    # answers cannot overwrite each other; the loser re-reads and retries.
    # Never ends the interview: only /end does.
    first = applicant.interview
    first_phase, first_question = _phase(first)
    seen = list(first.transcript or [])
    follow = None
    if (body.intent != "more" and first_phase in ("greeting", "question")
            and _main_count(seen) + 1 < len(_questions(first))
            and sum(1 for t in seen if t.get("follow_up")) < MAX_FOLLOW_UPS):
        follow = await interview_ai.follow_up(first_question, body.answer_text)
    for _ in range(3):
        iv = applicant.interview
        transcript = list(iv.transcript or [])
        count = len(transcript)
        phase, question = _phase(iv)
        closing_full = len(_closing(transcript)) >= MAX_CLOSING_TURNS
        same = Applicant.find_one(Applicant.id == applicant.id, {"interview.transcript": {"$size": count}})
        if body.intent == "more":
            if phase != "confirm_end":
                return _reply(iv)  # nothing to decline yet, or already adding more
            if closing_full:
                raise HTTPException(status_code=409, detail="Please end the interview now")
            result = await same.update({"$set": {f"interview.transcript.{count - 1}.more": True}})
            transcript[-1] = {**transcript[-1], "more": True}
        else:
            if phase in ("wrap_up", "more", "confirm_end"):
                if closing_full:
                    raise HTTPException(status_code=409, detail="This interview has no more questions")
                round_name = "closing"
            elif phase == "follow_up":
                round_name = "follow_up"
            else:
                round_name = _questions(iv)[_main_count(transcript)][0]
            entry = {
                "round": round_name,
                "question": question,
                "answer": body.answer_text,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
            if phase == "follow_up":
                entry["parent"] = _main_count(transcript) - 1  # index of the planned question
            elif follow and round_name != "closing" and count == len(seen):
                entry["follow_up"] = follow
            result = await same.update({"$push": {"interview.transcript": entry}})
            transcript.append(entry)
        if result and result.modified_count == 1:
            break
        applicant = await _active(token)
    else:
        raise HTTPException(status_code=409, detail="Please send that answer again")

    iv.transcript = transcript
    reply = _reply(iv)
    _prefetch(reply.next_question)  # usually cached already; the closing lines are not
    return reply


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


async def _spoken(text: str) -> bytes | None:
    if text in _AUDIO_CACHE:
        _AUDIO_CACHE.move_to_end(text)
        return _AUDIO_CACHE[text]
    task = _AUDIO_PENDING.get(text)
    if task is None:
        task = _AUDIO_PENDING[text] = asyncio.create_task(interview_ai.speak(text))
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
    Whatever the interviewer says now, spoken. The server picks the text, so this
    cannot be used to synthesise arbitrary speech on our key. 204 when voice is unavailable.
    """
    applicant = await _active(token)
    iv = applicant.interview
    if not iv.started_at:
        raise HTTPException(status_code=400, detail="Interview has not started yet")
    phase, text = await _prompt(applicant)
    audio = await _spoken(text)
    if phase in ("greeting", "question", "follow_up"):
        questions = _questions(iv)
        nxt = _main_count(iv.transcript or []) + (phase != "follow_up")
        _prefetch(questions[nxt][1] if nxt < len(questions) else WRAP_UP_LINE)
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
    text = await interview_ai.transcribe(audio, file.filename or "answer.webm", drive.domain if drive else "")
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
    try:
        cleaned = await interview_ai.analyse_snapshot(data)
    except interview_ai.Unreadable:
        raise HTTPException(status_code=400, detail="Snapshot could not be read")
    if cleaned is None:
        # Never stored unchecked: only the service's re-encode strips EXIF (location, device).
        raise HTTPException(status_code=503, detail="Snapshot checks are unavailable")
    jpeg, faces, phones = cleaned
    if kind != "camera":
        faces = phones = None
    try:
        key = await to_thread.run_sync(
            partial(storage_service.upload_snapshot, applicant.id, kind, jpeg)
        )
    except (storage_service.StorageError, ValueError) as exc:
        log.error("snapshot upload failed", extra={"applicant_id": str(applicant.id), "error": str(exc)})
        raise HTTPException(status_code=502, detail="Snapshot upload failed")

    now = datetime.now(timezone.utc).isoformat()
    update = {"interview.snapshots": {"key": key, "kind": kind, "at": now, "faces": faces, "phones": phones}}
    events = []
    if faces is not None and faces != 1:
        events.append({
            "type": "no_face" if faces == 0 else "multiple_faces",
            "detail": f"{faces} faces in camera snapshot",
            "at": now,
        })
    if phones:
        events.append({"type": "phone_detected", "detail": f"{phones} phone(s) in camera snapshot", "at": now})
    if events:
        update["interview.proctor_events"] = {"$each": events}
    # The cap is part of the update condition, so concurrent uploads cannot exceed it.
    result = await Applicant.find_one(
        Applicant.id == applicant.id,
        {f"interview.snapshots.{MAX_SNAPSHOTS - 1}": {"$exists": False}},
    ).update({"$push": update})
    if not result.modified_count:
        await to_thread.run_sync(storage_service.delete_object, key)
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
