"""
RECRUIT.AI — MongoDB Documents (Beanie)

The shape is document-oriented rather than table-for-table, because copying
a relational schema into MongoDB gives you the costs of both and the benefits
of neither.

What changed and why:

  Submission and Interview were 1:1 with Applicant and only ever read through
  one. They are now embedded, which removes two collections, two joins and two
  cascade rules — the row could never exist without its applicant anyway.

  EmailLog is append-only, small, and only ever read for one applicant. It is
  an embedded list.

  AuditLog stays its own collection, deliberately. It has to outlive the
  documents it describes: embedding it would mean deleting a candidate also
  deleted the record that they were deleted.

  PasswordResetToken stays separate and gains a TTL index, so expired tokens
  are reaped by the server instead of accumulating.

Referential integrity is no longer the database's job. Every cascade is in
app/services/cascade.py, and every uniqueness rule that was a constraint is
now a unique index declared below.

Ids stay UUIDs rather than ObjectIds: they appear in links already sent to
candidates, and in rows of the audit log that must keep resolving.
"""

from datetime import date, datetime, timezone
from enum import Enum
from typing import Optional
from uuid import UUID, uuid4

import pymongo
from beanie import Document
from pydantic import BaseModel, Field


def _now() -> datetime:
    return datetime.now(timezone.utc)


def utc_today() -> date:
    """Today in UTC. Deadlines are compared against this, never the server's local date."""
    return datetime.now(timezone.utc).date()


# ──────────────────────────────────────────────
# Enums — unchanged values, so stored data and
# API responses read exactly as before
# ──────────────────────────────────────────────
class TaskType(str, Enum):
    TASK = "task"
    GITHUB = "github"


class QuestionLevel(str, Enum):
    BEGINNER = "beginner"
    INTERMEDIATE = "intermediate"
    ADVANCED = "advanced"


class DriveStatus(str, Enum):
    ACTIVE = "active"
    CLOSED = "closed"


class ApplicantStatus(str, Enum):
    APPLIED = "applied"
    TASK_SENT = "task_sent"
    SUBMITTED = "submitted"
    INTERVIEW_SENT = "interview_sent"
    INTERVIEWED = "interviewed"
    SELECTED = "selected"
    REJECTED = "rejected"


class EmailType(str, Enum):
    APPLIED = "applied"
    TASK = "task"
    INTERVIEW = "interview"
    RESULT = "result"


class EmailStatus(str, Enum):
    PENDING = "pending"
    SENDING = "sending"  # claimed by one worker; reclaimed if the lease lapses
    SENT = "sent"
    FAILED = "failed"
    BOUNCED = "bounced"  # accepted by Resend, then rejected by the recipient's server
    COMPLAINED = "complained"  # recipient marked it as spam


class UserRole(str, Enum):
    OWNER = "owner"
    ADMIN = "admin"
    MEMBER = "member"


ROLE_RANK = {UserRole.MEMBER: 0, UserRole.ADMIN: 1, UserRole.OWNER: 2}


class AuditAction(str, Enum):
    MEMBER_INVITED = "member.invited"
    MEMBER_ROLE_CHANGED = "member.role_changed"
    MEMBER_REMOVED = "member.removed"
    APPLICANT_INVITED = "applicant.invited"
    APPLICANT_SELECTED = "applicant.selected"
    APPLICANT_REJECTED = "applicant.rejected"
    APPLICANT_DELETED = "applicant.deleted"
    APPLICANTS_EXPORTED = "applicant.exported"
    DRIVE_CREATED = "drive.created"
    DRIVE_UPDATED = "drive.updated"
    DRIVE_OPENED = "drive.opened"
    DRIVE_CLOSED = "drive.closed"
    DRIVE_DELETED = "drive.deleted"
    PASSWORD_CHANGED = "org.password_changed"
    ORG_REGISTERED = "org.registered"
    SIGNED_IN = "user.signed_in"
    SIGN_IN_FAILED = "user.sign_in_failed"
    TWO_FACTOR_ENABLED = "user.two_factor_enabled"
    TWO_FACTOR_DISABLED = "user.two_factor_disabled"
    # A candidate erased their own application from their status link.
    APPLICANT_SELF_ERASED = "applicant.self_erased"
    APPLICANT_DATA_EXPORTED = "applicant.data_exported"
    APPLICANT_CORRECTION_REQUESTED = "applicant.correction_requested"


class NotificationKind(str, Enum):
    APPLICATION_RECEIVED = "application.received"
    SUBMISSION_RECEIVED = "submission.received"
    INTERVIEW_COMPLETED = "interview.completed"
    CANDIDATE_REQUEST = "candidate.request"


# ──────────────────────────────────────────────
# Embedded documents
# ──────────────────────────────────────────────
class Submission(BaseModel):
    """A candidate's task or project submission. Embedded in Applicant."""
    file_url: str = ""
    github_url: str = ""
    description: str = ""
    repolens_analysis: dict = Field(default_factory=dict)
    submitted_at: datetime = Field(default_factory=_now)


class Challenge(BaseModel):
    """
    The coding task of a drive's interview build phase. Embedded in Drive.

    Either a bundled starter (`starter_id`) or the recruiter's own public
    GitHub repo (`repo_url`, optional `ref` and `test_cmd` to grade it).
    """
    starter_id: str = ""
    repo_url: str = ""
    ref: str = ""
    test_cmd: str = ""
    title: str = ""


class Interview(BaseModel):
    """
    A candidate's interview. Embedded in Applicant.

    `token` is indexed on the parent collection so an interview can still be
    fetched by token alone, which is how the candidate reaches it.
    """
    token: str
    expires_at: Optional[datetime] = None
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    recording_url: str = ""
    transcript: list = Field(default_factory=list)
    score_intro: int = 0
    score_project: int = 0
    score_domain: int = 0
    total_score: int = 0
    # AI-written questions as [round, text] pairs; empty means the fixed set.
    # An adaptive interview adds each one as it is asked, with "coding" third for a coding problem.
    questions: list = Field(default_factory=list)
    adaptive: bool = False
    # Adaptive only: spare [round, text] questions, for when the model has none.
    pool: list = Field(default_factory=list)
    # Adaptive only: why the interviewer stopped asking. For the recruiter.
    finish_reason: str = ""
    # "ai" when the model scored the answers, "completion" when it could not.
    score_source: str = "completion"
    ai_feedback: dict = Field(default_factory=dict)
    consent_at: Optional[datetime] = None
    # Integrity flags (tab hidden, extra screen, no face...). A person reviews them.
    proctor_events: list = Field(default_factory=list)
    # Random camera and screen snapshots: {key, kind, at, faces}. Replace full video.
    snapshots: list = Field(default_factory=list)
    # Only drives with a coding challenge move past "discuss":
    # discuss -> build (the workspace) -> walkthrough -> done.
    phase: str = "discuss"
    phase_started_at: Optional[datetime] = None
    # The build phase: {sandbox_id, started_at, ended_at, statement, port,
    # commands[], diff, tests}. The sandbox is destroyed when the phase ends.
    workspace: dict = Field(default_factory=dict)


class EmailLogEntry(BaseModel):
    """
    One email to the applicant. Embedded list on Applicant.

    The entry is written when the message is queued, which is before anyone
    knows whether it will be delivered. `outbox_id` names the outbox document
    that carries the send, and the outbox writes the outcome back here, so the
    entry reads "pending" until delivery succeeds or is given up on rather
    than claiming a send that Resend may have rejected.

    Entries written before the link existed have no `outbox_id` and keep the
    status they were given.
    """
    type: EmailType
    outbox_id: Optional[UUID] = Field(default_factory=uuid4)
    status: EmailStatus = EmailStatus.PENDING
    queued_at: datetime = Field(default_factory=_now)
    # Set by the outbox on delivery. Null while the message is still pending.
    sent_at: Optional[datetime] = None
    provider_message_id: str = ""


# ──────────────────────────────────────────────
# Collections
# ──────────────────────────────────────────────
class Organisation(Document):
    id: UUID = Field(default_factory=uuid4)
    name: str
    # Kept for display and contact. The sign-in credential lives on User.
    email: str
    description: str = ""
    domain_tags: list[str] = Field(default_factory=list)
    logo_url: str = ""
    notify_on_interview: bool = True
    created_at: datetime = Field(default_factory=_now)

    @property
    def profile_complete(self) -> bool:
        """Candidates see these on every apply page, so drives wait for them."""
        return bool(
            self.name.strip()
            and self.description.strip()
            and any(t.strip() for t in self.domain_tags)
        )

    class Settings:
        name = "organisations"


class User(Document):
    """
    One person's membership of one organisation.

    The same email may appear once per organisation, so someone who hires for
    one company and helps another holds two of these. Memberships the person has
    accepted (password set) share one password: setting it on one sets it on
    all, so there is a single credential per email however many
    organisations it opens. Signing in picks one membership, and
    POST /auth/switch moves the session to another.
    """

    id: UUID = Field(default_factory=uuid4)
    org_id: UUID
    name: str = ""
    email: str
    # None until an invited member sets a password. Such a user cannot sign
    # in, because no password hashes to None.
    password_hash: Optional[str] = None
    role: UserRole = UserRole.MEMBER
    is_active: bool = True
    # Stamped into every token as "ver". Bumping it signs out every session
    # issued before the bump, which is how a password change revokes a token
    # an attacker may already hold.
    token_version: int = 0
    # False only for a password signup whose owner has not yet proved the
    # address (reset link, invitation link or a provider's verified email).
    # Such a credential could have been set by anyone who typed the address,
    # so sign-in with a provider refuses to open it. Defaults to True so
    # memberships stored before this field existed keep working.
    email_verified: bool = True
    # Authenticator-app second factor. Like the password it belongs to the
    # person, so it is written to every membership of the email at once.
    totp_enabled: bool = False
    totp_secret: Optional[str] = None
    # SHA-256 of each unused recovery code; one is removed when it is used.
    totp_recovery_hashes: list[str] = Field(default_factory=list)
    # Last time step a code was accepted for, so a code cannot be replayed.
    totp_last_step: int = 0
    # Bumped when a pending sign-in passes its code, so that challenge cookie
    # (which carries the value it was issued at) cannot be used again.
    mfa_round: int = 0
    created_at: datetime = Field(default_factory=_now)
    last_login_at: Optional[datetime] = None

    class Settings:
        name = "users"
        indexes = [
            pymongo.IndexModel([("org_id", pymongo.ASCENDING)]),
            # Sign-in looks a person up by email across every organisation.
            pymongo.IndexModel([("email", pymongo.ASCENDING)], name="email_lookup"),
            # One membership per person per organisation. This replaced a
            # deployment-wide unique index on email, which db.connect drops.
            pymongo.IndexModel(
                [("email", pymongo.ASCENDING), ("org_id", pymongo.ASCENDING)],
                unique=True,
                name="uq_user_email_org",
            ),
        ]


class Drive(Document):
    id: UUID = Field(default_factory=uuid4)
    org_id: UUID
    name: str
    domain: str
    task_type: TaskType
    task_description: str = ""
    # Recruiter's choice: invite candidates the AI marks as a fit without waiting
    # for someone to press Invite. Off by default.
    auto_invite: bool = False
    question_level: QuestionLevel = QuestionLevel.BEGINNER
    apply_deadline: date
    task_deadline: Optional[date] = None
    link_token: str
    # No stored QR code. The dashboard draws it from link_token at render time,
    # so it always points at the current domain and costs nothing to store.
    status: DriveStatus = DriveStatus.ACTIVE
    created_at: datetime = Field(default_factory=_now)
    # Set when the drive closes; starts the résumé retention clock.
    closed_at: Optional[datetime] = None
    # A coding challenge turns the interview into discuss -> build -> walkthrough.
    challenge: Optional[Challenge] = None

    class Settings:
        name = "drives"
        indexes = [
            # Org-first: the drive list is one org, newest first.
            pymongo.IndexModel([("org_id", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)]),
            pymongo.IndexModel([("link_token", pymongo.ASCENDING)], unique=True),
            # Serves the sweeper's expired-drive query.
            pymongo.IndexModel([("status", pymongo.ASCENDING), ("apply_deadline", pymongo.ASCENDING)]),
        ]


class Applicant(Document):
    id: UUID = Field(default_factory=uuid4)
    drive_id: UUID
    # Denormalised from the drive so the common "everything for this org"
    # query does not need a lookup. Drives never change owner, so this cannot
    # drift.
    org_id: UUID
    name: str
    email: str
    reg_no: str = ""
    skills: list[str] = Field(default_factory=list)
    primary_domain: str = ""
    github_url: str = ""
    linkedin_url: str = ""
    website_url: str = ""
    submit_token: Optional[str] = None
    status: ApplicantStatus = ApplicantStatus.APPLIED
    applied_at: datetime = Field(default_factory=_now)

    submission: Optional[Submission] = None
    interview: Optional[Interview] = None
    # AI fit check after submission: {fit, reason, at}. Advisory; a fit
    # auto-sends the interview, a non-fit waits for a recruiter. Never rejects.
    screening: dict = Field(default_factory=dict)
    # Résumé from the apply form: {key?, filename, uploaded_at, status
    # queued|parsed|failed, text (scrubbed, until parsed), parsed?, ats?, note?}.
    # Advisory: shown to recruiters and used for interview questions, never to rank or screen.
    resume: dict = Field(default_factory=dict)
    # What the candidate agreed to at apply (age, notice version, time).
    consents: dict = Field(default_factory=dict)
    email_logs: list[EmailLogEntry] = Field(default_factory=list)

    class Settings:
        name = "applicants"
        indexes = [
            # Org-first, for the applicant list (optionally per drive or
            # status), newest first.
            pymongo.IndexModel([
                ("org_id", pymongo.ASCENDING),
                ("drive_id", pymongo.ASCENDING),
                ("applied_at", pymongo.DESCENDING),
            ]),
            pymongo.IndexModel([("org_id", pymongo.ASCENDING), ("status", pymongo.ASCENDING)]),
            # The org-wide applicant list sorts by applied_at.
            pymongo.IndexModel([("org_id", pymongo.ASCENDING), ("applied_at", pymongo.DESCENDING)]),
            pymongo.IndexModel([("drive_id", pymongo.ASCENDING)]),
            pymongo.IndexModel([("email", pymongo.ASCENDING)]),
            # Serves the sweeper's résumé parsing query.
            pymongo.IndexModel([("resume.status", pymongo.ASCENDING)]),
            # Replaces UNIQUE (drive_id, email): the apply handler checks
            # before inserting, which is a read then a write, so only the
            # index actually closes the race.
            pymongo.IndexModel(
                [("drive_id", pymongo.ASCENDING), ("email", pymongo.ASCENDING)],
                unique=True,
                name="uq_applicant_drive_email",
            ),
            # Sparse: most applicants have a token, but a partial index keeps
            # any missing ones from colliding on null.
            pymongo.IndexModel(
                [("submit_token", pymongo.ASCENDING)], unique=True, sparse=True
            ),
            # The interview is embedded but still reached by token alone.
            pymongo.IndexModel(
                [("interview.token", pymongo.ASCENDING)], unique=True, sparse=True
            ),
        ]


class PasswordResetToken(Document):
    id: UUID = Field(default_factory=uuid4)
    org_id: UUID
    user_id: Optional[UUID] = None
    token_hash: str
    expires_at: datetime
    used_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=_now)

    class Settings:
        name = "password_reset_tokens"
        indexes = [
            pymongo.IndexModel([("token_hash", pymongo.ASCENDING)], unique=True),
            pymongo.IndexModel([("user_id", pymongo.ASCENDING)]),
            # TTL: MongoDB reaps documents once expires_at passes. Postgres had
            # no equivalent, so spent tokens accumulated forever.
            pymongo.IndexModel([("expires_at", pymongo.ASCENDING)], expireAfterSeconds=0),
        ]


class PendingSignup(Document):
    """
    A password registration waiting for its address to be confirmed (#179).

    No organisation or user exists until the emailed link is used, so typing
    someone else's address creates nothing and reveals nothing.
    """
    id: UUID = Field(default_factory=uuid4)
    email: str
    name: str
    password_hash: str
    description: str = ""
    domain_tags: list[str] = Field(default_factory=list)
    logo_url: str = ""
    token_hash: str
    expires_at: datetime
    created_at: datetime = Field(default_factory=_now)

    class Settings:
        name = "pending_signups"
        indexes = [
            pymongo.IndexModel([("token_hash", pymongo.ASCENDING)], unique=True),
            pymongo.IndexModel([("email", pymongo.ASCENDING)]),
            pymongo.IndexModel([("expires_at", pymongo.ASCENDING)], expireAfterSeconds=0),
        ]


# How long an audit entry is kept. Long enough to answer a challenge to a
# hiring decision after the round has closed; short enough that a deleted
# candidate's name does not sit in the trail indefinitely.
#
# MongoDB fixes a TTL when the index is created, so changing this means
# renaming the index below and adding the old name to SUPERSEDED_INDEXES in
# app/db.py; otherwise boot fails on the option conflict.
AUDIT_RETENTION_DAYS = 730


class AuditLog(Document):
    """
    Append-only record of consequential actions.

    Its own collection on purpose. It must outlive the documents it describes,
    so erasing a candidate cannot also erase the record that they were erased.
    The subject is stored as an id plus a label captured at write time.

    Entries expire after AUDIT_RETENTION_DAYS, and all of an organisation's
    entries go when the organisation is deleted.
    """
    id: UUID = Field(default_factory=uuid4)
    org_id: UUID
    action: AuditAction
    entity_type: str
    entity_id: Optional[UUID] = None
    entity_label: str = ""
    detail: dict = Field(default_factory=dict)
    created_at: datetime = Field(default_factory=_now)

    class Settings:
        name = "audit_log"
        indexes = [
            pymongo.IndexModel([("org_id", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)]),
            pymongo.IndexModel([("action", pymongo.ASCENDING)]),
            pymongo.IndexModel([("entity_id", pymongo.ASCENDING)]),
            # Serves the newest-first listing and, as a TTL index, the
            # retention period. Replaced a plain created_at index.
            pymongo.IndexModel(
                [("created_at", pymongo.DESCENDING)],
                expireAfterSeconds=60 * 60 * 24 * AUDIT_RETENTION_DAYS,
                name="ttl_created_at",
            ),
        ]


class EmailOutbox(Document):
    id: UUID = Field(default_factory=uuid4)
    # Null for system mail (password resets); set for mail sent on an
    # organisation's behalf so its data can be erased with it.
    org_id: Optional[UUID] = None
    to_email: str
    subject: str
    html: str
    text: str = ""
    status: EmailStatus = EmailStatus.PENDING
    attempts: int = 0
    last_error: str = ""
    provider_message_id: str = ""
    created_at: datetime = Field(default_factory=_now)
    sent_at: Optional[datetime] = None
    claimed_at: Optional[datetime] = None
    next_attempt_at: Optional[datetime] = None

    class Settings:
        name = "email_outbox"
        indexes = [
            pymongo.IndexModel([("org_id", pymongo.ASCENDING)], sparse=True),
            pymongo.IndexModel([("to_email", pymongo.ASCENDING)]),
            # The sweeper only scans pending rows, oldest first.
            pymongo.IndexModel(
                [("status", pymongo.ASCENDING), ("created_at", pymongo.ASCENDING)]
            ),
            # Delivered mail is reaped automatically. MongoDB's TTL ignores
            # documents where the field is null, so pending and failed rows —
            # which have no sent_at — are kept indefinitely for retry and for
            # inspection. Without this the collection only ever grows.
            pymongo.IndexModel(
                [("sent_at", pymongo.ASCENDING)],
                expireAfterSeconds=60 * 60 * 24 * 30,
                name="ttl_sent_at",
            ),
        ]


# Long enough to catch up after a break; notifications point at the dashboard,
# which remains the record, so nothing is lost when one expires.
NOTIFICATION_RETENTION_DAYS = 90


class Notification(Document):
    """
    Something a recruiter should know happened, shown under the bell.

    One document per event for the whole organisation, not one per member:
    `read_by` holds the members who have seen it, so a new member does not
    need copies written for them and a removed one leaves nothing behind.

    Candidate names appear in `body`, so erasing a candidate erases their
    notifications too (services/cascade.py).
    """
    id: UUID = Field(default_factory=uuid4)
    org_id: UUID
    kind: NotificationKind
    title: str
    body: str = ""
    # A dashboard path, never an absolute URL.
    link: str = ""
    drive_id: Optional[UUID] = None
    applicant_id: Optional[UUID] = None
    read_by: list[UUID] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=_now)

    class Settings:
        name = "notifications"
        indexes = [
            pymongo.IndexModel(
                [("org_id", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)]
            ),
            pymongo.IndexModel([("applicant_id", pymongo.ASCENDING)]),
            pymongo.IndexModel([("drive_id", pymongo.ASCENDING)]),
            pymongo.IndexModel(
                [("created_at", pymongo.ASCENDING)],
                expireAfterSeconds=60 * 60 * 24 * NOTIFICATION_RETENTION_DAYS,
                name="ttl_created_at",
            ),
        ]


# Registered with Beanie at startup. Order does not matter; listed in the
# order they appear above for readability.
ALL_DOCUMENTS = [
    Organisation,
    User,
    Drive,
    Applicant,
    PasswordResetToken,
    PendingSignup,
    AuditLog,
    EmailOutbox,
    Notification,
]
