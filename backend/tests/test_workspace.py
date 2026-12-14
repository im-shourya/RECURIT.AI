"""
The interview's coding workspace (build phase) in the backend. The sandbox
service is faked; its own behaviour is tested in ai-ml/interview-ai.
"""

from datetime import datetime, timedelta, timezone

import pytest
from fastapi import BackgroundTasks, HTTPException
from pydantic import ValidationError

from app.integrations import interview_ai
from app.models.documents import Applicant, Challenge, Interview
from app.models.schemas import (
    ChallengeRequest, InterviewEndRequest, WorkspacePathRequest, WorkspaceRunRequest, WorkspaceWriteRequest,
)
from app.routers import drives, interviews

TOKEN = "workspace-token"


@pytest.fixture
def sandbox(monkeypatch):
    """A fake interview-ai workspace that records every call."""
    calls = []

    async def create(challenge, minutes):
        calls.append(("create", challenge.starter_id, minutes))
        return {"sandbox_id": f"sbx-{len(calls)}", "base_sha": "0123456789abcdef", "statement": "# LinkUp",
                "port": 8000, "setup_ok": True}

    async def grade(challenge, diff):
        calls.append(("grade", diff))
        return {"ran": True, "passed": False, "total": 6, "failed": 2}

    async def workspace(op, sandbox_id, **body):
        calls.append((op, sandbox_id))
        return {
            "files": ["README.md", "accounts/views.py"],
            "file/read": "print('hi')\n",
            "file/write": True,
            "run": {"stdout": "OK", "stderr": "", "exit_code": 0},
            "diff": "diff --git a/accounts/views.py",
            "preview": "https://8000-sbx.e2b.app",
            "destroy": True,
        }[op]

    monkeypatch.setattr(interview_ai, "workspace_create", create)
    monkeypatch.setattr(interview_ai, "workspace_grade", grade)
    monkeypatch.setattr(interview_ai, "workspace", workspace)
    return calls


async def _started(applicant, drive, challenge=True):
    if challenge:
        drive.challenge = Challenge(starter_id="django-linkup-sessions", title="LinkUp sessions")
        await drive.save()
    applicant.interview = Interview(token=TOKEN)
    await applicant.save()
    await interviews.start_interview(TOKEN)


async def _reload(applicant) -> Applicant:
    return await Applicant.get(applicant.id)


async def test_no_workspace_without_a_challenge(applicant, drive, sandbox):
    await _started(applicant, drive, challenge=False)
    with pytest.raises(HTTPException) as e:
        await interviews.start_workspace(TOKEN)
    assert e.value.status_code == 404 and not sandbox


async def test_no_workspace_before_the_interview_starts(applicant, drive, sandbox):
    drive.challenge = Challenge(starter_id="django-linkup-sessions")
    await drive.save()
    applicant.interview = Interview(token=TOKEN)
    await applicant.save()
    with pytest.raises(HTTPException) as e:
        await interviews.start_workspace(TOKEN)
    assert e.value.status_code == 400


async def test_start_opens_one_sandbox_even_when_called_twice(applicant, drive, sandbox):
    await _started(applicant, drive)
    first = await interviews.start_workspace(TOKEN)
    again = await interviews.start_workspace(TOKEN)  # a page reload
    assert first["phase"] == again["phase"] == "build" and first["statement"] == "# LinkUp"
    minutes = interviews.BUILD_SECONDS // 60 + interviews.SANDBOX_SPARE_MINUTES
    assert [c for c in sandbox if c[0] == "create"] == [("create", "django-linkup-sessions", minutes)]
    iv = (await _reload(applicant)).interview
    assert iv.workspace["sandbox_id"] == "sbx-1" and 0 < first["seconds_left"] <= interviews.BUILD_SECONDS


async def test_a_failed_start_can_be_retried(applicant, drive, sandbox, monkeypatch):
    await _started(applicant, drive)
    monkeypatch.setattr(interview_ai, "workspace_create", lambda challenge, minutes: _none())
    with pytest.raises(HTTPException) as e:
        await interviews.start_workspace(TOKEN)
    assert e.value.status_code == 503
    assert (await _reload(applicant)).interview.phase == "discuss"


async def _none():
    return None


async def test_files_runs_and_saves_only_while_building(applicant, drive, sandbox):
    await _started(applicant, drive)
    with pytest.raises(HTTPException) as e:
        await interviews.workspace_run(TOKEN, WorkspaceRunRequest(command="python manage.py test"))
    assert e.value.status_code == 409

    await interviews.start_workspace(TOKEN)
    assert (await interviews.workspace_files(TOKEN))["files"][1] == "accounts/views.py"
    assert (await interviews.workspace_read(TOKEN, WorkspacePathRequest(path="accounts/views.py")))["content"]
    await interviews.workspace_write(TOKEN, WorkspaceWriteRequest(path="accounts/views.py", content="x = 1\n"))
    assert (await interviews.workspace_run(TOKEN, WorkspaceRunRequest(command="python manage.py test")))["exit_code"] == 0
    assert (await interviews.workspace_preview(TOKEN))["url"].startswith("https://")

    log = (await _reload(applicant)).interview.workspace["log"]
    assert [(e["kind"], e.get("path") or e.get("command")) for e in log] == [
        ("save", "accounts/views.py"), ("run", "python manage.py test")]


async def test_after_the_time_is_up_only_submit_works(applicant, drive, sandbox):
    await _started(applicant, drive)
    await interviews.start_workspace(TOKEN)
    late = datetime.now(timezone.utc) - timedelta(seconds=interviews.BUILD_SECONDS + interviews.BUILD_GRACE_SECONDS + 5)
    await Applicant.find_one(Applicant.id == applicant.id).update(
        {"$set": {"interview.workspace.started_at": late.isoformat()}})
    with pytest.raises(HTTPException) as e:
        await interviews.workspace_run(TOKEN, WorkspaceRunRequest(command="ls"))
    assert e.value.status_code == 409
    assert (await interviews.submit_workspace(TOKEN, BackgroundTasks()))["phase"] == "walkthrough"
    assert (await _reload(applicant)).interview.workspace["late_seconds"] >= 5


async def test_submit_keeps_the_work_and_destroys_the_sandbox(applicant, drive, sandbox):
    await _started(applicant, drive)
    await interviews.start_workspace(TOKEN)
    tasks = BackgroundTasks()
    assert (await interviews.submit_workspace(TOKEN, tasks))["phase"] == "walkthrough"

    ws = (await _reload(applicant)).interview.workspace
    assert ws["sandbox_id"] == "" and ws["diff"].startswith("diff --git") and ws["ended_at"]
    assert ws["tests"] == {"ran": False, "pending": True} and ws["late_seconds"] == 0
    assert ("destroy", "sbx-1") in sandbox
    await tasks()  # grading runs after the response, in a fresh sandbox
    assert ("grade", "diff --git a/accounts/views.py") in sandbox
    ws = (await _reload(applicant)).interview.workspace
    assert ws["tests"] == {"ran": True, "passed": False, "total": 6, "failed": 2}
    with pytest.raises(HTTPException) as e:
        await interviews.submit_workspace(TOKEN, BackgroundTasks())
    assert e.value.status_code == 409


async def test_ending_during_a_submit_does_not_close_the_sandbox_twice(applicant, drive, sandbox):
    await _started(applicant, drive)
    await interviews.start_workspace(TOKEN)
    await interviews.submit_workspace(TOKEN, BackgroundTasks())
    await interviews.end_interview(TOKEN, InterviewEndRequest(), BackgroundTasks())
    assert [c for c in sandbox if c[0] == "destroy"] == [("destroy", "sbx-1")]
    assert (await _reload(applicant)).interview.workspace["diff"]


async def test_live_workspaces_are_capped_per_organisation(applicant, drive, sandbox, monkeypatch):
    from app.config import get_settings
    await _started(applicant, drive)
    monkeypatch.setattr(get_settings(), "WORKSPACE_MAX_PER_ORG", 0)
    with pytest.raises(HTTPException) as e:
        await interviews.start_workspace(TOKEN)
    assert e.value.status_code == 429 and not [c for c in sandbox if c[0] == "create"]


async def test_a_start_stuck_after_a_crash_can_be_retried(applicant, drive, sandbox):
    await _started(applicant, drive)
    long_ago = datetime.now(timezone.utc) - timedelta(seconds=interviews.STARTING_STALE_SECONDS + 5)
    await Applicant.find_one(Applicant.id == applicant.id).update(
        {"$set": {"interview.phase": "starting", "interview.phase_started_at": long_ago}})
    assert (await interviews.start_workspace(TOKEN))["phase"] == "build"


async def test_ending_the_interview_mid_build_still_closes_the_sandbox(applicant, drive, sandbox):
    await _started(applicant, drive)
    await interviews.start_workspace(TOKEN)
    await interviews.end_interview(TOKEN, InterviewEndRequest(), BackgroundTasks())
    iv = (await _reload(applicant)).interview
    assert iv.phase == "done" and iv.workspace["sandbox_id"] == "" and iv.workspace["diff"]
    assert ("destroy", "sbx-1") in sandbox


def test_a_challenge_is_either_a_starter_or_a_repo():
    assert ChallengeRequest(starter_id="django-linkup-sessions")
    assert ChallengeRequest(repo_url="https://github.com/acme/linkup", ref="main", test_cmd="pytest")
    for bad in ({}, {"starter_id": "x", "repo_url": "https://github.com/a/b"},
                {"repo_url": "https://gitlab.com/a/b"}, {"starter_id": "x", "test_cmd": "pytest"},
                {"repo_url": "https://github.com/a/b", "ref": "main; rm -rf /"}):
        with pytest.raises(ValidationError):
            ChallengeRequest(**bad)


async def test_the_grading_command_never_reaches_the_dashboard(drive):
    drive.challenge = Challenge(repo_url="https://github.com/acme/linkup", test_cmd="pytest -q hidden/")
    await drive.save()
    shown = drives._to_response(drive).challenge
    assert shown["repo_url"] == "https://github.com/acme/linkup" and "test_cmd" not in shown
