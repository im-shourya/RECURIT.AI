"""Resend bounce webhook and transactional cascades."""

import base64
import hashlib
import hmac
import json
import time

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app import db
from app.config import get_settings
from app.main import app
from app.models.documents import (
    Applicant, EmailLogEntry, EmailOutbox, EmailStatus, EmailType,
)
from app.services import cascade

KEY = b"0123456789abcdef"
SECRET = "whsec_" + base64.b64encode(KEY).decode()
EVENT = {"type": "email.bounced", "data": {"email_id": "re_123"}}


def _signed(payload: dict, ts=None, key=KEY):
    body = json.dumps(payload).encode()
    ts = str(ts or int(time.time()))
    sig = base64.b64encode(hmac.new(key, f"m1.{ts}.".encode() + body, hashlib.sha256).digest()).decode()
    return body, {"svix-id": "m1", "svix-timestamp": ts, "svix-signature": f"v1,{sig}"}


async def _post(body, headers):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        return await c.post("/api/webhooks/resend", content=body, headers=headers)


@pytest.fixture
def secret(monkeypatch):
    monkeypatch.setattr(get_settings(), "RESEND_WEBHOOK_SECRET", SECRET)


@pytest_asyncio.fixture
async def sent(applicant):
    row = EmailOutbox(
        to_email=applicant.email, subject="s", html="", status=EmailStatus.SENT,
        provider_message_id="re_123", org_id=applicant.org_id,
    )
    await row.insert()
    applicant.email_logs.append(
        EmailLogEntry(type=EmailType.APPLIED, outbox_id=row.id, status=EmailStatus.SENT)
    )
    await applicant.save()
    return row


async def test_bounce_marks_outbox_and_applicant_log(secret, sent, applicant, caplog):
    body, headers = _signed(EVENT)
    with caplog.at_level("WARNING"):
        r = await _post(body, headers)
    assert r.status_code == 204
    assert (await EmailOutbox.get(sent.id)).status == EmailStatus.BOUNCED
    assert (await Applicant.get(applicant.id)).email_logs[0].status == EmailStatus.BOUNCED
    assert any(rec.levelname == "WARNING" for rec in caplog.records)


async def test_unsigned_or_wrongly_signed_rejected(secret, sent):
    body, _ = _signed(EVENT)
    assert (await _post(body, {})).status_code == 401
    body, headers = _signed(EVENT, key=b"other-key-12345x")
    assert (await _post(body, headers)).status_code == 401
    body, headers = _signed(EVENT, ts=1)
    assert (await _post(body, headers)).status_code == 401
    assert (await EmailOutbox.get(sent.id)).status == EmailStatus.SENT


async def test_unconfigured_secret_rejects(db, monkeypatch):
    # Explicit, so a real secret in backend/.env does not change the outcome.
    monkeypatch.setattr(get_settings(), "RESEND_WEBHOOK_SECRET", "")
    body, headers = _signed(EVENT)
    assert (await _post(body, headers)).status_code == 503


async def test_atomic_uses_session_when_supported(monkeypatch):
    calls = []

    class Tx:
        async def __aenter__(self):
            calls.append("begin")

        async def __aexit__(self, *a):
            calls.append("end")

    class Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        def start_transaction(self):  # Motor: sync, returns an async context
            return Tx()

    class Client:
        async def start_session(self):
            return Session()

    monkeypatch.setattr(db, "transactions_supported", True)
    monkeypatch.setattr(db, "_client", Client())
    async with cascade._atomic() as s:
        assert s is not None
    assert calls == ["begin", "end"]
