"""
Tests for the platform hardening work: Redis-backed rate limits, optional
error tracking, and the duplicate-application race.
"""

import pytest

from app.config import get_settings
from app.error_tracking import _scrub, configure_error_tracking
from app.models.documents import Applicant
from app.services import rate_limit

settings = get_settings()


@pytest.fixture(autouse=True)
def _reset():
    rate_limit.reset()
    yield
    rate_limit.reset()


# ──────────────────────────────────────────────
# Rate limiting: Redis with a safe fallback
# ──────────────────────────────────────────────
def test_falls_back_to_memory_when_redis_is_unreachable(monkeypatch):
    """
    A limiter that cannot reach its store must degrade, not fail closed — it
    sits in front of sign-in, so failing closed would lock everyone out.
    """
    monkeypatch.setattr(settings, "REDIS_URL", "redis://127.0.0.1:1/0")
    rate_limit.reset()

    assert rate_limit._redis() is None
    allowed, _ = rate_limit._check("probe:1.1.1.1", limit=2, window_seconds=60)
    assert allowed is True


def test_redis_probe_is_not_repeated_per_request(monkeypatch):
    """
    An unreachable Redis must be probed once, not on every request — a
    one-second connect timeout on each call would be worse than no limiter.
    """
    monkeypatch.setattr(settings, "REDIS_URL", "redis://127.0.0.1:1/0")
    rate_limit.reset()

    probes = []
    monkeypatch.setattr("redis.Redis.from_url", lambda *a, **k: probes.append(1) or 1 / 0)

    rate_limit._redis()
    rate_limit._redis()
    assert len(probes) == 1, "failure must be cached for the cooldown"


def test_redis_is_probed_again_after_the_cooldown(monkeypatch):
    """A Redis outage must not pin a worker to process memory forever."""
    monkeypatch.setattr(settings, "REDIS_URL", "redis://127.0.0.1:1/0")
    rate_limit.reset()
    probes = []
    monkeypatch.setattr("redis.Redis.from_url", lambda *a, **k: probes.append(1) or 1 / 0)

    rate_limit._redis()
    rate_limit._redis_retry_at = 0.0  # the cooldown has passed
    rate_limit._redis()
    assert len(probes) == 2


def test_no_redis_url_means_no_probe(monkeypatch):
    monkeypatch.setattr(settings, "REDIS_URL", "")
    rate_limit.reset()
    assert rate_limit._redis() is None


class _FakePipeline:
    def __init__(self, store, key):
        self.store, self.key, self.ops = store, key, []

    def incr(self, key):
        self.ops.append(("incr", key))

    def ttl(self, key):
        self.ops.append(("ttl", key))

    def execute(self):
        self.store[self.key] = self.store.get(self.key, 0) + 1
        return [self.store[self.key], self.store.get(f"{self.key}:ttl", -1)]


class _FakeRedis:
    def __init__(self):
        self.store = {}

    def pipeline(self):
        return _FakePipeline(self.store, "ratelimit:k")

    def expire(self, key, seconds):
        self.store[f"{key}:ttl"] = seconds


def test_redis_backend_counts_and_blocks():
    client = _FakeRedis()
    results = [
        rate_limit._check_redis(client, "k", limit=3, window_seconds=60)[0]
        for _ in range(5)
    ]
    assert results[:3] == [True, True, True]
    assert results[3:] == [False, False]


def test_redis_backend_sets_a_ttl_on_first_use():
    """
    Without an expiry the key would never reset and that caller would be
    blocked permanently.
    """
    client = _FakeRedis()
    rate_limit._check_redis(client, "k", limit=1, window_seconds=45)
    assert client.store.get("ratelimit:k:ttl") == 45


# ──────────────────────────────────────────────
# Error tracking
# ──────────────────────────────────────────────
def test_error_tracking_is_off_without_a_dsn(monkeypatch):
    """Local development and CI must need no account and no network."""
    monkeypatch.setattr(settings, "SENTRY_DSN", "")
    assert configure_error_tracking() is False


def test_scrub_redacts_credential_headers():
    event = _scrub(
        {"request": {"headers": {"Authorization": "Bearer abc", "Accept": "*/*"}}}, None
    )
    assert event["request"]["headers"]["Authorization"] == "[redacted]"
    assert event["request"]["headers"]["Accept"] == "*/*", "harmless headers stay"


def test_scrub_drops_the_request_body_entirely():
    """Bodies carry passwords and reset tokens; none of it should leave."""
    event = _scrub({"request": {"data": {"password": "hunter2"}}}, None)
    assert "data" not in event["request"]


def test_scrub_redacts_sensitive_extra_context():
    event = _scrub({"extra": {"reset_token": "abc", "applicant_id": "123"}}, None)
    assert event["extra"]["reset_token"] == "[redacted]"
    assert event["extra"]["applicant_id"] == "123", "non-sensitive context is kept"


def test_scrub_tolerates_a_bare_event():
    _scrub({}, None)


# ──────────────────────────────────────────────
# Duplicate applications
# ──────────────────────────────────────────────
def test_applicant_has_a_uniqueness_index():
    """
    The handler's pre-check is a read before a write, so two concurrent
    requests could both pass it. Only the database closes that window — a
    unique index here, where it used to be a table constraint.
    """
    declared = [
        index.document for index in Applicant.Settings.indexes
        if hasattr(index, "document")
    ]
    assert any(
        d.get("name") == "uq_applicant_drive_email" and d.get("unique")
        for d in declared
    )


def test_uniqueness_is_scoped_per_drive():
    """The same person must still be able to apply to a different drive."""
    index = next(
        i.document for i in Applicant.Settings.indexes
        if getattr(i, "document", {}).get("name") == "uq_applicant_drive_email"
    )
    assert set(index["key"]) == {"drive_id", "email"}


def test_apply_handles_the_duplicate_key_error():
    """
    Losing the race must read the same to the caller as applying twice, so a
    double-click is not reported as a server error.
    """
    import inspect
    from app.routers import applicants

    source = inspect.getsource(applicants.submit_application)
    assert "DuplicateKeyError" in source
    assert "already applied" in source


# ──────────────────────────────────────────────
# API docs
# ──────────────────────────────────────────────
def test_api_docs_are_not_served_in_production():
    from app.main import docs_urls

    assert docs_urls(production=True) == {
        "docs_url": None, "redoc_url": None, "openapi_url": None,
    }


def test_api_docs_stay_available_in_development():
    from app.main import docs_urls

    urls = docs_urls(production=False)
    assert urls["docs_url"] == "/docs" and urls["openapi_url"] == "/openapi.json"
