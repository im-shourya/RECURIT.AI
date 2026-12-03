"""
RECRUIT.AI — Rate Limiting

A fixed-window limiter used as a FastAPI dependency on the endpoints worth
protecting: sign-in (brute force), password reset (mail spam to a known
address), registration and public application submission.

Two backends:

  - Redis when REDIS_URL is reachable, which makes the limit exact and shared
    across every worker and survives a restart
  - process memory otherwise, which is approximate (with N workers the
    effective limit is roughly N times configured) but needs no infrastructure

If Redis is configured but unreachable the limiter falls back to memory
rather than failing closed: a rate limiter that cannot reach its store should
degrade, not take sign-in down with it. The probe is retried after a short
cooldown, so a Redis restart does not leave a worker on memory for good.

In production the fallback is logged at ERROR, at startup and on every failed
probe, because it silently multiplies every limit (sign-in included) by the
worker count. Alert on the "recruit.ratelimit" logger.
"""

from __future__ import annotations

import logging
import threading
import time
from collections import defaultdict

from fastapi import HTTPException, Request, status

from app.config import get_settings

settings = get_settings()

# key -> (window_started_at, count)
_buckets: dict[str, tuple[float, int]] = defaultdict(lambda: (0.0, 0))
_lock = threading.Lock()

# Lazily resolved Redis client. After a failed probe, no new probe runs until
# _redis_retry_at, so an outage costs one connect timeout per cooldown rather
# than one per request.
_redis_client = None
_redis_retry_at = 0.0
REDIS_RETRY_SECONDS = 30

_logged_forwarded = False


def _redis():
    """Return a working Redis client, or None."""
    global _redis_client, _redis_retry_at

    if _redis_client is not None:
        return _redis_client
    if not settings.REDIS_URL or time.monotonic() < _redis_retry_at:
        return None

    try:
        import redis  # imported lazily: optional dependency

        client = redis.Redis.from_url(
            settings.REDIS_URL, socket_connect_timeout=1, socket_timeout=1
        )
        client.ping()
        _redis_client = client
        logging.getLogger("recruit.ratelimit").info("rate limiting backed by Redis")
        return client
    except Exception as exc:
        # Degrade to memory rather than failing closed. A limiter that cannot
        # reach its store must not take authentication down with it.
        logging.getLogger("recruit.ratelimit").log(
            logging.ERROR if settings.is_production else logging.WARNING,
            "Redis unavailable, rate limiting falls back to per-process memory",
            extra={"error": type(exc).__name__},
        )
        _redis_retry_at = time.monotonic() + REDIS_RETRY_SECONDS
        return None


def uses_redis() -> bool:
    """Whether limits are currently shared across workers."""
    return _redis() is not None


def _check_redis(client, key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
    """
    Fixed window via INCR plus an expiry set on first use.

    INCR and EXPIRE go in one pipeline so a crash between them cannot leave a
    key without a TTL, which would otherwise block that caller forever.
    """
    redis_key = f"ratelimit:{key}"
    pipeline = client.pipeline()
    pipeline.incr(redis_key)
    pipeline.ttl(redis_key)
    count, ttl = pipeline.execute()

    if ttl is None or ttl < 0:
        client.expire(redis_key, window_seconds)
        ttl = window_seconds

    return (count <= limit), int(ttl)


def client_identifier(request: Request) -> str:
    """
    Best-effort caller identity for limiting.

    X-Forwarded-For is only honoured when TRUST_PROXY_HEADERS is on. The header
    is trivially forged, so trusting it unconditionally would let a caller
    bypass every limit by varying it; ignoring it behind a real proxy would
    instead lump all users under the proxy's own address. Which is correct
    depends on the deployment, so it is a setting rather than a guess.
    """
    global _logged_forwarded

    if settings.TRUST_PROXY_HEADERS:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            if not _logged_forwarded:
                # Once per process, so TRUSTED_PROXY_HOPS can be checked
                # against what the deployment really sends.
                _logged_forwarded = True
                logging.getLogger("recruit.ratelimit").debug(
                    "first X-Forwarded-For seen", extra={"x_forwarded_for": forwarded}
                )
            # Each of our proxies appended one entry, so the client is
            # TRUSTED_PROXY_HOPS from the right. Entries further left came
            # from the caller and can be forged.
            entries = forwarded.split(",")
            hops = max(1, min(settings.TRUSTED_PROXY_HOPS, len(entries)))
            return entries[-hops].strip()

    return request.client.host if request.client else "unknown"


def _check(key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
    """Return (allowed, seconds_until_reset)."""
    now = time.monotonic()
    with _lock:
        started, count = _buckets[key]

        if now - started >= window_seconds:
            _buckets[key] = (now, 1)
            return True, window_seconds

        if count >= limit:
            return False, int(window_seconds - (now - started)) + 1

        _buckets[key] = (started, count + 1)
        return True, int(window_seconds - (now - started)) + 1


def _used(key: str, window_seconds: int) -> tuple[int, int]:
    """(hits counted against `key` in its window, seconds left), adding none."""
    client = _redis()
    if client is not None:
        try:
            count, ttl = client.pipeline().get(f"ratelimit:{key}").ttl(f"ratelimit:{key}").execute()
            return int(count or 0), max(int(ttl), 1)
        except Exception:
            pass
    started, count = _buckets.get(key, (0.0, 0))
    left = window_seconds - (time.monotonic() - started)
    return (count, int(left) + 1) if left > 0 else (0, 0)


def reset() -> None:
    """Clear all counters. Used by tests."""
    global _redis_client, _redis_retry_at
    with _lock:
        _buckets.clear()
    _redis_client = None
    _redis_retry_at = 0.0


class RateLimit:
    """
    FastAPI dependency factory.

        @router.post("/login", dependencies=[Depends(RateLimit("login", 10, 300))])

    `key_param` limits per path parameter instead of per caller address. The
    candidate-facing routes are keyed on their capability token, because that
    is the unit of abuse: one candidate's token should not be able to hammer
    an endpoint no matter how many addresses they come from, and several
    candidates behind one NAT should not share a bucket. It falls back to the
    address when the parameter is absent — an unknown token still has to be
    limited by something.
    """

    def __init__(
        self,
        name: str,
        limit: int,
        window_seconds: int,
        key_param: str | None = None,
    ):
        self.name = name
        self.limit = limit
        self.window_seconds = window_seconds
        self.key_param = key_param

    def _subject(self, request: Request) -> str:
        if self.key_param:
            value = request.path_params.get(self.key_param)
            if value:
                return f"{self.key_param}:{value}"
        return client_identifier(request)

    def __call__(self, request: Request) -> None:
        self.check(self._subject(request))

    def refuse_if_exhausted(self, subject: str) -> None:
        """
        Raise 429 if `subject` has used its window, without counting a hit.
        Pairs with check() for limits that count only failures.
        """
        if not settings.RATE_LIMIT_ENABLED:
            return
        used, retry_after = _used(f"{self.name}:{subject}", self.window_seconds)
        if used >= self.limit:
            minutes = -(-retry_after // 60)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Too many attempts. Try again in {minutes} "
                f"minute{'' if minutes == 1 else 's'}.",
                headers={"Retry-After": str(retry_after)},
            )

    def fail(self, subject: str) -> None:
        """
        Count one failure against `subject` and restart its window, so a
        subject that reaches the limit stays refused for a full window after
        its last failure. Pairs with refuse_if_exhausted() and clear().
        """
        if not settings.RATE_LIMIT_ENABLED:
            return
        key = f"{self.name}:{subject}"
        client = _redis()
        if client is not None:
            try:
                redis_key = f"ratelimit:{key}"
                client.pipeline().incr(redis_key).expire(redis_key, self.window_seconds).execute()
                return
            except Exception:
                pass
        now = time.monotonic()
        with _lock:
            started, count = _buckets.get(key, (0.0, 0))
            if now - started >= self.window_seconds:
                count = 0
            _buckets[key] = (now, count + 1)

    def clear(self, subject: str) -> None:
        """Forget every failure counted against `subject`."""
        key = f"{self.name}:{subject}"
        client = _redis()
        if client is not None:
            try:
                client.delete(f"ratelimit:{key}")
            except Exception:
                pass
        with _lock:
            _buckets.pop(key, None)

    def check(self, subject: str) -> None:
        """
        Count one hit against `subject`. Called directly by handlers whose
        unit of abuse is only known after parsing the body, such as the email
        a sign-in is attempted against.
        """
        if not settings.RATE_LIMIT_ENABLED:
            return

        key = f"{self.name}:{subject}"

        client = _redis()
        if client is not None:
            try:
                allowed, retry_after = _check_redis(
                    client, key, self.limit, self.window_seconds
                )
            except Exception:
                # A Redis blip must not block a legitimate sign-in.
                allowed, retry_after = _check(key, self.limit, self.window_seconds)
        else:
            allowed, retry_after = _check(key, self.limit, self.window_seconds)

        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please wait and try again.",
                headers={"Retry-After": str(retry_after)},
            )
