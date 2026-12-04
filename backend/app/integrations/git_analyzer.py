"""
Client for the git-analyzer service (ai-ml/git-analyzer). Never raises: callers get
None / "pending" / "failed" and fall back to screening without repo insight.
Off when GIT_ANALYZER_API_KEY is empty.
"""
import json
import logging

import httpx

from app.config import get_settings
from app.integrations import request_id_header

log = logging.getLogger(__name__)
settings = get_settings()


def enabled() -> bool:
    return bool(settings.GIT_ANALYZER_API_KEY)


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(
        base_url=settings.GIT_ANALYZER_URL.rstrip("/"),
        headers={"X-Api-Key": settings.GIT_ANALYZER_API_KEY, **request_id_header()},
        timeout=10,
    )


async def start(github_url: str) -> str | None:
    """Queue an analysis; returns the service's repo_id."""
    if not enabled():
        return None
    try:
        async with _client() as c:
            r = await c.post("/api/analyze-repo", json={"repo_url": github_url})
        r.raise_for_status()
        return r.json().get("repo_id") or None
    except Exception as exc:
        log.warning("repo analysis start failed", extra={"error": type(exc).__name__})
        return None


async def fetch(repo_id: str) -> tuple[str, dict | None]:
    """("done", result) | ("pending", None) | ("failed", None). A lost job (not_found) is failed."""
    try:
        async with _client() as c:
            r = await c.get(f"/api/status/{repo_id}")
            r.raise_for_status()
            status = r.json().get("status")
            if status == "processing":
                return "pending", None
            if status != "completed":
                return "failed", None
            r = await c.get(f"/api/analysis/{repo_id}")
            r.raise_for_status()
            return "done", r.json()
    except Exception as exc:
        log.warning("repo analysis fetch failed", extra={"error": type(exc).__name__})
        return "pending", None  # transient; the 30-minute deadline bounds it


def _cut(text, n: int) -> str:
    return " ".join(str(text or "").split())[:n]


def summarise(result: dict) -> tuple[str, dict]:
    """Template summary (<=800 chars) and compact data (<=4KB). No LLM."""
    stack = result.get("tech_stack") or []
    langs = [t["name"] for t in stack if t.get("category") == "language"][:4]
    tech = [t["name"] for t in stack if t.get("category") != "language"][:6]
    paths = [f.get("path", "") for f in result.get("key_files") or []]
    all_paths = [p.lower() for p in paths]
    has_tests = any("test" in p for p in all_paths)
    has_ci = any(".github/workflows" in p or "ci" in p.split("/")[-1] for p in all_paths)
    readme = "README present" if any("readme" in p for p in all_paths) else "no README seen"
    steps = len(result.get("setup_steps") or [])
    modules = [c.get("name", "") for c in result.get("components") or []][:5]
    lines = [
        f"Languages: {', '.join(langs) or 'unknown'}." + (f" Also: {', '.join(tech)}." if tech else ""),
        f"Builds: {_cut(result.get('purpose') or result.get('summary'), 220) or 'unclear'}",
        f"Tests: {'yes' if has_tests else 'none seen'}. CI: {'yes' if has_ci else 'none seen'}. "
        f"{readme}, {steps} setup steps.",
        f"Key modules: {', '.join(modules) or 'none identified'}.",
        f"Analysed: {_cut(result.get('analyzed_at'), 10) or 'unknown'}.",
    ]
    summary = "\n".join(lines)[:800]
    data = {
        "purpose": _cut(result.get("purpose"), 300),
        "architecture_pattern": _cut(result.get("architecture_pattern"), 100),
        "tech_stack": [{"name": _cut(t.get("name"), 40), "category": _cut(t.get("category"), 20)} for t in stack[:12]],
        "components": [{"name": _cut(c.get("name"), 40), "purpose": _cut(c.get("purpose"), 100)}
                       for c in (result.get("components") or [])[:8]],
        "key_files": [_cut(p, 80) for p in paths[:10]],
        "risky_areas": [_cut(a, 100) for a in (result.get("risky_areas") or [])[:5]],
    }
    assert len(json.dumps(data)) <= 4096  # bounds above keep it ~3KB worst case
    return summary, data
