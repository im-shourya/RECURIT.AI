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
