"""The server decides which question an answer belongs to, and the score is completion."""

from datetime import datetime, timedelta, timezone

from fastapi import BackgroundTasks

from app.models.documents import Applicant, Interview
from app.models.schemas import InterviewAnswerRequest, InterviewEndRequest
from app.routers.interviews import QUESTIONS, end_interview, submit_answer


async def test_client_question_and_round_are_ignored(applicant):
    applicant.interview = Interview(
        token="srv-q",
        started_at=datetime.now(timezone.utc),
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
    )
    await applicant.save()

    resp = await submit_answer(
        "srv-q",
        InterviewAnswerRequest(question_text="forged", answer_text="a", round_name="domain"),
    )

    stored = (await Applicant.get(applicant.id)).interview.transcript[0]
    assert stored["question"] == QUESTIONS[0][1] and stored["round"] == "intro"
    assert resp.next_question == QUESTIONS[1][1]


async def test_score_is_completion_of_questions_answered(applicant):
    applicant.interview = Interview(
        token="srv-score",
        started_at=datetime.now(timezone.utc),
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
    )
    await applicant.save()
    for _ in range(4):
        await submit_answer("srv-score", InterviewAnswerRequest(answer_text="a"))

    await end_interview("srv-score", InterviewEndRequest(), BackgroundTasks())

    iv = (await Applicant.get(applicant.id)).interview
    assert (iv.score_intro, iv.score_project, iv.score_domain) == (100, 33, 0)


def test_a_blank_answer_is_rejected():
    import pytest
    from pydantic import ValidationError

    for blank in ("", "   \n"):
        with pytest.raises(ValidationError):
            InterviewAnswerRequest(answer_text=blank)
