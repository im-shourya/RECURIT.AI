"""Answer-copying check: word-shingle overlap between two written answers."""

import re

MIN_WORDS = 20   # shorter answers overlap by chance ("I would use a hash map")
THRESHOLD = 0.6  # share of 4-word phrases two answers have in common


def _shingles(text: str) -> set[str]:
    words = re.findall(r"\w+", text.lower())
    return {" ".join(words[i:i + 4]) for i in range(len(words) - 3)} if len(words) >= MIN_WORDS else set()


def most_similar(answer: str, others: list[str]) -> float:
    """Highest overlap (0-1) of `answer` with any of `others`; 0 if too short to judge."""
    a = _shingles(answer)
    best = 0.0
    for other in others:
        b = _shingles(other)
        if a and b:
            best = max(best, len(a & b) / len(a | b))
    return best
