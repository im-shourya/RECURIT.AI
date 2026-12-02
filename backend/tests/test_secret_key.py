"""
The signing key must not reach production as a value published in this
repository, or as something short enough to guess.
"""

import pytest
from pydantic import ValidationError

from app.config import KNOWN_PLACEHOLDER_SECRETS, Settings

STRONG = "a" * 64
REDIS = "redis://redis.internal:6379/0"


@pytest.mark.parametrize("placeholder", sorted(KNOWN_PLACEHOLDER_SECRETS))
def test_production_refuses_a_published_placeholder(placeholder):
    with pytest.raises(ValidationError, match="placeholder"):
        Settings(_env_file=None, ENVIRONMENT="production", SECRET_KEY=placeholder)


def test_production_refuses_a_short_key():
    with pytest.raises(ValidationError, match="at least 32"):
        Settings(_env_file=None, ENVIRONMENT="production", SECRET_KEY="short-but-not-default")


def test_production_accepts_a_strong_key():
    assert Settings(_env_file=None, ENVIRONMENT="production", SECRET_KEY=STRONG, REDIS_URL=REDIS).SECRET_KEY == STRONG


def test_environment_name_is_matched_loosely():
    """A stray capital or space must not switch the check off."""
    with pytest.raises(ValidationError):
        Settings(_env_file=None, ENVIRONMENT=" Production ", SECRET_KEY="short")


def test_the_built_in_default_is_itself_refused():
    """A deployment that forgets the variable entirely must not boot."""
    with pytest.raises(ValidationError):
        Settings(_env_file=None, ENVIRONMENT="production")


@pytest.mark.parametrize("redis_url", ["", "redis://localhost:6379/0"])
def test_production_refuses_to_start_without_redis(redis_url):
    """Per-process rate limits would multiply by the worker count (#122)."""
    with pytest.raises(ValidationError, match="REDIS_URL"):
        Settings(_env_file=None, ENVIRONMENT="production", SECRET_KEY=STRONG, REDIS_URL=redis_url)


def test_development_keeps_working_with_the_default():
    """Local setup should need no secret at all."""
    assert Settings(_env_file=None, ENVIRONMENT="development").SECRET_KEY


def test_production_never_emails_localhost_links():
    """An unset FRONTEND_URL falls back to the public APP_URL."""
    s = Settings(_env_file=None, ENVIRONMENT="production", SECRET_KEY=STRONG, REDIS_URL=REDIS,
                 FRONTEND_URL="http://localhost:3000", APP_URL="https://example.com/")
    assert s.FRONTEND_URL == "https://example.com"


def test_production_keeps_an_explicit_public_frontend_url():
    s = Settings(_env_file=None, ENVIRONMENT="production", SECRET_KEY=STRONG, REDIS_URL=REDIS,
                 FRONTEND_URL="https://app.example.com", APP_URL="https://example.com")
    assert s.FRONTEND_URL == "https://app.example.com"


def test_production_refuses_a_local_app_url():
    with pytest.raises(ValidationError, match="APP_URL"):
        Settings(_env_file=None, ENVIRONMENT="production", SECRET_KEY=STRONG, REDIS_URL=REDIS,
                 APP_URL="http://127.0.0.1:3000")


def test_development_keeps_localhost():
    assert "localhost" in Settings(_env_file=None).FRONTEND_URL
