"""
Self-hosted interview voice: faster-whisper (speech to text) and Kokoro
(text to speech), on this server's CPU. No API key, no per-call cost, and
candidate audio never leaves the server.

Enabled with LOCAL_VOICE=true and requirements-voice.txt. Models load on first
use and stay in memory. Both functions are blocking: call them in a thread.
Every failure returns None so the caller can fall back to the API voice.
"""

import hashlib
import io
import logging
import threading
import time
from pathlib import Path

import httpx

from app.config import get_settings

log = logging.getLogger("recruit.local_voice")

_RELEASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
# Pinned: a changed or tampered download is refused, not loaded.
KOKORO_FILES = {
    "kokoro-v1.0.int8.onnx": "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}

_lock = threading.Lock()
_models: dict = {}
# A model that failed to load is retried only after RETRY_SECONDS, not on every request.
RETRY_SECONDS = 600
_broken: dict[str, float] = {}


def _failed_recently(name: str) -> bool:
    return name in _broken and time.monotonic() - _broken[name] < RETRY_SECONDS


def _dir() -> Path:
    path = Path(get_settings().VOICE_MODEL_DIR).expanduser()
    path.mkdir(parents=True, exist_ok=True)
    return path


def _load(name: str):
    if name in _models or _failed_recently(name):
        return _models.get(name)
    with _lock:
        if name in _models or _failed_recently(name):
            return _models.get(name)
        try:
            if name == "stt":
                from faster_whisper import WhisperModel

                _models[name] = WhisperModel(
                    get_settings().LOCAL_STT_MODEL, device="cpu", compute_type="int8",
                    download_root=str(_dir() / "whisper"),
                )
            else:
                from kokoro_onnx import Kokoro

                for filename, sha256 in KOKORO_FILES.items():
                    target = _dir() / filename
                    if not target.exists():
                        partial = target.with_suffix(".part")
                        digest = hashlib.sha256()
                        with httpx.stream("GET", _RELEASE + filename, follow_redirects=True, timeout=600) as r:
                            r.raise_for_status()
                            with open(partial, "wb") as f:
                                for chunk in r.iter_bytes():
                                    digest.update(chunk)
                                    f.write(chunk)
                        if digest.hexdigest() != sha256:
                            partial.unlink(missing_ok=True)
                            raise RuntimeError(f"{filename} failed its checksum")
                        partial.rename(target)  # never leave a half file behind
                _models[name] = Kokoro(
                    str(_dir() / "kokoro-v1.0.int8.onnx"), str(_dir() / "voices-v1.0.bin")
                )
        except Exception as exc:
            log.error("local voice model failed to load", extra={"model": name, "error": str(exc)[:200]})
            _broken[name] = time.monotonic()
            return None
    return _models[name]


def enabled() -> bool:
    return get_settings().LOCAL_VOICE


def speak(text: str) -> bytes | None:
    """WAV audio of `text`, or None."""
    kokoro = _load("tts")
    if kokoro is None:
        return None
    try:
        import numpy as np

        samples, rate = kokoro.create(text[:600], voice=get_settings().LOCAL_TTS_VOICE, speed=1.0, lang="en-us")
        from app.services.voice import wav

        pcm = (np.clip(samples, -1, 1) * 32767).astype(np.int16).tobytes()
        return wav(pcm, rate)
    except Exception as exc:
        log.warning("local tts failed", extra={"error": str(exc)[:200]})
        return None


def transcribe(audio: bytes, hint: str = "") -> str | None:
    """Text of one spoken answer, or None."""
    model = _load("stt")
    if model is None:
        return None
    try:
        # vad_filter drops silence, which is where Whisper invents words.
        segments, _ = model.transcribe(
            io.BytesIO(audio), beam_size=1, vad_filter=True, initial_prompt=hint or None
        )
        return " ".join(s.text.strip() for s in segments).strip()
    except Exception as exc:
        log.warning("local stt failed", extra={"error": str(exc)[:200]})
        return None
