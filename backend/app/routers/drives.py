"""
RECRUIT.AI — Drives Router (Organisation-only)
POST   /drives                — Create a drive
GET    /drives                — List the org's drives
GET    /drives/{id}           — Drive detail with applicants
PATCH  /drives/{id}           — Edit a drive
PATCH  /drives/{id}/status    — Open / close
DELETE /drives/{id}           — Delete, guarded
"""

import secrets
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.models.documents import (
    Applicant,
    Challenge,
    AuditAction,
    Drive,
    DriveStatus,
    Organisation,
    QuestionLevel,
    TaskType,
    UserRole,
    utc_today,
)
from app.models.schemas import (
    ApplicantResponse,
    DriveCreateRequest,
    DriveDetailResponse,
    DriveResponse,
    DriveStatusUpdate,
    DriveUpdateRequest,
)
from app.integrations import interview_ai
from app.services import audit
from app.services import cascade
from app.services.auth_service import get_current_org, require_role

router = APIRouter(prefix="/drives", tags=["Drives"])

# How many applicants drive detail embeds. Enough to render a summary panel
# without the response growing without bound.
DRIVE_DETAIL_APPLICANT_PREVIEW = 25


def _as_uuid(value) -> UUID:
    """
    A UUID read back from a raw aggregation.

    Beanie decodes UUIDs on documents, but `$group` keys come back as whatever
    the driver hands over: a UUID under uuidRepresentation="standard", raw BSON
    Binary where that setting is not applied.
    """
    return value if isinstance(value, UUID) else value.as_uuid()


def _to_response(drive: Drive, applicant_count: int = 0) -> DriveResponse:
    return DriveResponse(
        id=drive.id,
        org_id=drive.org_id,
        name=drive.name,
        domain=drive.domain,
        task_type=drive.task_type.value,
        task_description=drive.task_description,
        question_level=drive.question_level.value,
        apply_deadline=drive.apply_deadline,
        task_deadline=drive.task_deadline,
        auto_invite=drive.auto_invite,
        link_token=drive.link_token,
        status=drive.status.value,
        created_at=drive.created_at,
        applicant_count=applicant_count,
        # test_cmd stays server-side: it is how the candidate's work is graded.
        challenge=drive.challenge.model_dump(exclude={"test_cmd"}) if drive.challenge else None,
    )


async def _owned_drive(drive_id: UUID, org: Organisation) -> Drive:
    drive = await Drive.find_one(Drive.id == drive_id, Drive.org_id == org.id)
    if not drive:
        raise HTTPException(status_code=404, detail="Drive not found")
    return drive


async def _close_if_past_deadline(drive: Drive) -> Drive:
    """
    Close a drive whose apply deadline has passed.

    There is no scheduler, so rather than leave expired drives at "active" —
    which made closed drives look open in the dashboard and counted them as
    active in analytics — the transition happens lazily on read. Idempotent,
    only ever active -> closed, and does not write when nothing changes.
    """
    if drive.status == DriveStatus.ACTIVE and drive.apply_deadline < utc_today():
        drive.status = DriveStatus.CLOSED
        await drive.save()
    return drive


# ──────────────────────────────────────────────
# CREATE
# ──────────────────────────────────────────────
@router.post(
    "",
    response_model=DriveResponse,
    status_code=status.HTTP_201_CREATED,
    # Running recruitment is an admin action; members are read-only.
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def create_drive(
    body: DriveCreateRequest,
    org: Organisation = Depends(get_current_org),
):
    if not org.profile_complete:
        raise HTTPException(
            status_code=409,
            detail="Add a description and at least one domain tag to your "
            "organisation profile before creating a drive",
        )
    if body.task_type == "task" and not body.task_deadline:
        raise HTTPException(
            status_code=400, detail="task_deadline is required when task_type is 'task'"
        )

    link_token = secrets.token_urlsafe(32)
    drive = Drive(
        org_id=org.id,
        name=body.name,
        domain=body.domain,
        task_type=TaskType(body.task_type),
        task_description=body.task_description,
        question_level=QuestionLevel(body.question_level),
        apply_deadline=body.apply_deadline,
        task_deadline=body.task_deadline,
        auto_invite=body.auto_invite,
        link_token=link_token,
        challenge=Challenge(**body.challenge.model_dump()) if body.challenge else None,
    )
    if drive.challenge and drive.challenge.starter_id:
        starters = {c["id"]: c for c in await interview_ai.workspace_starters() or []}
        # With the AI service down the id cannot be checked; the build phase then reports it.
        if starters and drive.challenge.starter_id not in starters:
            raise HTTPException(status_code=400, detail="Unknown starter challenge")
        drive.challenge.title = starters.get(drive.challenge.starter_id, {}).get("title", "")
    await drive.insert()

    await audit.record(
        org_id=org.id,
        action=AuditAction.DRIVE_CREATED,
        entity_type="drive",
        entity_id=drive.id,
        entity_label=drive.name,
    )
    return _to_response(drive)


# ──────────────────────────────────────────────
# LIST
# ──────────────────────────────────────────────
@router.get("/challenges")
async def list_challenge_starters(org: Organisation = Depends(get_current_org)):
    """The bundled coding challenges a drive can use; empty when the AI service is unset."""
    return await interview_ai.workspace_starters() or []


@router.get("", response_model=list[DriveResponse])
async def list_drives(org: Organisation = Depends(get_current_org)):
    drives = await Drive.find(Drive.org_id == org.id).sort(-Drive.created_at).to_list()

    # One grouped count for the whole organisation instead of one count per
    # drive. Scoped by org_id, which every applicant carries, so the pipeline
    # uses the org index rather than scanning other organisations' candidates.
    rows = await (
        Applicant.find(Applicant.org_id == org.id)
        .aggregate([{"$group": {"_id": "$drive_id", "n": {"$sum": 1}}}])
        .to_list()
    )
    counts = {_as_uuid(row["_id"]): row["n"] for row in rows}

    # Lazily close expired drives in one write rather than one save each.
    today = utc_today()
    expired = [d for d in drives
               if d.status == DriveStatus.ACTIVE and d.apply_deadline < today]
    if expired:
        await Drive.find({"_id": {"$in": [d.id for d in expired]}}).update(
            {"$set": {"status": DriveStatus.CLOSED.value}}
        )
        for d in expired:
            d.status = DriveStatus.CLOSED

    out = []
    for drive in drives:
        out.append(_to_response(drive, applicant_count=counts.get(drive.id, 0)))
    return out


# ──────────────────────────────────────────────
# DETAIL
# ──────────────────────────────────────────────
@router.get("/{drive_id}", response_model=DriveDetailResponse)
async def get_drive(
    drive_id: UUID,
    org: Organisation = Depends(get_current_org),
):
    drive = await _owned_drive(drive_id, org)
    await _close_if_past_deadline(drive)

    # Bounded on purpose. This used to embed every applicant, so a drive with
    # thousands of candidates returned all of them in one response. The count
    # is still exact; the list is a preview, and
    # GET /api/drives/{id}/applicants pages through the rest.
    total = await Applicant.find(Applicant.drive_id == drive.id).count()
    preview = (
        await Applicant.find(Applicant.drive_id == drive.id)
        .sort(-Applicant.applied_at)
        .limit(DRIVE_DETAIL_APPLICANT_PREVIEW)
        .to_list()
    )

    # Imported here to avoid a circular import at module load: the applicant
    # router imports from this one for the shared serialiser.
    from app.routers.applicant_admin import applicant_to_response

    base = _to_response(drive, applicant_count=total)
    return DriveDetailResponse(
        **base.model_dump(),
        organisation_name=org.name,
        applicants=[applicant_to_response(a) for a in preview],
    )


# ──────────────────────────────────────────────
# UPDATE
# ──────────────────────────────────────────────
@router.patch(
    "/{drive_id}",
    response_model=DriveResponse,
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def update_drive(
    drive_id: UUID,
    body: DriveUpdateRequest,
    org: Organisation = Depends(get_current_org),
):
    """
    task_type is not editable: switching a drive between the task and GitHub
    flows mid-round would strand applicants who already went down the other
    branch.
    """
    drive = await _owned_drive(drive_id, org)

    fields = body.model_dump(exclude_unset=True)
    if not fields:
        raise HTTPException(status_code=400, detail="No fields to update")

    if "task_deadline" in fields and fields["task_deadline"] is None:
        if drive.task_type == TaskType.TASK:
            raise HTTPException(
                status_code=400,
                detail="task_deadline is required while task_type is 'task'",
            )

    for key, value in fields.items():
        if key == "question_level":
            drive.question_level = QuestionLevel(value)
        elif key == "status":
            drive.status = DriveStatus(value)
        else:
            setattr(drive, key, value)

    await drive.save()

    await audit.record(
        org_id=org.id,
        action=AuditAction.DRIVE_UPDATED,
        entity_type="drive",
        entity_id=drive.id,
        entity_label=drive.name,
        detail={"fields": sorted(fields)},
    )

    count = await Applicant.find(Applicant.drive_id == drive.id).count()
    return _to_response(drive, applicant_count=count)


# ──────────────────────────────────────────────
# STATUS
# ──────────────────────────────────────────────
@router.patch(
    "/{drive_id}/status",
    response_model=DriveResponse,
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def update_drive_status(
    drive_id: UUID,
    body: DriveStatusUpdate,
    org: Organisation = Depends(get_current_org),
):
    drive = await _owned_drive(drive_id, org)
    previous = drive.status
    drive.status = DriveStatus(body.status)
    await drive.save()

    # Closing a drive stops a live round taking applications, so it belongs in
    # the trail as much as an edit does. A no-op (closing a closed drive) is
    # not a change and records nothing.
    if drive.status != previous:
        await audit.record(
            org_id=org.id,
            action=(
                AuditAction.DRIVE_CLOSED
                if drive.status == DriveStatus.CLOSED
                else AuditAction.DRIVE_OPENED
            ),
            entity_type="drive",
            entity_id=drive.id,
            entity_label=drive.name,
            detail={"from": previous.value, "to": drive.status.value},
        )

    count = await Applicant.find(Applicant.drive_id == drive.id).count()
    return _to_response(drive, applicant_count=count)


# ──────────────────────────────────────────────
# DELETE
# ──────────────────────────────────────────────
@router.delete(
    "/{drive_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    # Deleting a drive takes every candidate under it, so this is owner-only
    # rather than admin: it is not recoverable.
    dependencies=[Depends(require_role(UserRole.OWNER))],
)
async def delete_drive(
    drive_id: UUID,
    confirm: bool = Query(
        False, description="Required to delete a drive that already has applicants"
    ),
    org: Organisation = Depends(get_current_org),
):
    """
    Deleting a drive also deletes every applicant under it — candidate data
    that cannot be recovered. A drive with applicants therefore refuses unless
    ?confirm=true, so a stray click cannot wipe a live round; closing the
    drive remains the non-destructive alternative.

    MongoDB has no ON DELETE CASCADE, so the applicants are removed explicitly
    by cascade.delete_drive.
    """
    drive = await _owned_drive(drive_id, org)

    applicant_count = await Applicant.find(Applicant.drive_id == drive.id).count()
    if applicant_count and not confirm:
        raise HTTPException(
            status_code=409,
            detail=(
                f"This drive has {applicant_count} applicant(s). Deleting it also "
                f"deletes their submissions and interviews. Re-send with "
                f"?confirm=true to proceed, or close the drive instead."
            ),
        )

    await audit.record(
        org_id=org.id,
        action=AuditAction.DRIVE_DELETED,
        entity_type="drive",
        entity_id=drive.id,
        entity_label=drive.name,
        detail={"applicants_deleted": applicant_count},
    )

    await cascade.delete_drive(drive)
    return None


# ──────────────────────────────────────────────
# APPLICANTS FOR ONE DRIVE
# ──────────────────────────────────────────────
@router.get("/{drive_id}/applicants", response_model=list[ApplicantResponse])
async def list_drive_applicants(
    drive_id: UUID,
    response: Response,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    org: Organisation = Depends(get_current_org),
):
    """
    Page through one drive's applicants.

    Drive detail embeds only a preview, so this is how a client reads the
    rest without pulling every candidate in a single response.

    The drive is resolved through the organisation first, so an id belonging
    to another organisation returns 404 rather than listing its candidates.
    """
    drive = await _owned_drive(drive_id, org)

    query = Applicant.find(Applicant.drive_id == drive.id)
    total = await query.count()
    response.headers["X-Total-Count"] = str(total)
    response.headers["Access-Control-Expose-Headers"] = "X-Total-Count"

    applicants = (
        await query.sort(-Applicant.applied_at).skip(offset).limit(limit).to_list()
    )

    from app.routers.applicant_admin import applicant_to_response

    return [applicant_to_response(a) for a in applicants]
