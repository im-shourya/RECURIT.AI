"""
RECRUIT.AI — Applicants Router (Public Endpoints)
GET  /apply/{link_token}           — Drive details for the apply form
POST /apply/{link_token}           — Submit an application
POST /submit/{submit_token}        — Submit task/GitHub work
POST /submit/{submit_token}/upload — Upload a submission file
GET  /status/{submit_token}        — Candidate's own application status

Every route here is reached by an unguessable token, never by a database id.
"""

import logging
import secrets
from datetime import datetime, timedelta, timezone
from functools import partial

from anyio import to_thread
from fastapi import (
    APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile, status,
)
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from pymongo.errors import DuplicateKeyError

from app.config import get_settings
from app.models.documents import (
    AuditAction,
    Applicant,
    ApplicantStatus,
    Drive,
    DriveStatus,
    EmailLogEntry,
    EmailType,
    Interview,
    NotificationKind,
    Organisation,
    Submission,
    TaskType,
    utc_today,
)
from app.models.schemas import (
    ApplicantResponse,
    ApplicantStatusView,
    ApplyAcceptedResponse,
    ApplyRequest,
    CorrectionRequest,
    DrivePublicResponse,
    FileUploadResponse,
    SubmissionCreateRequest,
    SubmissionResponse,
)
from app.integrations import git_analyzer, interview_ai
from app.services import audit, cascade, notifications, storage_service
from app.services import resume as resume_service
from app.services.email_service import send_application_email, send_interview_email
from app.services.rate_limit import RateLimit

settings = get_settings()
log = logging.getLogger("recruit.applicants")
router = APIRouter(tags=["Applicants (Public)"])


async def _applicant_by_submit_token(submit_token: str) -> Applicant:
    """
    Resolve the submission capability token.

    An unknown token returns the same 404 as a missing applicant, so the
    endpoint cannot be used to probe which tokens exist.
    """
    applicant = await Applicant.find_one(Applicant.submit_token == submit_token)
    if not applicant:
        raise HTTPException(status_code=404, detail="Submission link is invalid")
    return applicant


async def _drive_open_for_submission(applicant: Applicant) -> Drive:
    """
    The drive, if it will still take this applicant's work.

    Applied to both the submission and the upload route, so a closed drive
    does not keep accepting files it will never look at.
    """
    drive = await Drive.get(applicant.drive_id)
    if not drive:
        raise HTTPException(status_code=404, detail="Recruitment drive not found")
    # A GitHub drive takes the repository on the apply form; it has no task.
    if drive.task_type != TaskType.TASK:
        raise HTTPException(status_code=400, detail="This drive does not take task submissions")
    # The same rule the apply endpoint uses: a submit token issued while the
    # drive was open is not a way around it being closed.
    if drive.status != DriveStatus.ACTIVE:
        raise HTTPException(
            status_code=400, detail="This drive is no longer accepting submissions"
        )
    if drive.task_deadline and drive.task_deadline < utc_today():
        raise HTTPException(status_code=400, detail="Submission deadline has passed")
    return drive


def new_interview() -> Interview:
    """A fresh interview with its own capability token and expiry."""
    return Interview(
        token=secrets.token_urlsafe(32),
        expires_at=datetime.now(timezone.utc)
        + timedelta(days=settings.INTERVIEW_TOKEN_TTL_DAYS),
    )


# ──────────────────────────────────────────────
# DRIVE INFO FOR THE APPLY FORM
# ──────────────────────────────────────────────
@router.get(
    "/apply/{link_token}",
    response_model=DrivePublicResponse,
    # Generous: this is a page load, and a drive link is shared widely.
    dependencies=[Depends(RateLimit("apply_view", limit=120, window_seconds=3600,
                                    key_param="link_token"))],
)
async def get_drive_for_apply(link_token: str, background_tasks: BackgroundTasks):
    # Wake a sleeping AI instance while the candidate fills in the form.
    background_tasks.add_task(interview_ai.wake)
    drive = await Drive.find_one(Drive.link_token == link_token)
    if not drive:
        raise HTTPException(status_code=404, detail="Recruitment drive not found")
    if drive.status != DriveStatus.ACTIVE:
        raise HTTPException(
            status_code=400,
            detail="This recruitment drive is no longer accepting applications",
        )
    if drive.apply_deadline < utc_today():
        raise HTTPException(status_code=400, detail="Application deadline has passed")

    org = await Organisation.get(drive.org_id)

    return DrivePublicResponse(
        id=drive.id,
        name=drive.name,
        domain=drive.domain,
        task_type=drive.task_type.value,
        task_description=drive.task_description,
        question_level=drive.question_level.value,
        apply_deadline=drive.apply_deadline,
        task_deadline=drive.task_deadline,
        organisation_name=org.name if org else "",
        # An uploaded logo is a private object key, so it is signed here. The
        # apply page loads immediately after this call, well inside the five
        # minutes the link is good for.
        organisation_logo=storage_service.resolve_logo_url(org.logo_url if org else ""),
        status=drive.status.value,
    )


# ──────────────────────────────────────────────
# SUBMIT AN APPLICATION
# ──────────────────────────────────────────────
# Resends of an existing submit link, per drive and email.
_resend_limit = RateLimit("apply-resend", limit=3, window_seconds=3600)


@router.post(
    "/apply/{link_token}",
    response_model=ApplyAcceptedResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(RateLimit("apply", limit=10, window_seconds=3600))],
)
async def submit_application(
    link_token: str,
    background_tasks: BackgroundTasks,
    # Multipart: the ApplyRequest JSON in `payload`, plus the required résumé.
    payload: str = Form(...),
    resume: UploadFile = File(...),
):
    try:
        body = ApplyRequest.model_validate_json(payload)
    except ValidationError as exc:
        raise RequestValidationError(exc.errors(include_url=False, include_context=False))

    drive = await Drive.find_one(Drive.link_token == link_token)
    if not drive:
        raise HTTPException(status_code=404, detail="Recruitment drive not found")
    if drive.status != DriveStatus.ACTIVE:
        raise HTTPException(
            status_code=400, detail="This drive is no longer accepting applications"
        )
    if drive.apply_deadline < utc_today():
        raise HTTPException(status_code=400, detail="Application deadline has passed")

    # Read and checked before the duplicate check, so a bad file reads the
    # same whether or not this email already applied (#193).
    ext = resume_service.extension(resume.filename or "")
    if not ext:
        raise HTTPException(status_code=400, detail="Upload your résumé as a PDF or Word (.docx) document")
    data = await resume.read(resume_service.MAX_BYTES + 1)
    if len(data) > resume_service.MAX_BYTES:
        raise HTTPException(status_code=400, detail="Your résumé must be 5 MB or smaller")
    if not data.startswith(resume_service.MAGIC[ext]):
        raise HTTPException(status_code=400, detail=resume_service.UNREADABLE)
    try:
        # Read and scrubbed by the AI service; None when it is unavailable.
        text = await interview_ai.extract_resume(data, ext, body.name)
    except interview_ai.Unreadable as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    org = await Organisation.get(drive.org_id)
    org_name = org.name if org else ""

    applicant = Applicant(
        drive_id=drive.id,
        org_id=drive.org_id,
        name=body.name,
        email=body.email,
        reg_no=body.reg_no,
        skills=body.skills,
        primary_domain=body.primary_domain,
        github_url=body.github_url,
        linkedin_url=body.linkedin_url,
        website_url=body.website_url,
        status=ApplicantStatus.APPLIED,
        # Capability token for the submission endpoint, so that route never
        # keys off a bare id.
        submit_token=secrets.token_urlsafe(32),
        consents={"age_18_plus": True, "notice": PRIVACY_NOTICE_VERSION,
                  "at": datetime.now(timezone.utc).isoformat()},
        resume={
            "filename": (resume.filename or "").replace("\\", "/").split("/")[-1][:120],
            "uploaded_at": datetime.now(timezone.utc),
            # Unreadable by the service right now: the original file is still kept.
            "status": "queued" if text else "failed",
            # Contact details already removed by the service; deleted once parsed.
            **({"text": text} if text else {}),
        },
    )

    try:
        await applicant.insert()
    except DuplicateKeyError:
        # The new upload is discarded: nothing was stored for it.
        # The pre-check is a read before a write, so two concurrent requests
        # could both pass it. The unique index on (drive_id, email) is what
        # actually closes that window; a double-click reads the same as
        # applying twice.
        #
        # A duplicate reads exactly like a first apply, so nobody can block a
        # candidate or learn that an email applied (#193). The existing link
        # goes back to that inbox only, a few times an hour at most.
        existing = await Applicant.find_one(
            Applicant.drive_id == drive.id, Applicant.email == applicant.email
        )
        try:
            _resend_limit.check(f"{drive.id}:{applicant.email}")
        except HTTPException:
            existing = None
        if existing and existing.submit_token:
            resend_log = EmailLogEntry(type=EmailType.APPLIED)
            # Targeted push so a concurrent recruiter decision is never overwritten.
            await Applicant.find_one(Applicant.id == existing.id).update(
                {"$push": {"email_logs": resend_log.model_dump()}}
            )
            background_tasks.add_task(
                send_application_email,
                to_email=existing.email,
                to_name=existing.name,
                drive_name=drive.name,
                org_name=org_name,
                submission_link=f"{settings.FRONTEND_URL}/submit/{existing.submit_token}",
                outbox_id=resend_log.outbox_id,
                org_id=existing.org_id,
            )
        if drive.task_type == TaskType.TASK:
            applicant.status = ApplicantStatus.TASK_SENT
        elif drive.task_type == TaskType.GITHUB and body.github_url:
            applicant.status = ApplicantStatus.SUBMITTED
        return ApplyAcceptedResponse(
            id=applicant.id,
            drive_id=applicant.drive_id,
            name=applicant.name,
            email=applicant.email,
            status=applicant.status.value,
            applied_at=applicant.applied_at,
        )

    if storage_service.is_configured():
        try:
            applicant.resume["key"] = await to_thread.run_sync(
                storage_service.upload_resume, applicant.id, ext, data
            )
        except (storage_service.StorageError, ValueError) as exc:
            # The application stands; the parsed résumé still reaches the recruiter.
            log.error("resume upload failed", extra={"error": type(exc).__name__})

    submission_link = f"{settings.FRONTEND_URL}/submit/{applicant.submit_token}"

    # The log entry names the outbox document that will carry the
    # confirmation, and the outbox writes the delivery outcome back to it.
    applied_log = EmailLogEntry(type=EmailType.APPLIED)
    applicant.email_logs.append(applied_log)

    if drive.task_type == TaskType.TASK:
        applicant.status = ApplicantStatus.TASK_SENT
        background_tasks.add_task(
            send_application_email,
            to_email=applicant.email,
            to_name=applicant.name,
            drive_name=drive.name,
            org_name=org_name,
            submission_link=submission_link,
            outbox_id=applied_log.outbox_id,
            org_id=applicant.org_id,
        )

    elif drive.task_type == TaskType.GITHUB:
        if body.github_url:
            # Same path as a task submission: wait for a recruiter, or the AI
            # screen invites when the drive has auto_invite on.
            applicant.submission = Submission(github_url=body.github_url)
            applicant.status = ApplicantStatus.SUBMITTED
            background_tasks.add_task(
                send_application_email,
                to_email=applicant.email,
                to_name=applicant.name,
                drive_name=drive.name,
                org_name=org_name,
                submission_link=submission_link,
                outbox_id=applied_log.outbox_id,
                org_id=applicant.org_id,
            )
            if drive.auto_invite:
                background_tasks.add_task(screen_and_invite, applicant.id)
        else:
            background_tasks.add_task(
                send_application_email,
                to_email=applicant.email,
                to_name=applicant.name,
                drive_name=drive.name,
                org_name=org_name,
                submission_link=submission_link,
                outbox_id=applied_log.outbox_id,
                org_id=applicant.org_id,
            )

    await applicant.save()

    await notifications.about_applicant(
        applicant,
        NotificationKind.APPLICATION_RECEIVED,
        title="New application",
        body=f"{applicant.name} applied to {drive.name}",
    )

    return ApplyAcceptedResponse(
        id=applicant.id,
        drive_id=applicant.drive_id,
        name=applicant.name,
        email=applicant.email,
        status=applicant.status.value,
        applied_at=applicant.applied_at,
    )


# ──────────────────────────────────────────────
# SUBMIT TASK / GITHUB PROJECT
# ──────────────────────────────────────────────
@router.post(
    "/submit/{submit_token}",
    response_model=SubmissionResponse,
    status_code=status.HTTP_201_CREATED,
    # One submission is expected; the rest is retries after an error.
    dependencies=[Depends(RateLimit("submit", limit=10, window_seconds=3600,
                                    key_param="submit_token"))],
)
async def submit_task(
    submit_token: str,
    body: SubmissionCreateRequest,
    background_tasks: BackgroundTasks,
):
    """
    Keyed on an unguessable token rather than the applicant's id. The old
    route accepted a bare id, so anyone holding or guessing one could submit
    on another candidate's behalf.
    """
    applicant = await _applicant_by_submit_token(submit_token)

    if applicant.submission:
        raise HTTPException(status_code=400, detail="You have already submitted")

    drive = await _drive_open_for_submission(applicant)

    # The key is later signed and deleted, so it must be one our upload wrote
    # for this applicant (see storage_service.build_key).
    if body.file_url and (
        not body.file_url.startswith(f"submissions/{applicant.id}/")
        or ".." in body.file_url
    ):
        raise HTTPException(status_code=400, detail="Invalid file reference")

    applicant.submission = Submission(
        file_url=body.file_url,
        github_url=body.github_url,
        description=body.description,
    )
    # The candidate waits here until a recruiter has looked at the work and
    # invites them (POST /applicants/{id}/invite). Inviting straight from
    # submission meant everyone who submitted anything was interviewed.
    applicant.status = ApplicantStatus.SUBMITTED
    await applicant.save()
    # After the response, so the candidate never waits on the model.
    background_tasks.add_task(screen_and_invite, applicant.id)

    await notifications.about_applicant(
        applicant,
        NotificationKind.SUBMISSION_RECEIVED,
        title="Task submitted",
        body=f"{applicant.name} submitted their work for {drive.name}. "
        "Review it to decide on an interview.",
    )

    return SubmissionResponse(
        id=applicant.id,
        applicant_id=applicant.id,
        file_url=applicant.submission.file_url,
        github_url=applicant.submission.github_url,
        description=applicant.submission.description,
        repolens_analysis=applicant.submission.repolens_analysis or {},
        submitted_at=applicant.submission.submitted_at,
    )


def _analysis_blocks(applicant) -> bool:
    """True while a GitHub repo analysis is still expected (feature on, not done/failed)."""
    sub = applicant.submission
    return bool(
        git_analyzer.enabled() and sub and sub.github_url
        and (sub.repolens_analysis or {}).get("status") not in ("done", "failed")
    )


_ANALYSIS_ATTEMPTS = 3
_ANALYSIS_DEADLINE = timedelta(minutes=30)


async def analyse_pending(limit: int = 5) -> int:
    """Start and poll git analyzer jobs for submitted GitHub repos. Never raises per row."""
    if not git_analyzer.enabled():
        return 0
    rows = await Applicant.find(
        Applicant.status == ApplicantStatus.SUBMITTED,
        {"submission.github_url": {"$nin": ["", None]},
         "submission.repolens_analysis.status": {"$nin": ["done", "failed"]}},
    ).limit(limit).to_list()
    now = datetime.now(timezone.utc)
    for row in rows:
        try:
            state = dict(row.submission.repolens_analysis or {})
            attempts = state.get("attempts", 0)
            started = datetime.fromisoformat(state["started_at"]) if state.get("started_at") else now
            repo_id = state.get("repo_id")
            if repo_id:
                outcome, result = await git_analyzer.fetch(repo_id)
                if outcome == "done":
                    summary, data = git_analyzer.summarise(result)
                    state = {"status": "done", "summary": summary, "data": data}
                elif outcome == "failed":
                    attempts, repo_id = attempts + 1, None
            else:
                repo_id = await git_analyzer.start(row.submission.github_url)
                attempts += 1
                started = now
            if state.get("status") != "done":
                if attempts >= _ANALYSIS_ATTEMPTS and not repo_id or now - started > _ANALYSIS_DEADLINE:
                    state = {"status": "failed", "attempts": attempts}
                else:
                    state = {"status": "queued", "repo_id": repo_id, "attempts": attempts,
                             "started_at": started.isoformat()}
            await Applicant.find_one(Applicant.id == row.id).update(
                {"$set": {"submission.repolens_analysis": state}})
        except Exception as exc:
            log.error("repo analysis failed", extra={"error": type(exc).__name__})
    return len(rows)


async def screen_and_invite(applicant_id) -> None:
    """
    AI fit check after a submission. The verdict is always stored for the
    recruiter. Only when the drive's recruiter turned on auto_invite does a fit
    send the interview invitation, as the Invite button would. Not fit, or the
    AI failed: the candidate stays submitted for a recruiter to decide.
    """
    applicant = await Applicant.get(applicant_id)
    drive = await Drive.get(applicant.drive_id) if applicant else None
    if not applicant or not drive or applicant.status != ApplicantStatus.SUBMITTED:
        return

    if _analysis_blocks(applicant):
        return  # analyse_pending finishes or fails it; the sweeper screens after

    result = await interview_ai.screen_fit(drive, applicant)
    screening = {
        # False when no model answered, so the page does not present it as a verdict.
        "ran": result is not None,
        "fit": bool(result and result["fit"]),
        "reason": result["reason"] if result else "AI check unavailable; review manually.",
        "at": datetime.now(timezone.utc).isoformat(),
    }

    # The AI's yes is not enough on its own: the drive must still be open and
    # there must be real work to look at.
    sub = applicant.submission
    has_work = bool(sub and (sub.github_url or sub.file_url))
    if screening["fit"] and drive.auto_invite and not has_work:
        screening["reason"] += " Not invited automatically: no GitHub link or file was submitted."
    if not screening["fit"] or not drive.auto_invite or drive.status != DriveStatus.ACTIVE or not has_work:
        await Applicant.find_one(Applicant.id == applicant.id).update({"$set": {"screening": screening}})
        return

    interview = new_interview()
    email_log = EmailLogEntry(type=EmailType.INTERVIEW)
    # Recorded so the page only says "sent automatically" when it was.
    screening["auto_invited"] = True
    # Conditional on still being "submitted": a recruiter who invited or
    # decided in the meantime wins, and no second link is minted.
    result = await Applicant.find_one(
        Applicant.id == applicant.id, Applicant.status == ApplicantStatus.SUBMITTED
    ).update({
        "$set": {
            "screening": screening,
            "status": ApplicantStatus.INTERVIEW_SENT.value,
            "interview": interview.model_dump(),
        },
        "$push": {"email_logs": email_log.model_dump()},
    })
    if not result or result.modified_count != 1:
        return

    await audit.record(
        org_id=applicant.org_id,
        action=AuditAction.APPLICANT_INVITED,
        entity_type="applicant",
        entity_id=applicant.id,
        entity_label=applicant.name,
        detail={"drive": drive.name, "by": "ai_screening", "reason": screening["reason"]},
    )
    await send_interview_email(
        to_email=applicant.email,
        to_name=applicant.name,
        drive_name=drive.name,
        interview_link=f"{settings.FRONTEND_URL}/interview/{interview.token}",
        outbox_id=email_log.outbox_id,
        org_id=applicant.org_id,
    )


async def screen_pending(limit: int = 10) -> int:
    """Screen submissions the in-process task never finished (restart, crash)."""
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=60)
    rows = await Applicant.find(
        Applicant.status == ApplicantStatus.SUBMITTED,
        {"submission.submitted_at": {"$lt": cutoff}},
        {"$or": [{"screening": {}}, {"screening": None}]},
    ).limit(limit).to_list()
    for row in rows:
        try:
            await screen_and_invite(row.id)
        except Exception as exc:
            log.error("pending screening failed", extra={"error": type(exc).__name__})
    return len(rows)


# ──────────────────────────────────────────────
# UPLOAD A SUBMISSION FILE
# ──────────────────────────────────────────────
@router.post(
    "/submit/{submit_token}/upload",
    response_model=FileUploadResponse,
    # Each accepted upload is up to 10MB of object storage, so this is a
    # spend limit as much as an abuse limit.
    dependencies=[Depends(RateLimit("submit_upload", limit=10, window_seconds=3600,
                                    key_param="submit_token"))],
)
async def upload_submission_file(
    submit_token: str,
    file: UploadFile = File(...),
):
    """
    Upload is a separate step from creating the submission, so an interrupted
    upload leaves no half-finished application behind.
    """
    applicant = await _applicant_by_submit_token(submit_token)

    if applicant.submission:
        raise HTTPException(status_code=400, detail="You have already submitted")

    await _drive_open_for_submission(applicant)

    if not storage_service.is_configured():
        raise HTTPException(
            status_code=503,
            detail="File uploads are not available: object storage is not configured",
        )

    try:
        # Blocking S3 I/O: run it in a worker thread so one slow upload does
        # not stall every other request on this worker.
        key = await to_thread.run_sync(
            partial(
                storage_service.upload_submission_file,
                applicant_id=applicant.id,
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
        # Not surfaced verbatim: it can carry bucket names and credential detail.
        log.error(
            "submission upload failed",
            extra={"applicant_id": str(applicant.id), "error": str(exc)},
        )
        raise HTTPException(status_code=502, detail="Upload failed, please try again")

    return FileUploadResponse(file_url=key, filename=file.filename or "")


# The privacy notice an applicant accepted; bump when the policy changes.
PRIVACY_NOTICE_VERSION = "2026-12-05"


def _grievance_email() -> str:
    return settings.GRIEVANCE_EMAIL or settings.SUPPORT_EMAIL


# ──────────────────────────────────────────────
# CANDIDATE SELF-SERVICE STATUS
# ──────────────────────────────────────────────
@router.get(
    "/status/{submit_token}",
    response_model=ApplicantStatusView,
    # Candidates refresh this while they wait, so it is deliberately loose.
    dependencies=[Depends(RateLimit("status", limit=120, window_seconds=3600,
                                    key_param="submit_token"))],
)
async def get_own_status(submit_token: str):
    """
    Reuses the token the candidate already holds, so no new credential is
    introduced.

    Deliberately narrow: progress, deadlines and the final outcome, but never
    the interview score or transcript. Those are the
    recruiter's evidence, and showing them mid-process would tell a candidate
    how they are being graded while they are still being graded.
    """
    applicant = await _applicant_by_submit_token(submit_token)
    drive = await Drive.get(applicant.drive_id)
    org = await Organisation.get(applicant.org_id)

    decided = applicant.status in (ApplicantStatus.SELECTED, ApplicantStatus.REJECTED)

    return ApplicantStatusView(
        name=applicant.name,
        drive_name=drive.name if drive else "",
        organisation_name=org.name if org else "",
        status=applicant.status.value,
        applied_at=applicant.applied_at,
        task_type=drive.task_type.value if drive else "",
        task_description=(drive.task_description or "") if drive else "",
        task_deadline=drive.task_deadline if drive else None,
        has_submitted=applicant.submission is not None,
        interview_completed=bool(applicant.interview and applicant.interview.ended_at),
        decision=applicant.status.value if decided else None,
        grievance_email=_grievance_email(),
    )


# ──────────────────────────────────────────────
# CANDIDATE DATA RIGHTS (DPDP Act: access, correction, erasure)
# ──────────────────────────────────────────────
_rights_limit = RateLimit("data_rights", limit=10, window_seconds=3600, key_param="submit_token")


@router.get("/status/{submit_token}/export", dependencies=[Depends(_rights_limit)])
async def export_own_data(submit_token: str):
    """
    Everything held about the candidate, as JSON. Storage keys and internal
    tokens are left out: they are not personal data and would grant access.
    """
    applicant = await _applicant_by_submit_token(submit_token)
    drive = await Drive.get(applicant.drive_id)
    iv = applicant.interview
    sub = applicant.submission
    resume = applicant.resume or {}
    await audit.record(org_id=applicant.org_id, action=AuditAction.APPLICANT_DATA_EXPORTED,
                       entity_type="applicant", entity_id=applicant.id)
    return {
        "application": {
            "name": applicant.name, "email": applicant.email, "reg_no": applicant.reg_no,
            "skills": applicant.skills, "primary_domain": applicant.primary_domain,
            "github_url": applicant.github_url, "linkedin_url": applicant.linkedin_url,
            "website_url": applicant.website_url, "status": applicant.status.value,
            "applied_at": applicant.applied_at, "drive": drive.name if drive else "",
            "consents": applicant.consents,
        },
        "resume": {k: resume.get(k) for k in ("filename", "uploaded_at", "status", "parsed", "ats")
                   if k in resume},
        "submission": {"github_url": sub.github_url, "description": sub.description,
                       "has_file": bool(sub.file_url), "submitted_at": sub.submitted_at} if sub else None,
        "screening": applicant.screening or None,
        "interview": {
            "started_at": iv.started_at, "ended_at": iv.ended_at, "transcript": iv.transcript,
            "scores": {"intro": iv.score_intro, "project": iv.score_project,
                       "domain": iv.score_domain, "total": iv.total_score,
                       "source": iv.score_source, "ai_feedback": iv.ai_feedback},
            "integrity_events": iv.proctor_events,
            "snapshots": len(iv.snapshots or []),
        } if iv else None,
        "emails": [{"type": e.type.value, "status": e.status.value, "sent_at": e.sent_at} for e in applicant.email_logs],
        "grievance_email": _grievance_email(),
    }


@router.post("/status/{submit_token}/erasure", status_code=status.HTTP_204_NO_CONTENT,
             dependencies=[Depends(_rights_limit)])
async def erase_own_data(submit_token: str):
    """
    The candidate withdraws and erases their application. Same erasure as an
    owner deleting them: the record, embedded data and stored files. The audit
    entry and a notification to the organisation outlive it, without the name.
    """
    applicant = await _applicant_by_submit_token(submit_token)
    drive = await Drive.get(applicant.drive_id)
    keys = cascade.stored_file_keys(applicant)
    await audit.record(org_id=applicant.org_id, action=AuditAction.APPLICANT_SELF_ERASED,
                       entity_type="applicant", entity_id=applicant.id,
                       detail={"drive": drive.name if drive else "", "stored_files": len(keys)})
    await notifications.notify(
        org_id=applicant.org_id, kind=NotificationKind.CANDIDATE_REQUEST,
        title="A candidate erased their application",
        body=f"An applicant to {drive.name if drive else 'a drive'} withdrew and erased their data.",
        link="/dashboard/applicants", drive_id=applicant.drive_id,
    )
    await cascade.delete_applicant(applicant)
    await cascade.delete_stored_files(keys)
    return None


@router.post("/status/{submit_token}/correction", status_code=status.HTTP_202_ACCEPTED,
             dependencies=[Depends(_rights_limit)])
async def request_correction(submit_token: str, body: CorrectionRequest):
    """The organisation holds the data, so a correction is routed to it."""
    applicant = await _applicant_by_submit_token(submit_token)
    await audit.record(org_id=applicant.org_id, action=AuditAction.APPLICANT_CORRECTION_REQUESTED,
                       entity_type="applicant", entity_id=applicant.id)
    await notifications.about_applicant(
        applicant, NotificationKind.CANDIDATE_REQUEST,
        title="Correction requested",
        body=f"{applicant.name} asked for a correction: {body.message}",
    )
    return {"status": "sent", "grievance_email": _grievance_email()}
