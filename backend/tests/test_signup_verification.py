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

PASSWORD = "correct-horse"


async def _register(email: str, password: str = PASSWORD, name: str = "New Club"):
    tasks = BackgroundTasks()
    body = await register(OrgRegisterRequest(name=name, email=email, password=password), tasks)
    return body, tasks.tasks


def _token(tasks) -> str:
    (task,) = tasks
    assert task.func is auth.send_signup_confirmation_email
    return task.kwargs["confirm_link"].split("token=", 1)[1]


async def test_new_and_existing_addresses_get_the_same_answer(owner):
    new_body, new_tasks = await _register("founder@example.com")
    old_body, old_tasks = await _register(owner.email, password="not-the-password")

    assert new_body == old_body
    # Nothing is created for either until a link is used.
    assert await Organisation.find(Organisation.name == "New Club").count() == 0
    # The existing owner is told, rather than sent a link.
    (task,) = old_tasks
    assert task.func is auth.send_account_exists_email
    assert task.kwargs == {"to_email": owner.email}
    assert await PendingSignup.find(PendingSignup.email == owner.email).count() == 0
    assert new_tasks[0].func is auth.send_signup_confirmation_email


async def test_the_link_creates_a_verified_owner_and_signs_in(db):
    _, tasks = await _register("founder@example.com")
    response = Response()

    profile = await verify_email(VerifyEmailRequest(token=_token(tasks)), response)

    assert profile.name == "New Club" and profile.role == "owner"
    user = await User.find_one(User.email == "founder@example.com")
    assert user.email_verified is True
    assert "set-cookie" in response.headers
    assert await PendingSignup.find_all().count() == 0


async def test_a_link_works_once(db):
    _, tasks = await _register("founder@example.com")
    token = _token(tasks)
    await verify_email(VerifyEmailRequest(token=token), Response())

    with pytest.raises(HTTPException) as exc:
        await verify_email(VerifyEmailRequest(token=token), Response())
    assert exc.value.status_code == 400
    assert await Organisation.find(Organisation.name == "New Club").count() == 1


async def test_an_expired_link_is_refused(db):
    _, tasks = await _register("founder@example.com")
    await PendingSignup.find_all().update(
        {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(minutes=1)}}
    )

    with pytest.raises(HTTPException) as exc:
        await verify_email(VerifyEmailRequest(token=_token(tasks)), Response())
    assert exc.value.status_code == 400
    assert await User.find(User.email == "founder@example.com").count() == 0


async def test_only_the_newest_link_works(db):
    _, first = await _register("founder@example.com")
    _, second = await _register("founder@example.com")

    with pytest.raises(HTTPException):
        await verify_email(VerifyEmailRequest(token=_token(first)), Response())
    assert await verify_email(VerifyEmailRequest(token=_token(second)), Response())


def test_routes_are_wired():
    from app.main import app

    paths = {r.path for r in app.routes}
    assert {"/api/auth/register", "/api/auth/verify-email"} <= paths
