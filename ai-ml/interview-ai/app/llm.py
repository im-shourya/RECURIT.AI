"""
One JSON-returning chat call with provider fallback: our own model (Metron) when
LLM_BASE_URL is set, then Gemini, then Groq.

All expose an OpenAI-compatible /chat/completions endpoint, so one plain
httpx call covers them and no SDK is needed. Returns None when every provider
fails; callers must have a non-AI path.
"""

import json
import logging
import re

import httpx

from app.config import get_settings

log = logging.getLogger("recruit.llm")

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
TIMEOUT_SECONDS = 12  # two providers in a row must still fit a page request


OWN = "own"


def _providers():
    s = get_settings()
    if s.LLM_BASE_URL:
        yield OWN, s.LLM_BASE_URL.rstrip("/") + "/chat/completions", s.LLM_API_KEY, s.LLM_MODEL
    if s.GEMINI_API_KEY:
        yield "gemini", GEMINI_URL, s.GEMINI_API_KEY, s.GEMINI_MODEL
    if s.GROQ_API_KEY:
        yield "groq", GROQ_URL, s.GROQ_API_KEY, s.GROQ_MODEL


def defang(text: str, limit: int) -> str:
    """Candidate text is data: trim it and stop it closing our delimiters."""
    return re.sub(r"</?\s*(candidate|context)[^>]*>", "", text or "", flags=re.I)[:limit]


async def chat_json(system: str, user: str, max_tokens: int = 800, fast: bool = False) -> dict | None:
    """fast: the candidate is waiting, so the model skips its long thinking step."""
    for name, url, key, model in _providers():
        own = name == OWN
        try:
            async with httpx.AsyncClient(timeout=get_settings().LLM_TIMEOUT if own else TIMEOUT_SECONDS) as client:
                resp = await client.post(
                    url,
                    headers={"Authorization": f"Bearer {key}"} if key else {},
                    json={
                        "model": model,
                        "messages": [
                            {"role": "system", "content": system},
                            {"role": "user", "content": user},
                        ],
                        "response_format": {"type": "json_object"},
                        "temperature": 0.3,
                        "max_tokens": max_tokens,
                        **({"reasoning_effort": "none"} if own else {"reasoning_effort": "none" if name == "gemini" else "low"} if fast else {}),
                    },
                )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
            data = json.loads(content)
            if isinstance(data, dict):
                return data
        except Exception as exc:  # any provider failure moves on to the next one
            log.warning("llm provider failed", extra={"provider": name, "error": str(exc)[:200]})
    return None
