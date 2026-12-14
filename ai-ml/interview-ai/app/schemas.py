"""
The v1 contract with the backend.

Field names match the attributes the interview functions read, so they take
these objects where they used to take database documents. Every JSON answer is
{"result": ...}; null means "no AI result, use your fallback".
"""

from typing import Any

from pydantic import BaseModel, Field

TEXT = 20_000  # the largest text field (résumé)


class Drive(BaseModel):
    name: str = Field("", max_length=255)
    domain: str = Field("", max_length=255)
    question_level: str = Field("intermediate", max_length=32)
    task_description: str = Field("", max_length=TEXT)


class Submission(BaseModel):
    github_url: str = Field("", max_length=500)
    description: str = Field("", max_length=TEXT)
    has_file: bool = False
    repo_summary: str = Field("", max_length=TEXT)


class Candidate(BaseModel):
    skills: list[str] = Field([], max_length=50)
    primary_domain: str = Field("", max_length=255)
    github_url: str = Field("", max_length=500)
    submission: Submission | None = None


class QuestionsRequest(BaseModel):
    drive: Drive
    candidate: Candidate
    repo_summary: str = Field("", max_length=TEXT)
    resume: dict[str, Any] = {}  # the parsed résumé the backend stored


class FitRequest(BaseModel):
    drive: Drive
    candidate: Candidate


class FollowUpRequest(BaseModel):
    question: str = Field(..., max_length=2_000)
    answer: str = Field(..., max_length=TEXT)


class ScoreRequest(BaseModel):
    transcript: list[dict[str, Any]] = Field(..., max_length=100)


class ResumeParseRequest(BaseModel):
    drive: Drive
    text: str = Field(..., max_length=TEXT)


class SpeakRequest(BaseModel):
    text: str = Field(..., max_length=2_000)


class Result(BaseModel):
    result: Any = None


# ── Coding workspace ──
class WorkspaceCreate(BaseModel):
    starter_id: str = Field("", max_length=64)
    repo_url: str = Field("", max_length=300)
    ref: str = Field("", max_length=100)
    minutes: int = Field(0, ge=0, le=60)


class WorkspaceRef(BaseModel):
    sandbox_id: str = Field(..., min_length=1, max_length=100)


class WorkspaceFile(WorkspaceRef):
    path: str = Field(..., min_length=1, max_length=500)
    content: str = Field("", max_length=200_000)


class WorkspaceRun(WorkspaceRef):
    command: str = Field(..., min_length=1, max_length=2_000)
    timeout: float = Field(60, ge=1, le=120)


class WorkspaceDiff(WorkspaceRef):
    base_sha: str = Field(..., min_length=7, max_length=40)


class WorkspaceGrade(BaseModel):
    """Graded in a fresh sandbox, so no sandbox id: the challenge plus the candidate's diff."""
    starter_id: str = Field("", max_length=64)
    repo_url: str = Field("", max_length=300)
    ref: str = Field("", max_length=100)
    test_cmd: str = Field("", max_length=500)
    diff: str = Field("", max_length=200_000)


class WorkspacePreview(WorkspaceRef):
    port: int = Field(..., ge=1, le=65_535)
