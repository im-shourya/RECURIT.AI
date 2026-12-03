"""
Sign-in by email: one spelling per address, and a guess limit per address.
"""

from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app
from app.services import rate_limit

settings = get_settings()


def _login(client: TestClient, email: str, password: str, forwarded: str = ""):
    headers = {"x-forwarded-for": forwarded} if forwarded else {}
    return client.post(
        "/api/auth/login", json={"email": email, "password": password}, headers=headers
    )


async def test_login_ignores_the_case_of_the_address(owner):
    rate_limit.reset()
    assert _login(TestClient(app), "OWNER@example.com", "correct-horse").status_code == 200


async def test_a_mixed_case_address_stored_before_normalising_still_signs_in(owner):
    rate_limit.reset()
    owner.email = "Owner@Example.com"
    await owner.save()
    assert _login(TestClient(app), "owner@example.com", "correct-horse").status_code == 200


async def test_login_is_limited_per_address_whatever_the_caller_address(owner, monkeypatch):
    """
    Rotating source addresses escapes the per-caller limit, so a guesser must
    still meet a limit on the account they are guessing at.
    """
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "TRUST_PROXY_HEADERS", True)
    rate_limit.reset()
    client = TestClient(app)

    statuses = [
        _login(client, "owner@example.com", "wrong", forwarded=f"10.0.0.{i}").status_code
        for i in range(6)
    ]
    # The fifth failure locks the address, and says so.
    assert statuses == [401] * 4 + [429, 429]
    rate_limit.reset()


async def test_successful_logins_do_not_use_up_the_per_address_limit(owner, monkeypatch):
    """Otherwise anyone who knows the address could lock its owner out."""
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "TRUST_PROXY_HEADERS", True)
    rate_limit.reset()
    client = TestClient(app)

    for i in range(25):
        response = _login(client, "owner@example.com", "correct-horse", forwarded=f"10.1.0.{i}")
        assert response.status_code == 200, f"sign-in {i + 1} was refused"

    # The failure budget is still whole.
    statuses = [
        _login(client, "owner@example.com", "wrong", forwarded=f"10.2.0.{i}").status_code
        for i in range(4)
    ]
    assert statuses == [401] * 4
    rate_limit.reset()


async def test_a_forged_left_most_forwarded_address_does_not_escape_the_limit(owner, monkeypatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "TRUST_PROXY_HEADERS", True)
    rate_limit.reset()
    client = TestClient(app)

    # The caller varies what they send; the proxy appends the same real address.
    statuses = [
        _login(client, f"nobody{i}@example.com", "x", forwarded=f"1.1.1.{i}, 203.0.113.9")
        .status_code
        for i in range(11)
    ]
    assert statuses[:10] == [401] * 10
    assert statuses[10] == 429
    rate_limit.reset()
