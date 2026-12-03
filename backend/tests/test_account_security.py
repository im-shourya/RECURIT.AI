"""
Account lockout, verified email at sign-in, authenticator two-factor and the
organisation profile drives need.
"""

from datetime import date, datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import pyotp
import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app
from app.models.documents import PendingSignup, User, UserRole
from app.services import oauth, rate_limit
from app.services.auth_service import generate_reset_token, hash_password, issue_token

settings = get_settings()
CSRF = {"X-Requested-With": "fetch"}


@pytest.fixture(autouse=True)
def _limits(monkeypatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "TRUST_PROXY_HEADERS", True)
    rate_limit.reset()
    yield
    rate_limit.reset()


def _login(client, password, email="owner@example.com", ip="10.0.0.1"):
    # A fresh caller address each time, so only the per-account lock applies.
    return client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers={"x-forwarded-for": ip},
    )


def _ips():
    return (f"10.9.{i // 200}.{i % 200}" for i in range(10_000))


# ── Lockout ──
async def test_five_failures_lock_the_account_with_a_clear_message(owner):
    client, ips = TestClient(app), _ips()
    statuses = [_login(client, "wrong", ip=next(ips)).status_code for _ in range(4)]
    assert statuses == [401] * 4

    locked = _login(client, "wrong", ip=next(ips))
    assert locked.status_code == 429
    assert locked.json()["detail"] == "Too many attempts. Try again in 15 minutes."
    # Even the right password waits out the lock.
    assert _login(client, "correct-horse", ip=next(ips)).status_code == 429


async def test_an_unknown_address_locks_exactly_like_a_real_one(db):
    """Otherwise the lock would tell a stranger which addresses have accounts."""
    client, ips = TestClient(app), _ips()
    responses = [_login(client, "wrong", email="nobody@example.com", ip=next(ips)) for _ in range(5)]
    assert [r.status_code for r in responses] == [401] * 4 + [429]
    assert responses[0].json()["detail"] == "Invalid email or password"
    assert responses[4].json()["detail"] == "Too many attempts. Try again in 15 minutes."


async def test_a_successful_sign_in_resets_the_count(owner):
    client, ips = TestClient(app), _ips()
    for _ in range(4):
        assert _login(client, "wrong", ip=next(ips)).status_code == 401
    assert _login(client, "correct-horse", ip=next(ips)).status_code == 200
    for _ in range(4):
        assert _login(client, "wrong", ip=next(ips)).status_code == 401


# ── Verified email ──
async def test_an_unverified_password_account_cannot_sign_in(owner):
    owner.email_verified = False
    await owner.save()
    response = _login(TestClient(app), "correct-horse")
    assert response.status_code == 403
    assert "Forgot password" in response.json()["detail"]


async def test_a_wrong_password_on_an_unverified_account_reads_like_any_other(owner):
    owner.email_verified = False
    await owner.save()
    response = _login(TestClient(app), "wrong")
    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid email or password"


# ── Two-factor ──
async def _enable(owner) -> tuple[str, list[str]]:
    client = TestClient(app)
    headers = {"Authorization": f"Bearer {issue_token(owner)}"}
    setup = client.post("/api/auth/2fa/setup", headers=headers).json()
    assert setup["otpauth_uri"].startswith("otpauth://totp/")
    totp = pyotp.TOTP(setup["secret"])

    base = {"setup_token": setup["setup_token"], "password": "correct-horse"}
    wrong = client.post(
        "/api/auth/2fa/enable", headers=headers,
        json={**base, "code": "000000" if totp.now() != "000000" else "111111"},
    )
    assert wrong.status_code == 400

    # A borrowed session without the password cannot turn it on.
    no_password = client.post(
        "/api/auth/2fa/enable", headers=headers,
        json={**base, "password": "wrong", "code": totp.now()},
    )
    assert no_password.status_code == 400
    assert (await User.get(owner.id)).totp_enabled is False

    enabled = client.post(
        "/api/auth/2fa/enable", headers=headers, json={**base, "code": totp.now()},
    )
    assert enabled.status_code == 200
    codes = enabled.json()["recovery_codes"]
    assert len(codes) == 8 and len(codes[0].replace("-", "")) == 20
    stored = await User.get(owner.id)
    assert stored.totp_enabled and codes[0].replace("-", "") not in str(stored.totp_recovery_hashes)
    # The step that confirmed it is used up, so the next code is from the next one.
    await User.find(User.id == owner.id).update({"$set": {"totp_last_step": 0}})
    rate_limit.reset()  # the wrong password above counted toward the lockout
    return setup["secret"], codes


async def test_a_password_alone_does_not_sign_in_once_two_factor_is_on(owner):
    secret, _ = await _enable(owner)
    client = TestClient(app)

    first = _login(client, "correct-horse")
    assert first.status_code == 202 and first.json() == {"mfa_required": True}
    assert settings.SESSION_COOKIE_NAME not in client.cookies

    assert client.post("/api/auth/login/2fa", json={"code": "123456"}).status_code == 403  # CSRF
    code = pyotp.TOTP(secret).now()
    done = client.post("/api/auth/login/2fa", json={"code": code}, headers=CSRF)
    assert done.status_code == 200 and done.json()["two_factor_enabled"] is True
    assert settings.SESSION_COOKIE_NAME in client.cookies

    # The same code cannot be replayed.
    again = TestClient(app)
    _login(again, "correct-horse")
    assert again.post("/api/auth/login/2fa", json={"code": code}, headers=CSRF).status_code == 400


async def test_a_pending_sign_in_cookie_works_once(owner):
    _, codes = await _enable(owner)
    client = TestClient(app)
    _login(client, "correct-horse")
    stolen = client.cookies["recruit_mfa"]
    assert client.post("/api/auth/login/2fa", json={"code": codes[0]}, headers=CSRF).status_code == 200

    replay = TestClient(app)
    replay.cookies.set("recruit_mfa", stolen)
    response = replay.post("/api/auth/login/2fa", json={"code": codes[1]}, headers=CSRF)
    assert response.status_code == 401


async def test_a_new_organisation_does_not_skip_two_factor(owner, monkeypatch):
    """Confirming a second signup must ask for the code, then carry 2FA over."""
    await _enable(owner)
    plaintext, token_hash = generate_reset_token()
    await PendingSignup(
        email=owner.email, name="Second Org", password_hash=owner.password_hash,
        token_hash=token_hash,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
    ).insert()

    client = TestClient(app)
    response = client.post("/api/auth/verify-email", json={"token": plaintext})
    assert response.status_code == 202 and response.json() == {"mfa_required": True}
    assert settings.SESSION_COOKIE_NAME not in client.cookies
    new = [m for m in await User.find(User.email == owner.email).to_list() if m.id != owner.id]
    assert len(new) == 1 and new[0].totp_enabled and new[0].totp_secret


async def test_an_invitation_carries_the_persons_two_factor(org, owner, other_org):
    await _enable(owner)
    admin = User(
        org_id=other_org.id, email="boss@example.com", role=UserRole.OWNER,
        password_hash=hash_password("pw-pw-pw-pw"),
    )
    await admin.insert()
    invited = TestClient(app).post(
        "/api/team",
        headers={"Authorization": f"Bearer {issue_token(admin)}"},
        json={"email": owner.email, "name": "Owner", "role": "member"},
    )
    assert invited.status_code in (200, 201), invited.text
    member = await User.find_one(User.email == owner.email, User.org_id == other_org.id)
    assert member.totp_enabled and member.totp_secret


async def test_a_fresh_membership_cannot_replace_the_secret(org, owner, other_org):
    await _enable(owner)
    newer = User(
        org_id=other_org.id, email=owner.email, role=UserRole.OWNER,
        password_hash=owner.password_hash,
    )
    await newer.insert()  # e.g. written before this fix; no totp fields
    headers = {"Authorization": f"Bearer {issue_token(newer)}"}
    assert TestClient(app).post("/api/auth/2fa/setup", headers=headers).status_code == 409
    token = oauth.sign("totp_setup", timedelta(minutes=5), uid=str(newer.id), secret=pyotp.random_base32())
    enable = TestClient(app).post(
        "/api/auth/2fa/enable", headers=headers,
        json={"setup_token": token, "code": "123456", "password": "correct-horse"},
    )
    assert enable.status_code == 409


async def test_a_recovery_code_works_once(owner):
    _, codes = await _enable(owner)
    for expected in (200, 400):
        client = TestClient(app)
        assert _login(client, "correct-horse").status_code == 202
        response = client.post("/api/auth/login/2fa", json={"code": codes[0]}, headers=CSRF)
        assert response.status_code == expected


async def test_the_code_step_needs_the_password_step_first(owner):
    secret, _ = await _enable(owner)
    response = TestClient(app).post(
        "/api/auth/login/2fa", json={"code": pyotp.TOTP(secret).now()}, headers=CSRF
    )
    assert response.status_code == 401


async def test_wrong_codes_count_toward_the_lockout(owner):
    await _enable(owner)
    client = TestClient(app)
    _login(client, "correct-horse")
    statuses = [
        client.post(
            "/api/auth/login/2fa", json={"code": "999999"},
            headers={**CSRF, "x-forwarded-for": f"10.3.0.{i}"},
        ).status_code
        for i in range(5)
    ]
    assert statuses == [400] * 4 + [429]
    assert _login(TestClient(app), "correct-horse", ip="10.4.0.1").status_code == 429


async def test_disabling_needs_both_password_and_code(owner):
    secret, _ = await _enable(owner)
    client = TestClient(app)
    headers = {"Authorization": f"Bearer {issue_token(owner)}"}
    code = pyotp.TOTP(secret).now()

    wrong_password = client.post(
        "/api/auth/2fa/disable", headers=headers, json={"password": "wrong", "code": code}
    )
    assert wrong_password.status_code == 400
    ok = client.post(
        "/api/auth/2fa/disable", headers=headers,
        json={"password": "correct-horse", "code": code},
    )
    assert ok.status_code == 204
    assert (await User.get(owner.id)).totp_enabled is False
    assert _login(TestClient(app), "correct-horse").status_code == 200


async def test_sign_in_with_google_also_asks_for_the_code(owner, monkeypatch):
    await _enable(owner)
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "google-id")
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_SECRET", "google-secret")
    monkeypatch.setattr(settings, "FRONTEND_URL", "http://testserver")

    async def _fetch(provider, code, verifier):
        return oauth.Identity("google", "owner@example.com", "Owner")

    monkeypatch.setattr(oauth, "fetch_identity", _fetch)
    client = TestClient(app, follow_redirects=False)
    start = client.get("/api/auth/oauth/google/start")
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    response = client.get(
        "/api/auth/oauth/google/callback", params={"code": "c", "state": state}
    )
    assert response.headers["location"] == "http://testserver/auth/login?mfa=1"
    assert settings.SESSION_COOKIE_NAME not in client.cookies
    assert "recruit_mfa" in client.cookies


# ── Organisation profile ──
def _create_drive(owner):
    return TestClient(app).post(
        "/api/drives",
        headers={"Authorization": f"Bearer {issue_token(owner)}"},
        json={
            "name": "Backend Engineer",
            "domain": "Web Development",
            "task_type": "github",
            "apply_deadline": str(date.today() + timedelta(days=7)),
        },
    )


async def test_drives_wait_for_a_complete_profile(org, owner):
    org.description = ""
    await org.save()
    me = TestClient(app).get(
        "/api/auth/me", headers={"Authorization": f"Bearer {issue_token(owner)}"}
    )
    assert me.json()["profile_complete"] is False
    assert _create_drive(owner).status_code == 409

    org.description = "We make sparkles."
    await org.save()
    assert _create_drive(owner).status_code == 201


# ── Authenticator secrets are encrypted at rest ──
def test_totp_secret_is_encrypted_and_round_trips(monkeypatch):
    from app.services import auth_service

    stored = auth_service.encrypt_totp_secret("JBSWY3DPEHPK3PXP")
    assert "JBSWY3DPEHPK3PXP" not in stored and stored.startswith("enc:v1:")
    assert auth_service.decrypt_totp_secret(stored) == "JBSWY3DPEHPK3PXP"

    # A different key cannot read it, and fails closed rather than raising.
    monkeypatch.setattr(auth_service.get_settings(), "TOTP_ENCRYPTION_KEY", "another-key")
    assert auth_service.decrypt_totp_secret(stored) is None


async def test_a_blank_domain_tag_does_not_complete_the_profile(org, owner):
    headers = {"Authorization": f"Bearer {issue_token(owner)}"}
    blank = TestClient(app).patch("/api/auth/me", headers=headers, json={"domain_tags": ["  "]})
    assert blank.status_code == 422
    org.domain_tags = [""]  # stored before the check existed
    await org.save()
    assert org.profile_complete is False
    assert _create_drive(owner).status_code == 409
