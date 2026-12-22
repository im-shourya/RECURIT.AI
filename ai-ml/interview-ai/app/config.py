"""Settings for the interview AI service, read from the environment or `.env`."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Fails closed: only "development" or "test" allow calls without a key.
    ENVIRONMENT: str = "production"
    LOG_LEVEL: str = "INFO"

    # Callers (the RECRUIT.AI backend) send this in X-Api-Key. Unset, every
    # /v1 call is refused unless ENVIRONMENT is development or test.
    INTERVIEW_AI_API_KEY: str = ""

    # Text: Gemini first, Groq as fallback. Neither set = every call returns null.
    GEMINI_API_KEY: str = ""
    # Our own model (Metron): any OpenAI-compatible server (Modal, Ollama, llama.cpp), as
    # "https://host/v1". When set it is tried first; Gemini and Groq are the fallback.
    LLM_BASE_URL: str = ""
    LLM_MODEL: str = "metron:1.0"
    LLM_API_KEY: str = ""
    LLM_TIMEOUT: float = 28
    GEMINI_MODEL: str = "gemini-2.5-flash"
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-20b"

    # Voice: Gemini speaks, Whisper on Groq listens.
    GEMINI_TTS_MODEL: str = "gemini-2.5-flash-preview-tts"
    GEMINI_TTS_VOICE: str = "Kore"
    GROQ_STT_MODEL: str = "whisper-large-v3-turbo"

    # Self-hosted voice (faster-whisper + Kokoro), tried first when enabled.
    # Needs requirements-voice.txt and ~800MB RAM.
    LOCAL_VOICE: bool = False
    LOCAL_STT_MODEL: str = "base"
    LOCAL_TTS_VOICE: str = "af_heart"
    VOICE_MODEL_DIR: str = "~/.cache/recruit-voice"

    # Coding workspace: one E2B sandbox per build phase. Unset = no workspace.
    E2B_API_KEY: str = ""
    E2B_TEMPLATE: str = "base"
    # Hard ceiling on a sandbox's life; the backend asks for less and destroys it sooner.
    WORKSPACE_MINUTES: int = 40
    # Sandboxes lose internet access once the challenge is set up, so a
    # candidate cannot use them to attack others or leak the hidden tests.
    WORKSPACE_INTERNET: bool = False
    # Starters' hidden grading tests are not in git (the repo is public). Point
    # this at a private copy laid out as <starter id>/...; unset = challenges/<id>/grade.
    GRADE_DIR: str = ""

    @property
    def open_access(self) -> bool:
        return self.ENVIRONMENT.strip().lower() in ("development", "test")


@lru_cache
def get_settings() -> Settings:
    return Settings()
