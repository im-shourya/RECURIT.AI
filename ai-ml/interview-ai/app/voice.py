"""
Interview voice: the server speaks questions and transcribes answers.

Order: the self-hosted module when LOCAL_VOICE is on (local_voice.py), then
Gemini TTS / Whisper on Groq. Both return None when everything fails; the page
then shows the text only, or asks the candidate to type.
"""

import base64
import io
import logging
import wave

import httpx
from anyio import CapacityLimiter, to_thread

from app.config import get_settings
from app import local_voice

log = logging.getLogger("recruit.voice")

# Local models are CPU-heavy: one job at a time, so voice cannot starve the API.
_local_slot = CapacityLimiter(1)

GEMINI_TTS_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
GROQ_STT_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
TTS_SAMPLE_RATE = 24_000  # Gemini returns 16-bit mono PCM at 24kHz
TIMEOUT_SECONDS = 30


def wav(pcm: bytes, rate: int = TTS_SAMPLE_RATE) -> bytes:
    """16-bit mono PCM wrapped as a WAV file."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()


async def speak(text: str) -> bytes | None:
    """WAV audio of `text`, or None."""
    if local_voice.enabled() and text.strip():
        audio = await to_thread.run_sync(local_voice.speak, text, limiter=_local_slot)
        if audio:
            return audio
    s = get_settings()
    if not s.GEMINI_API_KEY or not text.strip():
        return None
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
            resp = await client.post(
                GEMINI_TTS_URL.format(model=s.GEMINI_TTS_MODEL),
                headers={"x-goog-api-key": s.GEMINI_API_KEY},
                json={
                    "contents": [{"parts": [{"text": text[:600]}]}],
                    "generationConfig": {
                        "responseModalities": ["AUDIO"],
                        "speechConfig": {
                            "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": s.GEMINI_TTS_VOICE}}
                        },
                    },
                },
            )
        resp.raise_for_status()
        data = resp.json()["candidates"][0]["content"]["parts"][0]["inlineData"]["data"]
        return wav(base64.b64decode(data))
    except Exception as exc:
        log.warning("tts failed", extra={"error": str(exc)[:200]})
        return None


# Whisper spells technical words better when told to expect them
# ("fast API and a skew light" -> "FastAPI and SQLite").
TECH_VOCABULARY = (
    "Technical interview. API, REST, GraphQL, FastAPI, Django, Flask, Python, JavaScript, "
    "TypeScript, React, Next.js, Node.js, SQL, SQLite, PostgreSQL, MySQL, MongoDB, Redis, "
    "Docker, Kubernetes, AWS, CI/CD, Git, GitHub, OAuth, JWT, WebSocket, async."
)


def stt_hint(domain: str = "") -> str:
    """Prompt for Whisper: the drive's domain first, then common terms."""
    return (f"Domain: {domain[:120]}. " if domain else "") + TECH_VOCABULARY


def _spoken_text(result: dict) -> str:
    """Only the segments that are really speech: room noise comes back as confident-looking
    words (often the vocabulary hint), but with a high no-speech score or a very low log-probability."""
    segments = result.get("segments")
    if not isinstance(segments, list):
        return str(result.get("text", "")).strip()
    kept = [str(g.get("text", "")) for g in segments
            if g.get("no_speech_prob", 0) <= 0.6 and g.get("avg_logprob", 0) >= -1.2]
    return " ".join("".join(kept).split())


async def transcribe(audio: bytes, filename: str, hint: str = "") -> str | None:
    """Text of one spoken answer, or None. `hint` lists words to expect."""
    hint = hint or stt_hint()
    if local_voice.enabled() and audio:
        text = await to_thread.run_sync(local_voice.transcribe, audio, hint, limiter=_local_slot)
        if text is not None:
            return text
    s = get_settings()
    if not s.GROQ_API_KEY or not audio:
        return None
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
            resp = await client.post(
                GROQ_STT_URL,
                headers={"Authorization": f"Bearer {s.GROQ_API_KEY}"},
                data={"model": s.GROQ_STT_MODEL, "response_format": "verbose_json", "temperature": "0",
                      "prompt": hint},
                files={"file": (filename, audio)},
            )
        resp.raise_for_status()
        return _spoken_text(resp.json())
    except Exception as exc:
        log.warning("stt failed", extra={"error": str(exc)[:200]})
        return None
