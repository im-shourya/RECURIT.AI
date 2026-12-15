"""
Tests for confirming the address before an account exists (#179).

Registering used to create the organisation and sign in at once, and refused
an address that already had an account, which told anyone who was signed up.
"""

from datetime import datetime, timedelta, timezone

import pytest
from fastapi import BackgroundTasks, HTTPException, Response

from app.models.documents import Organisation, PendingSignup, User
from app.models.schemas import OrgRegisterRequest, VerifyEmailRequest
from app.routers import auth
from app.routers.auth import register, verify_email
from app.services import rate_limit

PASSWORD = "Correct-horse9!"


@pytest.fixture(autouse=True)
def mail(monkeypatch) -> list[tuple[str, dict]]:
    """What the sign-up would have mailed, in order."""
    rate_limit.reset()  # the per-address limit would carry over between tests
    sent = []

    def capture(name):
        async def send(**kwargs):
            sent.append((name, kwargs))
        return send

    monkeypatch.setattr(auth, "send_signup_confirmation_email", capture("confirm"))
    monkeypatch.setattr(auth, "send_account_exists_email", capture("exists"))
    return sent


async def _register(email: str, password: str = PASSWORD, name: str = "New Club"):
    tasks = BackgroundTasks()
    body = await register(OrgRegisterRequest(name=name, email=email, password=password), tasks)
    return body, tasks


def _token(mail) -> str:
    kind, kwargs = mail[-1]
    assert kind == "confirm"
    return kwargs["confirm_link"].split("token=", 1)[1]


async def test_the_answer_comes_before_any_work(owner, monkeypatch):
    """
    No lookup, hash or write happens in the request, so its timing cannot
    tell a new address from an existing one, or a right password from a wrong.
    """
    def forbidden(*_a, **_k):
        raise AssertionError("ran inside the request")

    monkeypatch.setattr(auth, "accepted_memberships", forbidden)
    monkeypatch.setattr(auth, "verify_password", forbidden)
    monkeypatch.setattr(auth, "hash_password", forbidden)

    answers = []
    for email, password in [
        ("founder@example.com", PASSWORD),
        (owner.email, PASSWORD),
        (owner.email, "Not-the-password1!"),
    ]:
        body, tasks = await _register(email, password)
        answers.append(body)
        assert [t.func for t in tasks.tasks] == [auth._start_signup]
    assert answers[0] == answers[1] == answers[2]


async def test_an_existing_address_is_told_not_sent_a_link(owner, mail):
    _, tasks = await _register(owner.email, password="Not-the-password1!")
    await tasks()

    assert mail == [("exists", {"to_email": owner.email})]
    assert await PendingSignup.find(PendingSignup.email == owner.email).count() == 0


async def test_nothing_exists_until_the_link_is_used(db, mail):
    _, tasks = await _register("founder@example.com")
    await tasks()

    assert mail[0][0] == "confirm"
    assert await Organisation.find(Organisation.name == "New Club").count() == 0


async def test_the_link_creates_a_verified_owner_and_signs_in(db, mail):
    _, tasks = await _register("founder@example.com")
    await tasks()
    response = Response()

    profile = await verify_email(VerifyEmailRequest(token=_token(mail)), response)

    assert profile.name == "New Club" and profile.role == "owner"
    user = await User.find_one(User.email == "founder@example.com")
    assert user.email_verified is True
    assert "set-cookie" in response.headers
    assert await PendingSignup.find_all().count() == 0


async def test_a_link_works_once(db, mail):
    _, tasks = await _register("founder@example.com")
    await tasks()
    token = _token(mail)
    await verify_email(VerifyEmailRequest(token=token), Response())

    with pytest.raises(HTTPException) as exc:
        await verify_email(VerifyEmailRequest(token=token), Response())
    assert exc.value.status_code == 400
    assert await Organisation.find(Organisation.name == "New Club").count() == 1


async def test_an_expired_link_is_refused(db, mail):
    _, tasks = await _register("founder@example.com")
    await tasks()
    await PendingSignup.find_all().update(
        {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(minutes=1)}}
    )

    with pytest.raises(HTTPException) as exc:
        await verify_email(VerifyEmailRequest(token=_token(mail)), Response())
    assert exc.value.status_code == 400
    assert await User.find(User.email == "founder@example.com").count() == 0


async def test_only_the_newest_link_works(db, mail):
    for _ in range(2):
        _, tasks = await _register("founder@example.com")
        await tasks()
    first, second = (k["confirm_link"].split("token=", 1)[1] for _, k in mail)

    with pytest.raises(HTTPException):
        await verify_email(VerifyEmailRequest(token=first), Response())
    assert await verify_email(VerifyEmailRequest(token=second), Response())


async def test_one_address_cannot_be_flooded(db):
    for _ in range(5):
        await _register("victim@example.com")
    with pytest.raises(HTTPException) as exc:
        await _register("victim@example.com")
    assert exc.value.status_code == 429


def test_routes_are_wired():
    from app.main import app

    paths = {r.path for r in app.routes}
    assert {"/api/auth/register", "/api/auth/verify-email"} <= paths
