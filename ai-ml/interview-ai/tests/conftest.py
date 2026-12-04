"""Tests never call a real model provider or need a key."""

import os
import sys
from pathlib import Path

os.environ.setdefault("ENVIRONMENT", "test")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest  # noqa: E402

from app import llm, local_voice  # noqa: E402


@pytest.fixture(autouse=True)
def no_real_llm(monkeypatch):
    monkeypatch.setattr(llm, "_providers", lambda: iter(()))
    monkeypatch.setattr(local_voice, "enabled", lambda: False)
