"""Rate-limit bucket: per X-Client-Id only when the API key is valid, else per IP."""
from starlette.requests import Request

from app.utils.rate_limiter import rate_limit_key


def _req(headers):
    scope = {"type": "http", "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()],
             "client": ("1.2.3.4", 1)}
    return Request(scope)


def test_users_get_separate_buckets_with_valid_key(monkeypatch):
    monkeypatch.setenv("GITANALYSER_API_KEY", "s3cret")
    a = rate_limit_key(_req({"X-Api-Key": "s3cret", "X-Client-Id": "u1"}))
    b = rate_limit_key(_req({"X-Api-Key": "s3cret", "X-Client-Id": "u2"}))
    assert a != b


def test_client_id_ignored_without_valid_key(monkeypatch):
    monkeypatch.setenv("GITANALYSER_API_KEY", "s3cret")
    assert rate_limit_key(_req({"X-Api-Key": "bad", "X-Client-Id": "u1"})) == "1.2.3.4"
    assert rate_limit_key(_req({"X-Client-Id": "u1"})) == "1.2.3.4"
