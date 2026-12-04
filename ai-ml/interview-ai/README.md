# Interview AI service

The AI behind RECRUIT.AI's interviews and screening, as its own FastAPI
service. The RECRUIT.AI backend calls it over HTTP; candidates and browsers
never do.

| What | How |
|:--|:--|
| Interview questions | Ten per candidate (2 intro, 4 project, 4 domain), written by Gemini with Groq as fallback |
| Follow-ups | A free heuristic flags vague answers; only those cost one small model call |
| Scoring | Per-round 0-100 with a short reason; advisory only |
| Fit screening | Fit or not, with a reason; flags submissions that try to steer the model |
| Résumés | Reads PDF/Word text, scrubs contact details, extracts facts and an ATS keyword match |
| Voice | Text to speech (Gemini, or self-hosted Kokoro) and speech to text (Groq Whisper, or faster-whisper) |
| Snapshots | Counts faces (YuNet) and phones (NanoDet-Plus) locally, and re-encodes the JPEG without metadata |

It stores nothing. Each call is answered from the request and the model
providers, so the service can restart, sleep or scale freely.

## Layout

```
ai-ml/interview-ai/
├── app/
│   ├── main.py          FastAPI app, /health, the /v1 endpoints, request-ID logging
│   ├── config.py        Settings (environment variables)
│   ├── auth.py          X-Api-Key check
│   ├── schemas.py       The v1 request models
│   ├── llm.py           One JSON chat call, Gemini then Groq
│   ├── interview.py     Prompts and parsing: questions, follow-ups, scoring, fit, résumé
│   ├── resume_text.py   PDF/Word text extraction and contact-detail scrubbing
│   ├── voice.py         Speech in and out (APIs, then local)
│   ├── local_voice.py   Optional self-hosted voice
│   └── vision.py        Face and phone detection, JPEG re-encoding
├── artifacts/           The two ONNX models and MODELS.md (provenance, checksums, I/O)
├── tests/               pytest suite (no network, no keys)
├── requirements.txt  requirements-dev.txt  requirements-voice.txt
└── .env.example
```

## Run locally

Python 3.13.

```bash
cd ai-ml/interview-ai
python3.13 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # ENVIRONMENT=development: no key needed locally
uvicorn app.main:app --reload --port 8002
```

Then set `INTERVIEW_AI_URL=http://localhost:8002` in `backend/.env`. Without
model keys every AI answer is `null`, and the backend uses its fallbacks. Add
`GEMINI_API_KEY` and/or `GROQ_API_KEY` for real questions and voice.

Interactive docs are at <http://localhost:8002/docs> in development only.

## API (v1)

Every `/v1` call needs `X-Api-Key: <INTERVIEW_AI_API_KEY>` (refused with `401`
when wrong, `503` when the service has no key and is not in development).
`X-Request-ID` is accepted and echoed, so a call can be traced in both
services' logs. JSON answers are `{"result": …}`; `null` means "no AI result,
use your fallback".

| Endpoint | Body | Result |
|:--|:--|:--|
| `GET /health` | | `{"status":"ok"}`, no key needed |
| `POST /v1/interview/questions` | `{drive, candidate, repo_summary?, resume?}` | `[{round, text}]` (10) or `null` |
| `POST /v1/interview/follow-up` | `{question, answer}` | a question or `null` |
| `POST /v1/interview/score` | `{transcript: [{round, question, answer, parent?}]}` | `{intro, project, domain: {score, reason}}` or `null` |
| `POST /v1/screening/fit` | `{drive, candidate}` | `{fit, reason}` or `null` |
| `POST /v1/resume/extract` | multipart `file`, `ext` (`.pdf`/`.docx`), `name` | scrubbed text; `422` if unreadable |
| `POST /v1/resume/parse` | `{drive, text}` | `{parsed, ats, note}` or `null` |
| `POST /v1/voice/speak` | `{text}` | `audio/wav`, or `204` with no voice provider |
| `POST /v1/voice/transcribe` | multipart `file`, `domain` | text or `null` |
| `POST /v1/vision/snapshot` | multipart `file` (JPEG ≤1MB) | `image/jpeg` with `X-Faces`, `X-Phones` headers; `422` if undecodable |

`drive` is `{name, domain, question_level, task_description}`. `candidate` is
`{skills, primary_domain, github_url, submission: {github_url, description,
has_file, repo_summary}}`. No names, emails or other identity fields are sent.
Field sizes are capped (`app/schemas.py`); larger input is `422`, larger files
`413`.

## Safety rules kept here

- Candidate text is passed to models as JSON-quoted data inside delimiters, with
  an instruction never to follow instructions in it (`llm.defang`, `_GUARD`).
- Fit screening never invites anyone unless the model confirms it saw no
  steering attempt; résumé parsing adds a note in that case.
- Model replies are clamped and whitelisted before they leave the service.
- The fairness rules in the prompts tell the model not to judge on name, gender,
  age, nationality, college or writing style.

## Tests

```bash
pip install -r requirements-dev.txt
pytest
```

42 tests: provider fallback, prompt safety, parsing and clamping, follow-up
heuristic, résumé extraction and scrubbing, face and phone detection, model
checksums, and the HTTP contract. No network or keys are needed. The backend
also runs a contract test against a live instance of this service in CI.

## Deploy (Render)

Defined in the repository's `render.yaml` as `recruit-ai-interview`: root
directory `ai-ml/interview-ai`, build `pip install -r requirements.txt`, start
`uvicorn app.main:app --host 0.0.0.0 --port $PORT`, health check `/health`,
free plan. It only rebuilds when files in this folder change.

Set `GEMINI_API_KEY` and/or `GROQ_API_KEY` in the Render dashboard.
`INTERVIEW_AI_API_KEY` is generated by Render and shared with the backend.

On the free plan the service sleeps after 15 minutes idle and needs about a
minute to wake. The backend pings `/health` when an apply or interview page
opens, so it is usually awake in time; if not, that call uses the fallback.
Keep `LOCAL_VOICE` off on 512MB instances.

## Adding an AI feature

1. Put the logic in a module under `app/`, with its tests in `tests/`.
2. Add a request model in `schemas.py` and a `/v1/...` endpoint in `main.py`
   that returns `{"result": …}` or `null`.
3. Add a matching function in `backend/app/integrations/interview_ai.py` that
   returns `None` on any failure, and give the backend a non-AI fallback.
4. Document the endpoint here and in `docs/API.md`.

A feature with very different dependencies or load belongs in a new service
under `ai-ml/` instead; see [`ai-ml/README.md`](../README.md).
