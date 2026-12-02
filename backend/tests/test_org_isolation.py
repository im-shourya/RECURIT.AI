"""
Two organisations side by side: org B's staff must get 404 (never data) on org
A's applicants, interviews and team, and A's records must be untouched after.
"""

import pytest
import pytest_asyncio
from fastapi.testclient import TestClient

from app.main import app
from app.models.documents import (
    Applicant,
    ApplicantStatus,
    Interview,
    Submission,
    User,
    UserRole,
)
from app.services.auth_service import get_current_user, hash_password

client = TestClient(app)


async def _user(org, role, email):
    user = User(
        org_id=org.id, name=role.value, email=email,
        password_hash=hash_password("correct-horse"), role=role,
    )
    await user.insert()
    return user


def _sign_in(user):
    app.dependency_overrides[get_current_user] = lambda: user


@pytest.fixture(autouse=True)
def _clear_overrides():
    yield
    app.dependency_overrides.clear()


@pytest_asyncio.fixture
async def a_applicant(applicant):
    applicant.submission = Submission(file_url="https://files.test/secret.zip")
    applicant.interview = Interview(token="org-a-token")
    await applicant.save()
    return applicant


@pytest_asyncio.fixture
async def b_owner(other_org):
    return await _user(other_org, UserRole.OWNER, "b-owner@example.com")


@pytest_asyncio.fixture
async def b_admin(other_org):
    return await _user(other_org, UserRole.ADMIN, "b-admin@example.com")


@pytest.mark.parametrize("role", [UserRole.OWNER, UserRole.ADMIN])
@pytest.mark.parametrize(
    "method,path,body",
    [
        ("get", "/api/applicants/{id}/submission-file", None),
        ("get", "/api/applicants/{id}/interview", None),
        ("get", "/api/interviews/org-a-token/detail", None),
        ("post", "/api/applicants/{id}/invite", None),
        ("post", "/api/applicants/{id}/decision", {"decision": "selected"}),
        ("post", "/api/applicants/{id}/resend-email", {"type": "applied"}),
    ],
)
async def test_other_org_gets_404_and_applicant_is_unchanged(
    role, method, path, body, other_org, a_applicant
):
    _sign_in(await _user(other_org, role, "b@example.com"))
    response = client.request(method, path.format(id=a_applicant.id), json=body)

    assert response.status_code == 404
    assert "secret.zip" not in response.text and "org-a-token" not in response.text
    after = await Applicant.get(a_applicant.id)
    assert after.status == ApplicantStatus.APPLIED
    assert after.interview.token == "org-a-token"


async def test_other_org_owner_cannot_delete_applicant(b_owner, a_applicant):
    _sign_in(b_owner)
    response = client.delete(f"/api/applicants/{a_applicant.id}")

    assert response.status_code == 404
    assert await Applicant.get(a_applicant.id) is not None


async def test_bulk_decision_skips_other_orgs_applicant(b_admin, a_applicant):
    _sign_in(b_admin)
    response = client.post(
        "/api/applicants/bulk-decision",
        json={"applicant_ids": [str(a_applicant.id)], "decision": "rejected"},
    )

    assert response.status_code == 200
    assert "not found" in response.text
    assert (await Applicant.get(a_applicant.id)).status == ApplicantStatus.APPLIED


@pytest.mark.parametrize("role", [UserRole.MEMBER, UserRole.ADMIN])
async def test_only_owner_may_delete_an_applicant(role, org, a_applicant):
    _sign_in(await _user(org, role, f"{role.value}@a.example.com"))
    response = client.delete(f"/api/applicants/{a_applicant.id}")

    assert response.status_code == 403
    assert await Applicant.get(a_applicant.id) is not None


async def test_owner_can_delete_own_applicant(owner, a_applicant):
    _sign_in(owner)
    assert client.delete(f"/api/applicants/{a_applicant.id}").status_code == 204
    assert await Applicant.get(a_applicant.id) is None


@pytest.mark.parametrize(
    "method,body", [("patch", {"role": "member"}), ("delete", None)]
)
async def test_team_changes_cannot_cross_orgs(method, body, owner, b_owner, b_admin):
    # Each owner targets a user in the other org.
    for actor, target in ((owner, b_admin), (b_owner, owner)):
        _sign_in(actor)
        response = client.request(method, f"/api/team/{target.id}", json=body)
        assert response.status_code == 404
        assert (await User.get(target.id)).role == target.role


async def test_last_owner_cannot_be_demoted_or_removed(owner):
    _sign_in(owner)
    assert client.patch(f"/api/team/{owner.id}", json={"role": "admin"}).status_code == 400
    assert client.delete(f"/api/team/{owner.id}").status_code == 400
    assert (await User.get(owner.id)).role == UserRole.OWNER
