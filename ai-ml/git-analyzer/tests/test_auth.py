"""API key check and URL host validation."""
import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_rejects_missing_or_wrong_key(monkeypatch):
    monkeypatch.setenv("GITANALYSER_API_KEY", "s3cret")
    body = {"repo_url": "https://github.com/a/b"}
    assert client.post("/api/analyze-repo", json=body).status_code == 401
    assert client.post("/api/analyze-repo", json=body, headers={"X-Api-Key": "nope"}).status_code == 401


@pytest.mark.parametrize("env", ["production", "staging", ""])
def test_no_key_fails_closed_unless_dev_or_test(monkeypatch, env):
    monkeypatch.delenv("GITANALYSER_API_KEY", raising=False)
    monkeypatch.setenv("ENVIRONMENT", env)
    r = client.post("/api/analyze-repo", json={"repo_url": "https://github.com/a/b"})
    assert r.status_code == 503


def test_stored_data_routes_require_key(monkeypatch):
    monkeypatch.setenv("GITANALYSER_API_KEY", "s3cret")
    for path in ("/api/status/x", "/api/analysis/x", "/api/code-quality/x"):
        assert client.get(path).status_code == 401


def test_non_github_host_rejected(monkeypatch):
    monkeypatch.setenv("GITANALYSER_API_KEY", "s3cret")
    r = client.post(
        "/api/analyze-repo",
        json={"repo_url": "https://evil.com/github.com/a/b"},
        headers={"X-Api-Key": "s3cret"},
    )
    assert r.status_code == 400


def test_ask_question_length_cap(monkeypatch):
    monkeypatch.setenv("GITANALYSER_API_KEY", "s3cret")
    r = client.post(
        "/api/ask",
        json={"repo_id": "x", "question": "q" * 1001},
        headers={"X-Api-Key": "s3cret"},
    )
    assert r.status_code == 422
