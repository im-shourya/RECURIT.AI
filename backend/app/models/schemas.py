"""
RECRUIT.AI — Pydantic Schemas
Request / Response models for all API endpoints.
"""

from datetime import date, datetime
from typing import Annotated, Optional
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import (
    AfterValidator, BaseModel, EmailStr, Field, StringConstraints, field_validator, model_validator,
)

MAX_URL_LENGTH = 2048

# Upper bounds on free text. Interview answers and submissions are embedded in
# the applicant document, which MongoDB caps at 16MB; without a bound, a few
# very large requests could push one candidate's record past it and leave it
# permanently unwritable.
SHORT_TEXT = 255
LONG_TEXT = 5_000
TASK_TEXT = 20_000
MAX_TAGS = 30
Tag = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]
# Accounts are found by email, so every way in must agree on one spelling of
# an address. Otherwise "A@x.com" and "a@x.com" become two people.
AccountEmail = Annotated[EmailStr, AfterValidator(str.lower)]


def _fits_bcrypt(value: str) -> str:
    # bcrypt reads at most 72 bytes and the library raises past that, which
    # would surface as a 500. 128 characters can be far more bytes than 72.
    if len(value.encode("utf-8")) > 72:
        raise ValueError("Password must be at most 72 bytes (fewer for non-ASCII characters)")
    return value


Password = Annotated[str, AfterValidator(_fits_bcrypt)]


def _strong(value: str) -> str:
    # Only for a password being chosen. Login keeps plain `Password` so older,
    # weaker passwords can still sign in and be changed.
    if not (
        any(c.isupper() for c in value)
        and any(c.islower() for c in value)
        and any(c.isdigit() for c in value)
        and any(not c.isalnum() for c in value)
    ):
        raise ValueError("Password needs an uppercase letter, a lowercase letter, a number and a symbol")
    return value


NewPassword = Annotated[str, AfterValidator(_fits_bcrypt), AfterValidator(_strong)]
GITHUB_HOSTS = frozenset({"github.com", "www.github.com"})


def web_url(value: Optional[str], *, github: bool = False, linkedin: bool = False) -> Optional[str]:
    """
    Accept an http(s) URL, or an empty string meaning "none".

    These values end up in an href, a window.open and an <img src> on pages
    other people view, so a `javascript:` or `data:` URL here would run in a
    recruiter's session. A bare "github.com/name" gains https:// rather than
    being rejected, since that is how most people type it.
    """
    if value is None:
        return None
    value = value.strip()
    if not value:
        return ""
    if len(value) > MAX_URL_LENGTH:
        raise ValueError(f"URL must be at most {MAX_URL_LENGTH} characters")
    if "://" not in value and not value.lower().startswith(("javascript:", "data:", "vbscript:")):
        value = f"https://{value}"

    parts = urlsplit(value)
    if parts.scheme.lower() not in ("http", "https") or not parts.hostname:
        raise ValueError("Must be a web address starting with http:// or https://")
    if github and parts.hostname.lower() not in GITHUB_HOSTS:
        raise ValueError("Must be a github.com address")
    host = parts.hostname.lower()
    if linkedin and host != "linkedin.com" and not host.endswith(".linkedin.com"):
        raise ValueError("Must be a linkedin.com address")
    return value


# ══════════════════════════════════════════════
# AUTH
# ══════════════════════════════════════════════
class OrgRegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=255)
    email: AccountEmail
    # Same bounds as a password change or reset. Signup used to accept six
    # characters, which made the owner's password the weakest in the system.
    password: NewPassword = Field(..., min_length=8, max_length=128)
    description: str = Field("", max_length=LONG_TEXT)
    domain_tags: list[Tag] = Field([], max_length=MAX_TAGS)
    logo_url: str = ""

    @field_validator("logo_url")
    @classmethod
    def _logo_is_a_web_url(cls, value):
        return web_url(value)


class OrgLoginRequest(BaseModel):
    email: AccountEmail
    password: Password
    # Keep this browser signed in for REMEMBER_ME_DAYS instead of one day.
    remember_me: bool = False


class MembershipSummary(BaseModel):
    """An organisation the signed-in person can switch to."""
    org_id: UUID
    name: str
    role: str


class SwitchOrganisationRequest(BaseModel):
    org_id: UUID


class OrgProfileResponse(BaseModel):
    id: UUID
    name: str
    email: str
    description: str
    domain_tags: list[str]
    logo_url: str
    created_at: datetime
    # Whether recruiters are emailed when a candidate finishes an interview.
    notify_on_interview: bool = True

    # Who is signed in, not just which organisation. Without this the client
    # cannot tell a member from an owner, so it would offer every action to
    # everyone and let the API answer with 403s.
    user_id: UUID | None = None
    user_name: str | None = None
    user_email: str | None = None
    role: str | None = None

    # Every organisation this person belongs to, the current one included.
    organisations: list[MembershipSummary] = []

    two_factor_enabled: bool = False
    # False sends admins to finish the profile; drives are refused until then.
    profile_complete: bool = True

    class Config:
        from_attributes = True


class ForgotPasswordRequest(BaseModel):
    email: AccountEmail


class VerifyEmailRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)
    new_password: NewPassword = Field(..., min_length=8, max_length=128)


class AccountDeleteRequest(BaseModel):
    """
    Deleting an organisation is irreversible and takes every candidate with
    it, so the password is required even though the caller is signed in.
    """
    current_password: Password = Field(..., min_length=1)
    confirm: bool = Field(..., description="Must be true")


class TwoFactorCodeRequest(BaseModel):
    """A 6-digit authenticator code, or one of the recovery codes."""
    code: str = Field(..., min_length=6, max_length=32)


class TwoFactorSetupResponse(BaseModel):
    secret: str
    otpauth_uri: str
    # Signed and short-lived; carries the secret back to /2fa/enable.
    setup_token: str


class TwoFactorEnableRequest(TwoFactorCodeRequest):
    setup_token: str = Field(..., max_length=2048)
    # So a borrowed session cannot put its own authenticator on the account.
    password: Password = Field(..., min_length=1)


class TwoFactorDisableRequest(TwoFactorCodeRequest):
    password: Password = Field(..., min_length=1)


class RecoveryCodesResponse(BaseModel):
    """Shown once; only their hashes are kept."""
    recovery_codes: list[str]


class PasswordChangeRequest(BaseModel):
    current_password: Password = Field(..., min_length=1)
    new_password: NewPassword = Field(..., min_length=8, max_length=128)


class OrgProfileUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=255)
    description: Optional[str] = Field(None, max_length=LONG_TEXT)
    domain_tags: Optional[list[Tag]] = Field(None, max_length=MAX_TAGS)
    logo_url: Optional[str] = None
    notify_on_interview: Optional[bool] = None

    @field_validator("logo_url")
    @classmethod
    def _logo_is_a_web_url(cls, value):
        return web_url(value)


# ══════════════════════════════════════════════
# DRIVES
# ══════════════════════════════════════════════
class ChallengeRequest(BaseModel):
    """A drive's coding challenge: a bundled starter, or a public GitHub repo."""
    starter_id: str = Field("", pattern=r"^[a-z0-9-]{0,64}$")
    repo_url: str = Field("", max_length=300, pattern=r"^(https://github\.com/[\w.-]+/[\w.-]+?(\.git)?/?)?$")
    ref: str = Field("", max_length=100, pattern=r"^[\w./-]*$")
    # Graded at the end of the build phase; only for the recruiter's own repo.
    test_cmd: str = Field("", max_length=500)

    @model_validator(mode="after")
    def _one_source(self):
        if bool(self.starter_id) == bool(self.repo_url):
            raise ValueError("choose either a starter challenge or a repo URL")
        if self.starter_id and (self.ref or self.test_cmd):
            raise ValueError("ref and test_cmd only apply to a repo URL")
        return self


class DriveCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=255)
    domain: str = Field(..., min_length=2, max_length=255)
    task_type: str = Field(..., pattern="^(task|github)$")
    task_description: str = Field("", max_length=TASK_TEXT)
    question_level: str = Field(default="beginner", pattern="^(beginner|intermediate|advanced)$")
    apply_deadline: date
    task_deadline: Optional[date] = None
    auto_invite: bool = False
    challenge: Optional[ChallengeRequest] = None


class DriveResponse(BaseModel):
    id: UUID
    org_id: UUID
    name: str
    domain: str
    task_type: str
    task_description: str
    question_level: str
    apply_deadline: date
    task_deadline: Optional[date]
    auto_invite: bool = False
    link_token: str
    status: str
    created_at: datetime
    applicant_count: int = 0
    challenge: Optional[dict] = None

    class Config:
        from_attributes = True


class DriveDetailResponse(DriveResponse):
    organisation_name: str = ""
    applicants: list["ApplicantResponse"] = []


class DriveUpdateRequest(BaseModel):
    """
    Partial update of a drive. Every field is optional; only the ones sent are
    applied. `link_token` and `org_id` are deliberately absent —
    rotating the public link would silently break every share and QR code
    already handed out.
    """
    name: Optional[str] = Field(None, min_length=2, max_length=255)
    domain: Optional[str] = Field(None, min_length=2, max_length=255)
    task_description: Optional[str] = Field(None, max_length=TASK_TEXT)
    question_level: Optional[str] = Field(None, pattern="^(beginner|intermediate|advanced)$")
    apply_deadline: Optional[date] = None
    task_deadline: Optional[date] = None
    status: Optional[str] = Field(None, pattern="^(active|closed)$")
    auto_invite: Optional[bool] = None


class DriveStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(active|closed)$")


class DrivePublicResponse(BaseModel):
    """What an applicant sees when they open the apply link."""
    id: UUID
    name: str
    domain: str
    task_type: str
    task_description: str
    question_level: str
    apply_deadline: date
    task_deadline: Optional[date]
    organisation_name: str
    organisation_logo: str
    status: str

    class Config:
        from_attributes = True


# ══════════════════════════════════════════════
# APPLICANTS
# ══════════════════════════════════════════════
class ApplyRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=255)
    # India's DPDP Act treats under-18s as children needing verified parental
    # consent, which the product does not collect, so applicants confirm 18+.
    confirm_age: bool
    email: EmailStr
    reg_no: str = Field("", max_length=64)
    skills: list[Tag] = Field([], max_length=MAX_TAGS)
    primary_domain: str = Field("", max_length=SHORT_TEXT)
    # GitHub and LinkedIn are required on every application; the website is optional.
    # validate_default so a missing field gets the friendly message, not a bare "required".
    github_url: str = Field("", validate_default=True)
    linkedin_url: str = Field("", validate_default=True)
    website_url: str = ""

    @field_validator("github_url")
    @classmethod
    def _github_url_is_on_github(cls, value):
        value = web_url(value, github=True)
        if not value:
            raise ValueError("Add your GitHub profile")
        return value

    @field_validator("linkedin_url")
    @classmethod
    def _linkedin_url_is_on_linkedin(cls, value):
        value = web_url(value, linkedin=True)
        if not value:
            raise ValueError("Add your LinkedIn profile")
        return value

    @field_validator("website_url")
    @classmethod
    def _website_url_is_a_web_url(cls, value):
        return web_url(value)

    @field_validator("confirm_age")
    @classmethod
    def _must_be_an_adult(cls, value):
        if value is not True:
            raise ValueError("You must be 18 or older to apply")
        return value


class CorrectionRequest(BaseModel):
    """A candidate asks the organisation to correct something about them."""
    message: str = Field(..., min_length=5, max_length=2_000)


class ApplicantResponse(BaseModel):
    id: UUID
    drive_id: UUID
    name: str
    email: str
    reg_no: str
    skills: list[str]
    primary_domain: str
    github_url: str
    linkedin_url: str = ""
    website_url: str = ""
    status: str
    applied_at: datetime
    submission: Optional["SubmissionResponse"] = None
    interview: Optional["InterviewSummaryResponse"] = None
    screening: dict = {}
    # Parsed résumé and ATS match, advisory only: {filename, uploaded_at,
    # status, parsed?, ats?, note?, has_file}.
    resume: dict = {}

    class Config:
        from_attributes = True


class ApplyAcceptedResponse(BaseModel):
    """
    What a candidate gets back when their application is accepted.

    Never carries the submit token: the caller has not proven they own the
    email address, so the token is only ever delivered to that inbox.
    """
    id: UUID
    drive_id: UUID
    name: str
    email: str
    status: str
    applied_at: datetime


class ApplicantStatusView(BaseModel):
    """
    What a candidate may see about their own application.

    Intentionally excludes scores and transcript: those are
    the recruiter's evidence, and showing them mid-process would also let a
    candidate learn how they are being graded while still being graded.
    """
    name: str
    drive_name: str
    organisation_name: str
    status: str
    applied_at: datetime
    # The task is not the recruiter's evidence; the candidate needs it to do
    # the work, and the submit page is where they read it.
    task_type: str
    task_description: str
    task_deadline: Optional[date]
    has_submitted: bool
    interview_completed: bool
    decision: Optional[str]
    # Where to raise a grievance about their data (DPDP Act).
    grievance_email: str = ""


class ApplicantDecisionRequest(BaseModel):
    """A recruiter's final hire / reject decision on one applicant."""
    decision: str = Field(..., pattern="^(selected|rejected)$")


class ResendEmailRequest(BaseModel):
    type: str = Field(..., pattern="^(applied|task|interview|result)$")


class BulkDecisionRequest(BaseModel):
    """
    One decision applied to many applicants.

    Capped at 100 per call: each accepted id sends an email, so an unbounded
    list would be a way to fan out a large amount of mail in one request.
    """
    applicant_ids: list[UUID] = Field(..., min_length=1, max_length=100)
    decision: str = Field(..., pattern="^(selected|rejected)$")


class BulkDecisionResponse(BaseModel):
    updated: int
    skipped: list[str]
    status: str


class ApplicantDecisionResponse(BaseModel):
    id: UUID
    name: str
    email: str
    status: str
    result_email_sent: bool


# ══════════════════════════════════════════════
# SUBMISSIONS
# ══════════════════════════════════════════════
class SubmissionCreateRequest(BaseModel):
    file_url: str = Field("", max_length=1024)
    github_url: str = ""
    description: str = Field("", max_length=LONG_TEXT)

    @field_validator("github_url")
    @classmethod
    def _github_url_is_on_github(cls, value):
        return web_url(value, github=True)


class FileUploadResponse(BaseModel):
    """Returned by the upload endpoint; `file_url` holds the stored object key."""
    file_url: str
    filename: str


class StoredFileLinkResponse(BaseModel):
    """
    A short-lived link to a private object in storage.

    Shared by the submission download and the interview recording: both mint a
    presigned URL per request rather than persisting one, so a link cannot
    outlive the few minutes it is needed for.
    """
    url: str
    expires_in_seconds: int


# The original name, kept so nothing importing it breaks.
SubmissionFileLinkResponse = StoredFileLinkResponse


class SubmissionResponse(BaseModel):
    id: UUID
    applicant_id: UUID
    file_url: str
    github_url: str
    description: str
    repolens_analysis: dict
    submitted_at: datetime

    class Config:
        from_attributes = True


# ══════════════════════════════════════════════
# INTERVIEWS
# ══════════════════════════════════════════════
class InterviewConfigResponse(BaseModel):
    """Sent to the candidate when they open the interview link."""
    interview_id: UUID
    applicant_name: str
    drive_name: str
    domain: str
    question_level: str
    task_type: str
    repolens_analysis: dict = {}
    max_duration_seconds: int = 300  # 5 minutes


class InterviewStartResponse(BaseModel):
    interview_id: UUID
    message: str = "Interview session started. Good luck!"
    first_question: str = ""
    round_name: str = ""
    total_questions: int = 0  # 0: adaptive, so nobody knows yet
    phase: str = "greeting"


PROCTOR_EVENT_TYPES = (
    "tab_hidden", "window_blur", "fullscreen_exit", "multiple_screens",
    "no_face", "multiple_faces", "phone_detected", "camera_off", "mic_off", "screen_share_stopped",
    "paste_detected", "similar_answer",
)


class InterviewEventRequest(BaseModel):
    type: str = Field(..., pattern="^(" + "|".join(PROCTOR_EVENT_TYPES) + ")$")
    detail: str = Field("", max_length=200)


class InterviewAnswerRequest(BaseModel):
    # question_text and round_name are accepted for older clients and ignored:
    # the server decides which question an answer belongs to.
    question_text: str = Field("", max_length=1_000)
    answer_text: str = Field("", max_length=LONG_TEXT)
    round_name: str = Field("", pattern="^(intro|project|domain)?$")
    # "more": at the end-interview question, the candidate has something to add.
    intent: str = Field("", pattern="^(more)?$")

    @model_validator(mode="after")
    def _answer_is_not_blank(self):
        self.answer_text = self.answer_text.strip()
        if not self.answer_text and self.intent != "more":
            raise ValueError("answer_text must not be blank")
        return self


class InterviewAnswerResponse(BaseModel):
    next_question: str
    round_name: str
    # greeting | question | follow_up | wrap_up | more | confirm_end.
    # is_last on confirm_end: the closing turns are used up, only ending is left.
    phase: str = "question"
    is_last: bool = False
    # "coding": show a code editor. The code is read, never run.
    kind: str = ""


class InterviewEndRequest(BaseModel):
    """
    Carries nothing. recording_url used to be accepted here and stored
    verbatim, so the client decided what the "recording" pointed at.
    Live recording was retired for snapshots. An older
    client that still sends the field is unaffected: unknown fields are
    ignored.
    """


class InterviewEndResponse(BaseModel):
    """
    Carries no scores. The caller is the candidate, unauthenticated, and
    ApplicantStatusView withholds scores for the same reason: seeing them
    would tell a candidate how they are being graded while they still are.
    """
    message: str = "Interview completed. Thank you!"


class InterviewSummaryResponse(BaseModel):
    """
    No `token`. The interview endpoints are unauthenticated and gated only on
    that token, so returning it here handed every team member a working
    capability to open, start or answer any candidate's interview. Recruiters
    reach the interview by applicant id instead.
    """
    id: UUID
    started_at: Optional[datetime]
    ended_at: Optional[datetime]
    recording_url: str
    score_intro: int
    score_project: int
    score_domain: int
    total_score: int
    # "ai": advisory model score with reasons. "completion": answered/asked only.
    score_source: str = "completion"
    ai_feedback: dict = {}
    consent_at: Optional[datetime] = None
    # Integrity flags for a person to review, never an automatic fail.
    proctor_events: list = []
    snapshot_count: int = 0

    class Config:
        from_attributes = True


class InterviewDetailResponse(InterviewSummaryResponse):
    transcript: list
    finish_reason: str = ""
    applicant_name: str = ""
    drive_name: str = ""


# ══════════════════════════════════════════════
# TEAM
# ══════════════════════════════════════════════
class TeamMemberResponse(BaseModel):
    id: UUID
    name: str
    email: str
    role: str
    is_active: bool
    has_accepted_invite: bool
    created_at: datetime
    last_login_at: Optional[datetime]


class TeamInviteRequest(BaseModel):
    name: str = Field("", max_length=255)
    email: AccountEmail
    # owner is excluded: ownership is transferred, never granted by invitation.
    role: str = Field("member", pattern="^(admin|member)$")


class TeamRoleUpdate(BaseModel):
    role: str = Field(..., pattern="^(owner|admin|member)$")


# ══════════════════════════════════════════════
# AUDIT
# ══════════════════════════════════════════════
class AuditEntryResponse(BaseModel):
    id: UUID
    action: str
    entity_type: str
    entity_id: Optional[UUID]
    entity_label: str
    detail: dict
    created_at: datetime

    class Config:
        from_attributes = True


# ══════════════════════════════════════════════
# ANALYTICS
# ══════════════════════════════════════════════
class ChartDataPoint(BaseModel):
    name: str
    value: int

class AnalyticsResponse(BaseModel):
    total_drives: int
    active_drives: int
    total_applicants: int
    total_interviews: int
    avg_score: int
    
    score_distribution: list[ChartDataPoint]
    domain_distribution: list[ChartDataPoint]
    status_distribution: list[ChartDataPoint]
    recent_trend: list[ChartDataPoint]
    
    class Config:
        from_attributes = True

# Forward references for nested models
DriveDetailResponse.model_rebuild()
ApplicantResponse.model_rebuild()


# ══════════════════════════════════════════════
# CODING WORKSPACE (interview build phase)
# ══════════════════════════════════════════════
class WorkspacePathRequest(BaseModel):
    path: str = Field(..., min_length=1, max_length=500)


class WorkspaceWriteRequest(WorkspacePathRequest):
    content: str = Field(..., max_length=200_000)


class WorkspaceRunRequest(BaseModel):
    command: str = Field(..., min_length=1, max_length=2_000)
