# 1. Keep AI out of the backend

**Status:** accepted, 5 December 2026 ([#209](https://github.com/im-shourya/RECURIT.AI/pull/209))

## Context

The interview AI ran inside the main API. The API carried model keys and large
AI packages, and any AI change meant redeploying everything.

## Decision

We keep all AI code in separate services under `ai-ml/`. The backend calls them
over HTTPS and must keep working when they are down.

## Consequences

- **Good:** an AI failure can't take down sign-in or applications, and only the
  AI services hold model keys.
- **Bad:** there are more services to run, and free ones take about a minute to wake.
- **To do each time:** every AI feature needs a fallback that works without AI.
