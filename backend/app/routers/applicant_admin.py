"""
RECRUIT.AI — Applicant Admin Router (Organisation-only)
GET    /applicants                       — List, filter, search
GET    /applicants/export                — CSV export
GET    /applicants/{id}                  — Full profile
GET    /applicants/{id}/submission-file  — Short-lived download link
GET    /applicants/{id}/recording-file   — Short-lived interview playback link
GET    /applicants/{id}/resume-file      — Short-lived link to the original résumé
GET    /applicants/{id}/interview        — Transcript, scores and flags
POST   /applicants/{id}/invite           — Invite a submitted candidate to interview
POST   /applicants/{id}/decision         — Hire / reject
POST   /applicants/{id}/resend-email     — Re-send a transactional email
POST   /applicants/bulk-decision         — Decide up to 100 at once
DELETE /applicants/{id}                  — Erase a candidate

Every endpoint is authenticated and scoped to the calling organisation.
Applicants carry org_id directly, so the scoping is a field match rather than
the join it used to be — a denormalisation that keeps the check to one filter.
"""

import asyncio
import csv
import io
import logging
import re
from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from beanie.odm.utils.encoder import Encoder
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response
from fastapi.responses import StreamingResponse

from app.config import get_settings
from app.models.documents import (
    Applicant,
    ApplicantStatus,
    AuditAction,
    AuditLog,
    Drive,
    EmailLogEntry,
    EmailType,
    Organisation,
    TaskType,
    User,
    UserRole,
)
from app.models.schemas import (
    ApplicantDecisionRequest,
    InterviewDetailResponse,
    InterviewSummaryResponse,
    SubmissionResponse,
    ApplicantDecisionResponse,
    ApplicantResponse,
    BulkDecisionRequest,
    BulkDecisionResponse,
    ResendEmailRequest,
    StoredFileLinkResponse,
    SubmissionFileLinkResponse,
)
from app.routers.applicants import new_interview
from app.routers.interviews import interview_detail_response
from app.services import audit, cascade, storage_service
from app.services.auth_service import get_current_org, get_current_user, require_role
from app.services.rate_limit import RateLimit
from app.services.email_service import (
    send_application_email,
    send_interview_email,
    send_result_email,
    send_task_email,
)

settings = get_settings()
log = logging.getLogger("recruit.applicants")

router = APIRouter(prefix="/applicants", tags=["Applicants (Organisation)"])


# ──────────────────────────────────────────────
# Helpers
# ──────────────────────────────────────────────
def applicant_to_response(a: Applicant) -> ApplicantResponse:
    """Shared with the drives router, which embeds applicants in drive detail."""
    # Submission and interview are embedded now, so neither has an id of its
    # own. Both are 1:1 with the applicant, so the applicant's id identifies
    # them — the same value /interview/{token}/detail already reports.
    submission = (
        SubmissionResponse(
            id=a.id,
            applicant_id=a.id,
            file_url=a.submission.file_url or "",
            github_url=a.submission.github_url or "",
            description=a.submission.description or "",
            repolens_analysis=a.submission.repolens_analysis or {},
            submitted_at=a.submission.submitted_at,
        )
        if a.submission
        else None
    )

    interview = (
        InterviewSummaryResponse(
            id=a.id,
            started_at=a.interview.started_at,
            ended_at=a.interview.ended_at,
            recording_url=a.interview.recording_url or "",
            score_intro=a.interview.score_intro,
            score_project=a.interview.score_project,
            score_domain=a.interview.score_domain,
            total_score=a.interview.total_score,
            score_source=a.interview.score_source,
            ai_feedback=a.interview.ai_feedback,
            consent_at=a.interview.consent_at,
            proctor_events=a.interview.proctor_events,
            snapshot_count=len(a.interview.snapshots),
        )
        if a.interview
        else None
    )

    return ApplicantResponse(
        id=a.id,
        drive_id=a.drive_id,
        name=a.name,
        email=a.email,
        reg_no=a.reg_no or "",
        skills=a.skills or [],
        primary_domain=a.primary_domain or "",
        github_url=a.github_url or "",
        linkedin_url=a.linkedin_url or "",
        website_url=a.website_url or "",
        status=a.status.value,
        applied_at=a.applied_at,
        submission=submission,
        interview=interview,
        screening=a.screening,
        # Never the object key, the transient text or the retry counter.
        resume={k: v for k, v in (a.resume or {}).items() if k not in ("key", "text", "attempts")}
        | ({"has_file": bool((a.resume or {}).get("key"))} if a.resume else {}),
    )


async def _drive_name(applicant: Applicant) -> str:
    """The applicant's drive name, or "" if the drive is gone."""
    drive = await Drive.get(applicant.drive_id)
    return drive.name if drive else ""


async def _owned_applicant(applicant_id: UUID, org: Organisation) -> Applicant:
    """
    Fetch an applicant belonging to the calling organisation.

    A missing document and one owned by another organisation both raise 404 —
    never 403 — so this does not leak whether a given id exists.
    """
    applicant = await Applicant.find_one(
        Applicant.id == applicant_id, Applicant.org_id == org.id
    )
    if not applicant:
        raise HTTPException(status_code=404, detail="Applicant not found")
    return applicant


def _build_conditions(
    org: Organisation,
    drive_id: Optional[UUID],
    status: Optional[str],
    q: Optional[str],
) -> list:
    """
    Shared by list and export, so an export can never widen the scoping or
    filters a list would have applied.
    """
    conditions = [Applicant.org_id == org.id]

    if drive_id:
        conditions.append(Applicant.drive_id == drive_id)

    if status:
        valid = {s.value for s in ApplicantStatus}
        if status not in valid:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid status. Expected one of: {', '.join(sorted(valid))}",
            )
        conditions.append(Applicant.status == ApplicantStatus(status))

    if q:
        # re.escape matters: without it a search for "a.b" or "a|b" would be
        # interpreted as a pattern, and a crafted term could pin the database
        # on a pathological regex.
        pattern = re.compile(re.escape(q), re.IGNORECASE)
        conditions.append(
            {
                "$or": [
                    {"name": pattern},
                    {"email": pattern},
                    {"reg_no": pattern},
                ]
            }
        )

    return conditions


def _csv_safe(value) -> str:
    """
    Neutralise spreadsheet formula injection.

    Applicant names and skills come from a public form, and Excel and Sheets
    evaluate any cell beginning with =, +, - or @.
    """
    text = "" if value is None else str(value)
    if text.startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + text
    return text


# ──────────────────────────────────────────────
# LIST
# ──────────────────────────────────────────────
@router.get("", response_model=list[ApplicantResponse])
async def list_applicants(
    response: Response,
    drive_id: Optional[UUID] = Query(None, description="Restrict to one drive"),
    status: Optional[str] = Query(None, description="Filter by applicant status"),
    q: Optional[str] = Query(None, max_length=255, description="Search name, email or reg no"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    org: Organisation = Depends(get_current_org),
):
    conditions = _build_conditions(org, drive_id, status, q)
    query = Applicant.find(*conditions)

    # Counted before limit/offset: counting after would just report the page
    # size back. Headers rather than a {items, total} wrapper, so the body
    # stays a plain array and existing callers keep working.
    total = await query.count()
    response.headers["X-Total-Count"] = str(total)
    response.headers["X-Limit"] = str(limit)
    response.headers["X-Offset"] = str(offset)
    response.headers["Access-Control-Expose-Headers"] = "X-Total-Count, X-Limit, X-Offset"

    applicants = (
        await query.sort(-Applicant.applied_at).skip(offset).limit(limit).to_list()
    )
    return [applicant_to_response(a) for a in applicants]


# ──────────────────────────────────────────────
# CSV EXPORT
#
# Declared before /{applicant_id}: FastAPI matches in definition order, so a
# later /export would be captured by the UUID route and rejected as invalid.
# ──────────────────────────────────────────────
# The whole file is built in memory, so it needs a ceiling. Far above any
# single drive's intake; a larger organisation can export per drive.
MAX_EXPORT_ROWS = 10_000


@router.get(
    "/export",
    # The cheapest way to pull every candidate record the organisation holds,
    # so it is bounded like every other expensive endpoint.
    dependencies=[Depends(RateLimit("export", limit=10, window_seconds=3600))],
)
async def export_applicants(
    drive_id: Optional[UUID] = Query(None),
    status: Optional[str] = Query(None),
    q: Optional[str] = Query(None, max_length=255),
    org: Organisation = Depends(get_current_org),
    user: User = Depends(get_current_user),
):
    conditions = _build_conditions(org, drive_id, status, q)
    # One extra row tells a full export apart from a truncated one.
    applicants = (
        await Applicant.find(*conditions)
        .sort(-Applicant.applied_at)
        .limit(MAX_EXPORT_ROWS + 1)
        .to_list()
    )
    truncated = len(applicants) > MAX_EXPORT_ROWS
    applicants = applicants[:MAX_EXPORT_ROWS]

    await audit.record(
        org_id=org.id,
        action=AuditAction.APPLICANTS_EXPORTED,
        entity_type="export",
        entity_label=f"{len(applicants)} applicants",
        detail={
            "changed_by": user.email,
            "drive_id": str(drive_id) if drive_id else "",
            "status": status or "",
            "truncated": truncated,
        },
    )

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow([
        "Name", "Email", "Reg No", "Primary Domain", "Skills", "GitHub",
        "Status", "Applied At", "Submitted At",
        "Questions answered (%)",
        "Intro answered (%)", "Project answered (%)", "Domain answered (%)",
    ])

    for a in applicants:
        interview, submission = a.interview, a.submission
        writer.writerow([
            _csv_safe(a.name),
            _csv_safe(a.email),
            _csv_safe(a.reg_no or ""),
            _csv_safe(a.primary_domain or ""),
            _csv_safe(", ".join(a.skills or [])),
            _csv_safe(a.github_url or ""),
            _csv_safe(a.status.value),
            a.applied_at.isoformat() if a.applied_at else "",
            submission.submitted_at.isoformat() if submission and submission.submitted_at else "",
            interview.total_score if interview else "",
            interview.score_intro if interview else "",
            interview.score_project if interview else "",
            interview.score_domain if interview else "",
        ])

    buffer.seek(0)
    filename = f"applicants-{datetime.now(timezone.utc):%Y%m%d}.csv"
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Export-Truncated": "true" if truncated else "false",
            "Access-Control-Expose-Headers": "X-Export-Truncated",
        },
    )


# ──────────────────────────────────────────────
# PROFILE
# ──────────────────────────────────────────────
@router.get("/{applicant_id}", response_model=ApplicantResponse)
async def get_applicant(
    applicant_id: UUID,
    org: Organisation = Depends(get_current_org),
):
    return applicant_to_response(await _owned_applicant(applicant_id, org))


# ──────────────────────────────────────────────
# SUBMISSION FILE LINK
# ──────────────────────────────────────────────
@router.get("/{applicant_id}/submission-file", response_model=SubmissionFileLinkResponse)
async def get_submission_file_link(
    applicant_id: UUID,
    org: Organisation = Depends(get_current_org),
):
    """
    Submission objects are private, so this is the only way to read one. The
    link is minted per request and expires in minutes.
    """
    applicant = await _owned_applicant(applicant_id, org)

    if not applicant.submission or not applicant.submission.file_url:
        raise HTTPException(status_code=404, detail="This applicant has no uploaded file")

    stored = applicant.submission.file_url
    try:
        url = storage_service.presigned_get_url(stored)
    except storage_service.StorageError as exc:
        log.error(
            "could not sign submission download",
            extra={"applicant_id": str(applicant_id), "error": str(exc)},
        )
        raise HTTPException(status_code=502, detail="Could not generate a download link")

    if not url:
        # Either storage is unconfigured, or this document predates uploads
        # and holds a plain URL the candidate supplied.
        if stored.startswith(("http://", "https://")):
            return SubmissionFileLinkResponse(url=stored, expires_in_seconds=0)
        raise HTTPException(
            status_code=503,
            detail="File downloads are not available: object storage is not configured",
        )

    return SubmissionFileLinkResponse(
        url=url, expires_in_seconds=storage_service.PRESIGNED_URL_TTL_SECONDS
    )


# ──────────────────────────────────────────────
# INTERVIEW RECORDING LINK
# ──────────────────────────────────────────────
@router.get("/{applicant_id}/recording-file", response_model=StoredFileLinkResponse)
async def get_recording_file_link(
    applicant_id: UUID,
    org: Organisation = Depends(get_current_org),
):
    """
    Short-lived playback link for an interview recording.

    `interview.recording_url` holds an object key, not a URL — the upload
    endpoint returns a server-generated key and recordings are stored private.
    Without this there was no way to turn that key back into something
    playable, so a recruiter could never watch what was captured.

    Scoped through _owned_applicant, so another organisation's id is a 404
    rather than a signed link to their candidate's video.
    """
    applicant = await _owned_applicant(applicant_id, org)

    if not applicant.interview or not applicant.interview.recording_url:
        raise HTTPException(
            status_code=404, detail="This applicant has no interview recording"
        )

    stored = applicant.interview.recording_url
    try:
        url = storage_service.presigned_get_url(stored)
    except storage_service.StorageError as exc:
        log.error(
            "could not sign recording playback",
            extra={"applicant_id": str(applicant_id), "error": str(exc)},
        )
        raise HTTPException(status_code=502, detail="Could not generate a playback link")

    if not url:
        # Either storage is unconfigured, or this is a legacy row from when
        # /end accepted a recording_url from the client and stored it verbatim.
        if stored.startswith(("http://", "https://")):
            return StoredFileLinkResponse(url=stored, expires_in_seconds=0)
        raise HTTPException(
            status_code=503,
            detail="Recording playback is not available: object storage is not configured",
        )

    return StoredFileLinkResponse(
        url=url, expires_in_seconds=storage_service.PRESIGNED_URL_TTL_SECONDS
    )


@router.get("/{applicant_id}/resume-file", response_model=StoredFileLinkResponse)
async def get_resume_file_link(
    applicant_id: UUID,
    org: Organisation = Depends(get_current_org),
):
    """Short-lived link to the original résumé. Org-scoped like the recording link."""
    applicant = await _owned_applicant(applicant_id, org)
    key = (applicant.resume or {}).get("key")
    if not key:
        raise HTTPException(status_code=404, detail="This applicant has no stored résumé file")
    try:
        url = storage_service.presigned_get_url(key)
    except storage_service.StorageError as exc:
        log.error("could not sign resume download",
                  extra={"applicant_id": str(applicant_id), "error": str(exc)})
        raise HTTPException(status_code=502, detail="Could not generate a download link")
    if not url:
        raise HTTPException(
            status_code=503,
            detail="File downloads are not available: object storage is not configured",
        )
    return StoredFileLinkResponse(
        url=url, expires_in_seconds=storage_service.PRESIGNED_URL_TTL_SECONDS
    )


# ──────────────────────────────────────────────
# INTERVIEW SNAPSHOTS
# ──────────────────────────────────────────────
@router.get("/{applicant_id}/snapshots")
async def get_interview_snapshots(
    applicant_id: UUID,
    org: Organisation = Depends(get_current_org),
):
    """Random camera and screen snapshots, each with a short-lived signed link."""
    applicant = await _owned_applicant(applicant_id, org)
    snaps = applicant.interview.snapshots if applicant.interview else []
    out = []
    for snap in snaps:
        try:
            url = storage_service.presigned_get_url(snap["key"])
        except storage_service.StorageError:
            url = None
        if url:
            out.append({"kind": snap["kind"], "at": snap["at"], "faces": snap.get("faces"),
                        "phones": snap.get("phones"), "url": url})
    return {"snapshots": out, "expires_in_seconds": storage_service.PRESIGNED_URL_TTL_SECONDS}


# ──────────────────────────────────────────────
# INTERVIEW DETAIL
# ──────────────────────────────────────────────
@router.get("/{applicant_id}/interview", response_model=InterviewDetailResponse)
async def get_applicant_interview(
    applicant_id: UUID,
    org: Organisation = Depends(get_current_org),
):
    """
    Transcript, scores and flags for one candidate's interview.

    Keyed by applicant id rather than interview token, so the dashboard never
    needs to hold the candidate's capability token to read their answers.
    """
    applicant = await _owned_applicant(applicant_id, org)
    if not applicant.interview:
        raise HTTPException(status_code=404, detail="This applicant has no interview")

    return interview_detail_response(applicant, await _drive_name(applicant))


# ──────────────────────────────────────────────
# INVITE TO INTERVIEW
# ──────────────────────────────────────────────
@router.post(
    "/{applicant_id}/invite",
    response_model=ApplicantResponse,
    # Sends mail in the organisation's name and moves the candidate forward,
    # so it sits with the other hiring decisions.
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def invite_to_interview(
    applicant_id: UUID,
    background_tasks: BackgroundTasks,
    org: Organisation = Depends(get_current_org),
):
    """
    The recruiter checkpoint between "submitted work" and "interviewed".

    Only a submitted candidate can be invited: earlier there is nothing to
    review, and later they already hold an interview link, which the resend
    endpoint re-sends without minting a second one.
    """
    applicant = await _owned_applicant(applicant_id, org)

    if applicant.status != ApplicantStatus.SUBMITTED:
        raise HTTPException(
            status_code=400,
            detail=f"Only a submitted candidate can be invited (this one is {applicant.status.value})",
        )

    applicant.interview = new_interview()
    applicant.status = ApplicantStatus.INTERVIEW_SENT
    email_log = EmailLogEntry(type=EmailType.INTERVIEW)
    applicant.email_logs.append(email_log)
    await applicant.save()

    drive_name = await _drive_name(applicant)

    await audit.record(
        org_id=org.id,
        action=AuditAction.APPLICANT_INVITED,
        entity_type="applicant",
        entity_id=applicant.id,
        entity_label=applicant.name,
        detail={"drive": drive_name},
    )

    background_tasks.add_task(
        send_interview_email,
        to_email=applicant.email,
        to_name=applicant.name,
        drive_name=drive_name,
        interview_link=f"{settings.FRONTEND_URL}/interview/{applicant.interview.token}",
        outbox_id=email_log.outbox_id,
        org_id=applicant.org_id,
    )

    return applicant_to_response(applicant)


# ──────────────────────────────────────────────
# DECISION
# ──────────────────────────────────────────────
@router.post(
    "/{applicant_id}/decision",
    response_model=ApplicantDecisionResponse,
    # The product's own wording: AI assists, the recruiter decides. A member
    # reviews evidence; deciding is an admin action.
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def decide_applicant(
    applicant_id: UUID,
    body: ApplicantDecisionRequest,
    background_tasks: BackgroundTasks,
    org: Organisation = Depends(get_current_org),
):
    """
    Record the recruiter's final decision and email the candidate.

    This is the step that closes the hiring loop: nothing else moves an
    applicant into selected or rejected.
    """
    applicant = await _owned_applicant(applicant_id, org)

    if applicant.status in (ApplicantStatus.SELECTED, ApplicantStatus.REJECTED):
        raise HTTPException(
            status_code=400,
            detail=f"A decision has already been recorded for this applicant ({applicant.status.value})",
        )

    applicant.status = (
        ApplicantStatus.SELECTED if body.decision == "selected" else ApplicantStatus.REJECTED
    )
    email_log = EmailLogEntry(type=EmailType.RESULT)
    applicant.email_logs.append(email_log)
    await applicant.save()

    drive_name = await _drive_name(applicant)

    await audit.record(
        org_id=org.id,
        action=(
            AuditAction.APPLICANT_SELECTED
            if applicant.status == ApplicantStatus.SELECTED
            else AuditAction.APPLICANT_REJECTED
        ),
        entity_type="applicant",
        entity_id=applicant.id,
        entity_label=applicant.name,
        detail={"drive": drive_name, "decision": body.decision},
    )

    background_tasks.add_task(
        send_result_email,
        to_email=applicant.email,
        to_name=applicant.name,
        drive_name=drive_name,
        result_status=applicant.status.value,
        outbox_id=email_log.outbox_id,
        org_id=applicant.org_id,
    )

    return ApplicantDecisionResponse(
        id=applicant.id,
        name=applicant.name,
        email=applicant.email,
        status=applicant.status.value,
        result_email_sent=True,
    )


# ──────────────────────────────────────────────
# RESEND AN EMAIL
# ──────────────────────────────────────────────
@router.post(
    "/{applicant_id}/resend-email",
    status_code=204,
    # Sends mail to a candidate in the organisation's name.
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def resend_email(
    applicant_id: UUID,
    body: ResendEmailRequest,
    background_tasks: BackgroundTasks,
    org: Organisation = Depends(get_current_org),
):
    """
    Useful when a candidate deletes a link or the original bounced. Each
    resend is logged, so the trail shows the message really was sent twice.
    """
    applicant = await _owned_applicant(applicant_id, org)
    drive = await Drive.get(applicant.drive_id)
    if not drive:
        raise HTTPException(status_code=404, detail="Drive not found")

    kind = body.type
    email_log = EmailLogEntry(type=EmailType(kind))

    if kind == "task":
        if not drive.task_deadline or drive.task_type != TaskType.TASK:
            raise HTTPException(status_code=400, detail="This is not a task-based drive")
        background_tasks.add_task(
            send_task_email,
            to_email=applicant.email,
            to_name=applicant.name,
            drive_name=drive.name,
            task_description=drive.task_description or "",
            submission_link=f"{settings.FRONTEND_URL}/submit/{applicant.submit_token}",
            deadline=str(drive.task_deadline),
            outbox_id=email_log.outbox_id,
            org_id=applicant.org_id,
        )
    elif kind == "interview":
        if not applicant.interview:
            raise HTTPException(status_code=400, detail="This applicant has no interview yet")
        background_tasks.add_task(
            send_interview_email,
            to_email=applicant.email,
            to_name=applicant.name,
            drive_name=drive.name,
            interview_link=f"{settings.FRONTEND_URL}/interview/{applicant.interview.token}",
            outbox_id=email_log.outbox_id,
            org_id=applicant.org_id,
        )
    elif kind == "result":
        if applicant.status not in (ApplicantStatus.SELECTED, ApplicantStatus.REJECTED):
            raise HTTPException(
                status_code=400,
                detail="No decision has been recorded for this applicant yet",
            )
        background_tasks.add_task(
            send_result_email,
            to_email=applicant.email,
            to_name=applicant.name,
            drive_name=drive.name,
            result_status=applicant.status.value,
            outbox_id=email_log.outbox_id,
            org_id=applicant.org_id,
        )
    else:  # "applied"
        background_tasks.add_task(
            send_application_email,
            to_email=applicant.email,
            to_name=applicant.name,
            drive_name=drive.name,
            org_name=org.name,
            outbox_id=email_log.outbox_id,
            org_id=applicant.org_id,
        )

    applicant.email_logs.append(email_log)
    await applicant.save()
    return None


# ──────────────────────────────────────────────
# BULK DECISION
# ──────────────────────────────────────────────
@router.post(
    "/bulk-decision",
    response_model=BulkDecisionResponse,
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def bulk_decision(
    body: BulkDecisionRequest,
    background_tasks: BackgroundTasks,
    org: Organisation = Depends(get_current_org),
):
    """
    Each id is re-checked against the calling organisation rather than trusted
    from the request, so another org's applicant cannot be slipped in. Ids
    that are not owned, or already decided, are reported in `skipped` instead
    of failing the whole batch.
    """
    target = (
        ApplicantStatus.SELECTED if body.decision == "selected" else ApplicantStatus.REJECTED
    )

    owned = {
        a.id: a
        for a in await Applicant.find(
            Applicant.org_id == org.id,
            {"_id": {"$in": list(body.applicant_ids)}},
        ).to_list()
    }

    updated: list[Applicant] = []
    skipped: list[str] = []
    ops = []

    for applicant_id in body.applicant_ids:
        applicant = owned.get(applicant_id)
        if applicant is None:
            skipped.append(f"{applicant_id}: not found")
            continue
        if applicant.status in (ApplicantStatus.SELECTED, ApplicantStatus.REJECTED):
            skipped.append(f"{applicant_id}: already {applicant.status.value}")
            continue

        entry = EmailLogEntry(type=EmailType.RESULT)
        applicant.status = target
        applicant.email_logs.append(entry)
        updated.append(applicant)
        # The status guard keeps a concurrent decision from being overwritten.
        ops.append(Applicant.find_one(
            Applicant.id == applicant.id,
            Applicant.org_id == org.id,
            {"status": {"$nin": [ApplicantStatus.SELECTED.value, ApplicantStatus.REJECTED.value]}},
        ).update({"$set": {"status": target.value},
                  "$push": {"email_logs": Encoder().encode(entry)}}))

    # Concurrent writes (the batch is capped at 100) instead of a serial
    # load-and-save per applicant. Anyone whose write matched nothing lost a
    # race and is reported as skipped, so a retry is safe.
    results = await asyncio.gather(*ops, return_exceptions=True)
    won = []
    for applicant, res in zip(updated, results):
        if not isinstance(res, BaseException) and res and res.modified_count == 1:
            won.append(applicant)
        else:
            skipped.append(
                f"{applicant.id}: could not be saved, retry"
                if isinstance(res, BaseException) else f"{applicant.id}: already decided"
            )
    updated = won

    # Audit and mail only after the writes have landed, so nobody is told an
    # outcome that was not saved.
    # A batch usually spans one or two drives, so fetch each distinct drive
    # once rather than once per applicant.
    drive_names = {
        d.id: d.name
        for d in await Drive.find(
            Drive.org_id == org.id,
            {"_id": {"$in": list({a.drive_id for a in updated})}},
        ).to_list()
    }

    action = (
        AuditAction.APPLICANT_SELECTED
        if target == ApplicantStatus.SELECTED
        else AuditAction.APPLICANT_REJECTED
    )
    if updated:
        try:
            await AuditLog.insert_many([
                AuditLog(
                    org_id=org.id, action=action, entity_type="applicant",
                    entity_id=a.id, entity_label=a.name[:255],
                    detail={"drive": drive_names.get(a.drive_id, ""), "bulk": True},
                )
                for a in updated
            ])
        except Exception as exc:  # audit must never fail the decision
            log.error("could not record bulk audit entries", extra={"error": type(exc).__name__})

    for applicant in updated:
        drive_name = drive_names.get(applicant.drive_id, "")
        background_tasks.add_task(
            send_result_email,
            to_email=applicant.email,
            to_name=applicant.name,
            drive_name=drive_name,
            result_status=target.value,
            # The entry appended above, in the same pass that saved the decision.
            outbox_id=applicant.email_logs[-1].outbox_id,
            org_id=applicant.org_id,
        )

    return BulkDecisionResponse(
        updated=len(updated), skipped=skipped, status=target.value
    )


# ──────────────────────────────────────────────
# DELETE A CANDIDATE'S DATA
# ──────────────────────────────────────────────
@router.delete(
    "/{applicant_id}",
    status_code=204,
    # Irreversible erasure of a person's data, including their transcript.
    dependencies=[Depends(require_role(UserRole.OWNER))],
)
async def delete_applicant(
    applicant_id: UUID,
    org: Organisation = Depends(get_current_org),
):
    """
    Permanently erase a candidate and everything recorded about them.

    The submission, interview, transcript and email logs are embedded, so they
    go with the document. Stored files are deleted separately: leaving a
    recording behind would make the deletion only partial.

    The audit entry is written first and deliberately outlives the applicant,
    so erasing someone cannot also erase the record that they were erased.
    """
    applicant = await _owned_applicant(applicant_id, org)

    keys = cascade.stored_file_keys(applicant)

    await audit.record(
        org_id=org.id,
        action=AuditAction.APPLICANT_DELETED,
        entity_type="applicant",
        entity_id=applicant.id,
        # The id only: the name is what the erasure exists to remove.
        detail={"drive": await _drive_name(applicant), "stored_files": len(keys)},
    )

    await cascade.delete_applicant(applicant)

    # After the document is gone: a storage error must not leave the record in
    # place, and an orphaned object is recoverable where a half-deleted
    # candidate is not.
    await cascade.delete_stored_files(keys)

    return None
