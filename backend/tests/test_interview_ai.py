"""
AI interview flow in the backend: generated questions, advisory scores, events,
voice, snapshots and screening. The interview AI service is faked here; its own
logic is tested in ai-ml/interview-ai.
"""

import io
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import BackgroundTasks, HTTPException, UploadFile

from app.integrations import interview_ai
from app.models.documents import Applicant, ApplicantStatus, Interview, Submission, TaskType
from app.models.schemas import (
    ApplyRequest, InterviewAnswerRequest, InterviewEndRequest, InterviewEventRequest,
)
from app.routers import applicants as applicants_router
from app.routers import interviews
from app.services import cascade, storage_service
from conftest import apply

JPEG = b"\xff\xd8\xff\xe0 a jpeg"
ROUNDS = ("intro", "project", "domain")


async def _return(value):
    return value


async def _none(*args, **kwargs):
    return None


async def _record(sent, kw):
    sent.append(kw)


async def _started(applicant, token):
    applicant.interview = Interview(token=token)
    await applicant.save()
    await interviews.start_interview(token)


def _fake_vision(monkeypatch, faces=0, phones=0):
    seen = []

    async def fake(image):
        seen.append(image)
        return b"\xff\xd8 cleaned", faces, phones
    monkeypatch.setattr(interview_ai, "analyse_snapshot", fake)
    return seen


def _storage(monkeypatch):
    monkeypatch.setattr(storage_service, "is_configured", lambda: True)
    monkeypatch.setattr(storage_service, "upload_snapshot", lambda i, kind, data: f"snapshots/{i}/{kind}-1.jpg")


# ── Questions and scores ──
async def _generated(drive, app, repo_summary="", resume=None):
    return [(r, f"{r} q{i}") for r, n in (("intro", 2), ("project", 4), ("domain", 4)) for i in range(n)]


async def test_generated_questions_open_the_interview(applicant, monkeypatch):
    seen = {}

    async def fake(drive, app, repo_summary="", resume=None):
        seen.update(resume=resume)
        return await _generated(drive, app)
    monkeypatch.setattr(interview_ai, "generate_questions", fake)
    applicant.resume = {"status": "parsed", "parsed": {"skills": ["Zigbee"]}}
    applicant.interview = Interview(token="ai-q")
    await applicant.save()

    start = await interviews.start_interview("ai-q")
    assert start.first_question.endswith(". intro q0") and start.total_questions == 0
    assert seen["resume"]["parsed"] == {"skills": ["Zigbee"]}  # the parsed résumé, not raw text


# ── Adaptive length ──
async def _adaptive(applicant, monkeypatch, token, step):
    """An adaptive interview whose model replies with step(n) to the nth answer. Returns every reply until wrap-up."""
    calls = []

    async def fake(drive, app, transcript, minutes_left):
        calls.append(transcript)
        return step(len(calls))
    monkeypatch.setattr(interview_ai, "generate_questions", _generated)
    monkeypatch.setattr(interview_ai, "next_step", fake)
    await _started(applicant, token)
    replies = []
    for _ in range(60):
        replies.append(await interviews.submit_answer(token, InterviewAnswerRequest(answer_text="an answer")))
        if replies[-1].phase == "wrap_up":
            break
    return replies, (await Applicant.get(applicant.id)).interview, calls


def _step(n, rating="strong", **kw):
    return {"rating": rating, "enough": False, "follow_up": "", "kind": "",
            "round": ROUNDS[n % 3], "text": f"Question {n}?"} | kw


async def test_interview_can_stop_after_three_questions(applicant, monkeypatch):
    replies, iv, _ = await _adaptive(applicant, monkeypatch, "ad-3", lambda n: _step(n, enough=True))
    assert len(replies) == interviews.MIN_QUESTIONS == 3 and "enough" in iv.finish_reason
    assert {t["round"] for t in iv.transcript} == set(ROUNDS)
    assert iv.ended_at is None  # stopping the questions never ends or decides anything


async def test_interview_keeps_going_to_the_limit(applicant, monkeypatch):
    replies, iv, _ = await _adaptive(applicant, monkeypatch, "ad-20", lambda n: _step(n))
    assert len(replies) == interviews.MAX_QUESTIONS == 20 and "20" in iv.finish_reason


async def test_every_round_is_asked_before_stopping(applicant, monkeypatch):
    replies, iv, _ = await _adaptive(
        applicant, monkeypatch, "ad-r", lambda n: _step(n, enough=True, round="intro" if n < 5 else ROUNDS[n % 3]))
    assert len(replies) > 5 and {t["round"] for t in iv.transcript} == set(ROUNDS)


async def test_weak_answers_get_a_second_chance(applicant, monkeypatch):
    replies, _, _ = await _adaptive(applicant, monkeypatch, "ad-w", lambda n: _step(n, rating="weak", enough=True))
    assert len(replies) == interviews.SECOND_CHANCE


async def test_model_failure_falls_back_to_spare_questions(applicant, monkeypatch):
    replies, iv, _ = await _adaptive(applicant, monkeypatch, "ad-f", lambda n: None)
    assert len(replies) == 10 and len({t["question"] for t in iv.transcript}) == 10


async def test_coding_question_is_marked_for_the_page(applicant, monkeypatch):
    replies, iv, _ = await _adaptive(
        applicant, monkeypatch, "ad-c", lambda n: _step(n, kind="coding" if n == 2 else "", enough=n > 3))
    assert [r.kind for r in replies[:3]] == ["", "coding", ""]
    assert [t.get("kind") for t in iv.transcript[:4]] == [None, None, "coding", None]


async def test_adaptive_follow_up_then_next_question(applicant, monkeypatch):
    replies, iv, calls = await _adaptive(
        applicant, monkeypatch, "ad-u", lambda n: _step(n, follow_up="Why?" if n < 3 else "", enough=n > 5))
    assert [r.phase for r in replies[:2]] == ["follow_up", "question"]  # never two follow-ups in a row
    assert iv.transcript[1]["round"] == "follow_up" and iv.transcript[1]["parent"] == 0
    assert calls[0][-1]["answer"] == "an answer"  # the model sees the answer it is judging


async def test_no_new_question_when_time_is_nearly_up(applicant, monkeypatch):
    async def fake(drive, app, transcript, minutes_left):
        raise AssertionError("no model call this late")
    monkeypatch.setattr(interview_ai, "generate_questions", _generated)
    monkeypatch.setattr(interview_ai, "next_step", fake)
    await _started(applicant, "ad-t")
    late = datetime.now(timezone.utc) - timedelta(seconds=interviews.MAX_DURATION_SECONDS - 60)
    await Applicant.find_one(Applicant.id == applicant.id).update({"$set": {"interview.started_at": late}})
    reply = await interviews.submit_answer("ad-t", InterviewAnswerRequest(answer_text="a"))
    assert reply.phase == "wrap_up"


async def test_answer_sent_twice_is_stored_once(applicant, monkeypatch):
    import asyncio as aio

    async def slow(drive, app, transcript, minutes_left):
        await aio.sleep(0.05)
        return _step(len(transcript))
    monkeypatch.setattr(interview_ai, "generate_questions", _generated)
    monkeypatch.setattr(interview_ai, "next_step", slow)
    await _started(applicant, "ad-2")
    body = InterviewAnswerRequest(answer_text="same")
    a, b = await aio.gather(interviews.submit_answer("ad-2", body), interviews.submit_answer("ad-2", body))
    iv = (await Applicant.get(applicant.id)).interview
    assert len(iv.transcript) == 1 and len(iv.questions) == 2 and a.next_question == b.next_question


async def test_ai_scores_are_stored_and_marked(applicant, monkeypatch):
    await _started(applicant, "ai-s")
    await interviews.submit_answer("ai-s", InterviewAnswerRequest(answer_text="an answer"))
    monkeypatch.setattr(interview_ai, "score_transcript", lambda t: _return(
        {"intro": {"score": 100, "reason": "x"}, "project": {"score": 0, "reason": ""},
         "domain": {"score": 40, "reason": ""}}))
    await interviews.end_interview("ai-s", InterviewEndRequest(), BackgroundTasks())
    iv = (await Applicant.get(applicant.id)).interview
    assert iv.score_source == "ai"
    assert (iv.score_intro, iv.score_project, iv.score_domain) == (100, 0, 40)


async def test_without_ai_score_is_completion(applicant):
    await _started(applicant, "ai-c")
    await interviews.end_interview("ai-c", InterviewEndRequest(), BackgroundTasks())
    assert (await Applicant.get(applicant.id)).interview.score_source == "completion"


async def test_integrity_event_is_stored(applicant):
    await _started(applicant, "ai-e")
    await interviews.record_event("ai-e", InterviewEventRequest(type="tab_hidden"))
    events = (await Applicant.get(applicant.id)).interview.proctor_events
    assert [e["type"] for e in events] == ["tab_hidden"]


def test_unknown_event_type_rejected():
    with pytest.raises(ValueError):
        InterviewEventRequest(type="lie_detected")


async def test_second_start_is_refused(applicant):
    await _started(applicant, "race-s")
    with pytest.raises(HTTPException):
        await interviews.start_interview("race-s")


# ── Snapshots ──
async def test_camera_snapshot_without_face_is_flagged_and_erasable(applicant, monkeypatch):
    _storage(monkeypatch)
    seen = _fake_vision(monkeypatch, faces=0, phones=0)
    await _started(applicant, "v-snap")
    for kind in ("camera", "screen"):
        await interviews.upload_snapshot("v-snap", UploadFile(io.BytesIO(JPEG), filename="s.jpg"), kind=kind)

    stored = await Applicant.get(applicant.id)
    iv = stored.interview
    assert seen == [JPEG, JPEG]
    assert [(s["kind"], s["faces"]) for s in iv.snapshots] == [("camera", 0), ("screen", None)]
    assert [e["type"] for e in iv.proctor_events] == ["no_face"]
    assert all(s["key"] in cascade.stored_file_keys(stored) for s in iv.snapshots)


async def test_phone_raises_event_and_is_stored(applicant, monkeypatch):
    _storage(monkeypatch)
    _fake_vision(monkeypatch, faces=1, phones=1)
    await _started(applicant, "v-phone")
    await interviews.upload_snapshot("v-phone", UploadFile(io.BytesIO(JPEG), filename="s.jpg"), kind="camera")
    iv = (await Applicant.get(applicant.id)).interview
    assert iv.snapshots[0]["phones"] == 1
    assert [e["type"] for e in iv.proctor_events] == ["phone_detected"]


async def test_live_check_keeps_only_problem_frames_and_not_too_often(applicant, monkeypatch):
    _storage(monkeypatch)
    frame = lambda: UploadFile(io.BytesIO(JPEG), filename="c.jpg")  # noqa: E731
    await _started(applicant, "v-live")

    _fake_vision(monkeypatch, faces=1, phones=0)  # one face, no phone: nothing kept
    await interviews.check_frame("v-live", frame())
    assert (await Applicant.get(applicant.id)).interview.snapshots == []

    _fake_vision(monkeypatch, faces=2, phones=1)  # a problem: kept and flagged
    await interviews.check_frame("v-live", frame())
    await interviews.check_frame("v-live", frame())  # straight after: not kept again
    iv = (await Applicant.get(applicant.id)).interview
    assert len(iv.snapshots) == 1
    assert [e["type"] for e in iv.proctor_events] == ["multiple_faces", "phone_detected"]


async def test_snapshot_is_never_stored_unchecked(applicant, monkeypatch):
    """Only the service's re-encode strips EXIF, so without it nothing is kept."""
    _storage(monkeypatch)
    uploads = []
    monkeypatch.setattr(storage_service, "upload_snapshot", lambda i, kind, data: uploads.append(data))
    await _started(applicant, "v-off")
    with pytest.raises(HTTPException) as exc:
        await interviews.upload_snapshot("v-off", UploadFile(io.BytesIO(JPEG), filename="s.jpg"), kind="camera")
    assert exc.value.status_code == 503 and uploads == []

    async def unreadable(image):
        raise interview_ai.Unreadable("Snapshot could not be read")
    monkeypatch.setattr(interview_ai, "analyse_snapshot", unreadable)
    with pytest.raises(HTTPException) as exc:
        await interviews.upload_snapshot("v-off", UploadFile(io.BytesIO(JPEG), filename="s.jpg"), kind="camera")
    assert exc.value.status_code == 400 and uploads == []


async def test_snapshot_cap_is_enforced_at_the_update(applicant, monkeypatch):
    monkeypatch.setattr(storage_service, "is_configured", lambda: True)
    monkeypatch.setattr(storage_service, "upload_snapshot", lambda i, kind, data: "snapshots/new.jpg")
    _fake_vision(monkeypatch, faces=1)
    deleted = []
    monkeypatch.setattr(storage_service, "delete_object", lambda key: deleted.append(key))
    await _started(applicant, "v-cap")
    full = [{"key": f"snapshots/{i}.jpg", "kind": "camera", "at": "t", "faces": 1}
            for i in range(interviews.MAX_SNAPSHOTS)]
    await Applicant.find_one(Applicant.id == applicant.id).update({"$set": {"interview.snapshots": full}})
    # The early len() pre-check sees a stale, empty list, so only the DB condition can stop it.
    stale = await Applicant.get(applicant.id)
    stale.interview.snapshots = []
    monkeypatch.setattr(interviews, "_active", lambda token: _return(stale))

    await interviews.upload_snapshot("v-cap", UploadFile(io.BytesIO(JPEG), filename="s.jpg"), kind="camera")
    assert len((await Applicant.get(applicant.id)).interview.snapshots) == interviews.MAX_SNAPSHOTS
    assert deleted == ["snapshots/new.jpg"]


async def test_snapshot_must_be_jpeg(applicant, monkeypatch):
    monkeypatch.setattr(storage_service, "is_configured", lambda: True)
    await _started(applicant, "v-png")
    with pytest.raises(HTTPException) as exc:
        await interviews.upload_snapshot(
            "v-png", UploadFile(io.BytesIO(b"\x89PNG...."), filename="s.png"), kind="camera"
        )
    assert exc.value.status_code == 400


# ── Voice ──
async def test_question_audio_without_voice_is_204(applicant):
    await _started(applicant, "v-tts")
    assert (await interviews.question_audio("v-tts")).status_code == 204


async def test_transcribe_failure_asks_to_type(applicant):
    await _started(applicant, "v-stt")
    with pytest.raises(HTTPException) as exc:
        await interviews.transcribe_answer("v-stt", UploadFile(io.BytesIO(b"x"), filename="a.webm"))
    assert exc.value.status_code == 503


async def test_transcription_sends_the_drive_domain(applicant, drive, monkeypatch):
    seen = []

    async def fake(audio, filename, domain=""):
        seen.append(domain)
        return "hello"
    monkeypatch.setattr(interview_ai, "transcribe", fake)
    await _started(applicant, "v-dom")
    assert await interviews.transcribe_answer("v-dom", UploadFile(io.BytesIO(b"x"), filename="a.webm")) == {"text": "hello"}
    assert seen == [drive.domain]


async def test_next_question_audio_is_prepared_in_advance(applicant, monkeypatch):
    import asyncio as aio

    spoken = []

    async def fake_speak(text):
        spoken.append(text)
        return b"RIFF" + text.encode()
    monkeypatch.setattr(interview_ai, "speak", fake_speak)
    interviews._AUDIO_CACHE.clear()
    await _started(applicant, "v-pre")

    first = await interviews.question_audio("v-pre")
    second_q = interviews.QUESTIONS[1][1]
    for _ in range(50):  # let the background prefetch finish
        if second_q in interviews._AUDIO_CACHE:
            break
        await aio.sleep(0.01)
    assert second_q in interviews._AUDIO_CACHE
    await interviews.submit_answer("v-pre", InterviewAnswerRequest(answer_text="a"))
    second = await interviews.question_audio("v-pre")
    assert second.body == b"RIFF" + second_q.encode() and first.status_code == 200
    assert spoken.count(second_q) == 1  # served from the cache, not synthesised again


# ── Screening after submission ──
async def _submitted(applicant):
    applicant.submission = Submission(github_url="https://github.com/x/y", description="A FastAPI service")
    applicant.status = ApplicantStatus.SUBMITTED
    await applicant.save()


def _fake_fit(fit):
    async def fake(drive, applicant):
        return {"fit": fit, "reason": "skills match" if fit else "different domain"}
    return fake


async def test_fit_candidate_is_invited_automatically(applicant, drive, monkeypatch):
    drive.auto_invite = True
    await drive.save()
    sent = []
    monkeypatch.setattr(interview_ai, "screen_fit", _fake_fit(True))
    monkeypatch.setattr(applicants_router, "send_interview_email", lambda **kw: _record(sent, kw))
    await _submitted(applicant)

    await applicants_router.screen_and_invite(applicant.id)

    stored = await Applicant.get(applicant.id)
    assert stored.status == ApplicantStatus.INTERVIEW_SENT
    assert stored.interview and stored.interview.token
    assert stored.screening["fit"] is True
    assert sent and stored.interview.token in sent[0]["interview_link"]
    assert stored.screening["auto_invited"] is True


async def test_not_fit_or_ai_down_waits_for_a_person(applicant, monkeypatch):
    sent = []
    monkeypatch.setattr(applicants_router, "send_interview_email", lambda **kw: _record(sent, kw))
    for fake in (_fake_fit(False), _none):  # _none: the service did not answer
        monkeypatch.setattr(interview_ai, "screen_fit", fake)
        await _submitted(applicant)
        await applicants_router.screen_and_invite(applicant.id)
        stored = await Applicant.get(applicant.id)
        assert stored.status == ApplicantStatus.SUBMITTED  # never rejected
        assert stored.screening["fit"] is False and stored.screening["reason"]
    assert sent == []


async def test_recruiter_decision_first_wins(applicant, drive, monkeypatch):
    drive.auto_invite = True
    await drive.save()
    sent = []
    monkeypatch.setattr(interview_ai, "screen_fit", _fake_fit(True))
    monkeypatch.setattr(applicants_router, "send_interview_email", lambda **kw: _record(sent, kw))
    await _submitted(applicant)
    applicant.status = ApplicantStatus.REJECTED
    await applicant.save()

    await applicants_router.screen_and_invite(applicant.id)
    assert (await Applicant.get(applicant.id)).status == ApplicantStatus.REJECTED
    assert sent == []


async def test_fit_without_recruiter_opt_in_only_suggests(applicant, monkeypatch):
    sent = []
    monkeypatch.setattr(interview_ai, "screen_fit", _fake_fit(True))
    monkeypatch.setattr(applicants_router, "send_interview_email", lambda **kw: _record(sent, kw))
    await _submitted(applicant)  # the drive fixture leaves auto_invite off

    await applicants_router.screen_and_invite(applicant.id)
    stored = await Applicant.get(applicant.id)
    assert stored.status == ApplicantStatus.SUBMITTED
    assert stored.screening["fit"] is True
    assert sent == []
    # The page must not claim an invite went out.
    assert "auto_invited" not in stored.screening


# ── GitHub drives follow auto_invite; unscreened work is picked up later ──
async def _apply_github(drive, monkeypatch, fit=True):
    drive.task_type = TaskType.GITHUB
    await drive.save()
    sent, app_mail = [], []
    monkeypatch.setattr(interview_ai, "screen_fit", _fake_fit(fit))
    monkeypatch.setattr(applicants_router, "send_interview_email", lambda **kw: _record(sent, kw))

    async def _mail(**kw):
        app_mail.append(kw)

    monkeypatch.setattr(applicants_router, "send_application_email", _mail)
    bt = BackgroundTasks()
    body = ApplyRequest(confirm_age=True, name="Gita Hub", email="gita@example.com", github_url="https://github.com/x/y",
                        linkedin_url="https://linkedin.com/in/gita")
    await apply(drive.link_token, body, bt)
    await bt()
    stored = await Applicant.find_one(Applicant.email == "gita@example.com")
    return stored, sent, app_mail


async def test_github_drive_without_auto_invite_waits_for_recruiter(drive, monkeypatch):
    stored, sent, app_mail = await _apply_github(drive, monkeypatch)
    assert stored.status == ApplicantStatus.SUBMITTED
    assert stored.submission.github_url == "https://github.com/x/y"
    assert stored.interview is None and sent == [] and len(app_mail) == 1


async def test_github_drive_with_auto_invite_is_screened(drive, monkeypatch):
    drive.auto_invite = True
    stored, sent, _ = await _apply_github(drive, monkeypatch)
    assert stored.screening["fit"] is True
    assert stored.status == ApplicantStatus.INTERVIEW_SENT and len(sent) == 1


async def test_screen_pending_skips_fresh_and_screens_old(applicant, monkeypatch):
    monkeypatch.setattr(interview_ai, "screen_fit", _fake_fit(False))
    await _submitted(applicant)
    assert await applicants_router.screen_pending() == 0  # just submitted
    assert not (await Applicant.get(applicant.id)).screening

    applicant.submission.submitted_at = datetime.now(timezone.utc) - timedelta(seconds=120)
    await applicant.save()
    assert await applicants_router.screen_pending() == 1
    assert (await Applicant.get(applicant.id)).screening["reason"]
    assert await applicants_router.screen_pending() == 0  # screened once, never again


# ── Greeting, wrap-up and the candidate's closing turns ──
async def _answer_all(token):
    last = None
    for _ in interviews.QUESTIONS:
        last = await interviews.submit_answer(token, InterviewAnswerRequest(answer_text="an answer"))
    return last


async def test_greeting_names_the_candidate_and_drive_then_asks_question_one(applicant, drive):
    applicant.interview = Interview(token="g-1")
    await applicant.save()
    start = await interviews.start_interview("g-1")
    assert start.phase == "greeting"
    assert start.first_question.startswith("Hello Alex, welcome to your interview for Frontend Engineer.")
    assert start.first_question.endswith(interviews.QUESTIONS[0][1])
    phase, text = await interviews._prompt(await Applicant.get(applicant.id))
    assert (phase, text) == ("greeting", start.first_question)


async def test_last_answer_leads_to_wrap_up_and_never_ends(applicant):
    await _started(applicant, "g-2")
    last = await _answer_all("g-2")
    assert (last.phase, last.is_last, last.next_question) == ("wrap_up", False, interviews.WRAP_UP_LINE)
    assert (await Applicant.get(applicant.id)).interview.ended_at is None


async def test_closing_reply_is_noted_then_more_then_capped(applicant):
    await _started(applicant, "g-3")
    await _answer_all("g-3")
    asked = await interviews.submit_answer("g-3", InterviewAnswerRequest(answer_text="What are the next steps?"))
    assert asked.phase == "confirm_end" and asked.next_question.startswith(interviews.NOTED_QUESTION_LINE)
    assert interviews.CONFIRM_LINE in asked.next_question and not asked.is_last
    more = await interviews.submit_answer("g-3", InterviewAnswerRequest(intent="more"))
    assert (more.phase, more.next_question) == ("more", interviews.MORE_LINE)
    noted = await interviews.submit_answer("g-3", InterviewAnswerRequest(answer_text="I also know Rust."))
    assert noted.next_question.startswith(interviews.NOTED_LINE)
    await interviews.submit_answer("g-3", InterviewAnswerRequest(intent="more"))
    final = await interviews.submit_answer("g-3", InterviewAnswerRequest(answer_text="Thanks."))
    assert final.phase == "confirm_end" and final.is_last and interviews.FINAL_LINE in final.next_question
    for body in (InterviewAnswerRequest(intent="more"), InterviewAnswerRequest(answer_text="one more")):
        with pytest.raises(HTTPException) as exc:
            await interviews.submit_answer("g-3", body)
        assert exc.value.status_code == 409
    transcript = (await Applicant.get(applicant.id)).interview.transcript
    closing = [t for t in transcript if t["round"] == "closing"]
    assert len(closing) == interviews.MAX_CLOSING_TURNS
    assert closing[0]["question"] == interviews.WRAP_UP_LINE and closing[1]["question"] == interviews.MORE_LINE


async def test_more_before_the_end_question_changes_nothing(applicant):
    await _started(applicant, "g-4")
    resp = await interviews.submit_answer("g-4", InterviewAnswerRequest(intent="more"))
    assert resp.phase == "greeting" and resp.next_question == interviews.QUESTIONS[0][1]
    assert (await Applicant.get(applicant.id)).interview.transcript == []


async def test_completion_score_ignores_closing_and_follow_up_turns(applicant):
    for token, side in (("g-5", "closing"), ("f-5", "follow_up")):
        applicant.interview = None
        await applicant.save()
        await _started(applicant, token)
        await Applicant.find_one(Applicant.id == applicant.id).update({"$set": {"interview.transcript": [
            {"round": side, "parent": 0, "question": "q", "answer": "a"}] * 3}})
        await interviews.end_interview(token, InterviewEndRequest(), BackgroundTasks())
        assert (await Applicant.get(applicant.id)).interview.total_score == 0


async def test_question_audio_speaks_the_phase_line_and_prefetches_the_next(applicant, monkeypatch):
    import asyncio as aio

    async def fake_speak(text):
        return b"RIFF" + text.encode()
    monkeypatch.setattr(interview_ai, "speak", fake_speak)
    interviews._AUDIO_CACHE.clear()
    await _started(applicant, "g-6")
    await _answer_all("g-6")
    first = await interviews.question_audio("g-6")
    assert first.body == b"RIFF" + interviews.WRAP_UP_LINE.encode()
    await interviews.submit_answer("g-6", InterviewAnswerRequest(answer_text="No, thanks."))
    confirm = f"{interviews.NOTED_LINE} {interviews.CONFIRM_LINE}"
    for _ in range(50):
        if confirm in interviews._AUDIO_CACHE:
            break
        await aio.sleep(0.01)
    assert confirm in interviews._AUDIO_CACHE


async def test_question_audio_says_out_of_time_at_the_limit(applicant, monkeypatch):
    async def fake_speak(text):
        return text.encode()
    monkeypatch.setattr(interview_ai, "speak", fake_speak)
    await _started(applicant, "g-7")
    late = datetime.now(timezone.utc) - timedelta(seconds=interviews.MAX_DURATION_SECONDS)
    await Applicant.find_one(Applicant.id == applicant.id).update({"$set": {"interview.started_at": late}})
    assert (await interviews.question_audio("g-7")).body == interviews.OUT_OF_TIME_LINE.encode()


# ── Adaptive follow-ups ──
def _always_follow_up(monkeypatch, calls):
    async def fake(question, answer):
        calls.append(question)
        return f"Can you say more about {len(calls)}?"
    monkeypatch.setattr(interview_ai, "follow_up", fake)


async def test_follow_up_is_asked_once_and_stored_with_its_parent(applicant, monkeypatch):
    calls = []
    _always_follow_up(monkeypatch, calls)
    await _started(applicant, "f-1")
    first = await interviews.submit_answer("f-1", InterviewAnswerRequest(answer_text="dunno"))
    assert (first.phase, first.next_question) == ("follow_up", "Can you say more about 1?")
    assert first.round_name == interviews.QUESTIONS[0][0]
    after = await interviews.submit_answer("f-1", InterviewAnswerRequest(answer_text="still dunno"))
    assert (after.phase, after.next_question) == ("question", interviews.QUESTIONS[1][1])
    assert len(calls) == 1  # a follow-up answer never earns another follow-up
    t = (await Applicant.get(applicant.id)).interview.transcript
    assert t[1] | {"timestamp": ""} == {"round": "follow_up", "parent": 0, "question": "Can you say more about 1?",
                                        "answer": "still dunno", "timestamp": ""}


async def test_follow_ups_are_capped_and_never_after_the_last_question(applicant, monkeypatch):
    calls = []
    _always_follow_up(monkeypatch, calls)
    await _started(applicant, "f-2")
    phases = []
    for _ in range(40):
        resp = await interviews.submit_answer("f-2", InterviewAnswerRequest(answer_text="dunno"))
        phases.append(resp.phase)
        if resp.phase == "wrap_up":
            break
    assert phases.count("follow_up") == interviews.MAX_FOLLOW_UPS == len(calls)
    t = (await Applicant.get(applicant.id)).interview.transcript
    assert t[-1]["question"] == interviews.QUESTIONS[-1][1] and "follow_up" not in t[-1]


async def test_last_question_never_gets_a_follow_up(applicant, monkeypatch):
    calls = []
    _always_follow_up(monkeypatch, calls)
    await _started(applicant, "f-3")
    await Applicant.find_one(Applicant.id == applicant.id).update({"$set": {"interview.transcript": [
        {"round": r, "question": q, "answer": "a"} for r, q in interviews.QUESTIONS[:-1]]}})
    last = await interviews.submit_answer("f-3", InterviewAnswerRequest(answer_text="dunno"))
    assert last.phase == "wrap_up" and calls == []


async def test_follow_up_audio_is_prepared_when_it_is_asked(applicant, monkeypatch):
    import asyncio as aio

    _always_follow_up(monkeypatch, [])

    async def fake_speak(text):
        return text.encode()
    monkeypatch.setattr(interview_ai, "speak", fake_speak)
    interviews._AUDIO_CACHE.clear()
    await _started(applicant, "f-4")
    await interviews.submit_answer("f-4", InterviewAnswerRequest(answer_text="dunno"))
    for _ in range(50):
        if "Can you say more about 1?" in interviews._AUDIO_CACHE:
            break
        await aio.sleep(0.01)
    assert "Can you say more about 1?" in interviews._AUDIO_CACHE
    assert (await interviews.question_audio("f-4")).body == b"Can you say more about 1?"
