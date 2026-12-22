# Interview AI service

The AI behind RECRUIT.AI's interviews and screening, as its own FastAPI
service. The RECRUIT.AI backend calls it over HTTP; candidates and browsers
never do.

| What | How |
|:--|:--|
| Interview questions | Ten per candidate (2 intro, 4 project, 4 domain), written by Metron when it is set up, otherwise Gemini with Groq as fallback |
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
│   ├── llm.py           One JSON chat call: Metron if set, then Gemini, then Groq
│   ├── interview.py     Prompts and parsing: questions, follow-ups, scoring, fit, résumé
│   ├── resume_text.py   PDF/Word text extraction and contact-detail scrubbing
│   ├── voice.py         Speech in and out (APIs, then local)
│   ├── local_voice.py   Optional self-hosted voice
│   ├── vision.py        Face and phone detection, JPEG re-encoding
│   └── workspace.py     Coding workspace: one E2B sandbox per interview build phase
├── artifacts/           The two ONNX models and MODELS.md (provenance, checksums, I/O)
├── challenges/          Starter coding challenges: repo/, hidden grade/ tests, challenge.json
├── tests/               pytest suite (no network, no keys)
├── Dockerfile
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

### Use our own model

Set `LLM_BASE_URL` (the host's address ending in `/v1`), `LLM_API_KEY` and
`LLM_MODEL` (`metron:1.0`) to try [Metron](../metron/README.md) first. If it
fails or times out after `LLM_TIMEOUT` seconds (28 by default), the call falls
back to Gemini, then Groq.

Interactive docs are at <http://localhost:8002/docs> in development only.

## Run with Docker

From the repository root:

```bash
docker build -t recruit-ai-interview ai-ml/interview-ai
docker run --env-file ai-ml/interview-ai/.env -p 8001:8000 recruit-ai-interview
```

The image leaves out local speech (`requirements-voice.txt`).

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
| `POST /v1/workspace/starters` | `{}` | `[{id, title, summary, stack, minutes}]` |
| `POST /v1/workspace/create` | `{starter_id}` or `{repo_url, ref?}`, `minutes?` | `{sandbox_id, base_sha, statement, port, setup_ok}` or `null` |
| `POST /v1/workspace/files` | `{sandbox_id}` | repo-relative paths |
| `POST /v1/workspace/file/read`, `/file/write` | `{sandbox_id, path, content?}` | text / `true`; `400` for a path outside the repo |
| `POST /v1/workspace/run` | `{sandbox_id, command, timeout?}` | `{stdout, stderr, exit_code}` (≤120 s) |
| `POST /v1/workspace/diff` | `{sandbox_id, base_sha}` | the diff since the baseline commit |
| `POST /v1/workspace/grade` | `{starter_id}` or `{repo_url, ref?, test_cmd}`, plus `diff` | `{ran, applied, passed, total, failed, output}`, from a fresh sandbox |
| `POST /v1/workspace/preview`, `/destroy` | `{sandbox_id, port?}` | public preview URL / `true` |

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
- Candidate code runs only in an E2B sandbox VM, never in this service. No key
  or secret is placed in the sandbox, and it loses internet access once the
  challenge is set up. It lives only a few minutes past the build deadline and
  the backend destroys it sooner. File paths are confined to the repo, command
  output is cut inside the sandbox, and only public `https://github.com/` repos
  are cloned.
- Grading never trusts the candidate's sandbox: their diff (taken against the
  baseline commit, so rewritten history cannot hide changes) is applied to a
  clean copy in a fresh offline sandbox, the challenge's runner files are
  restored, and only then are the hidden tests copied in.
- Starters' hidden tests are **not in git** (this repo is public): keep a
  private copy and point `GRADE_DIR` at it (`<GRADE_DIR>/<starter id>/...`).
  Without them a starter cannot be graded; the recruiter still sees the diff.

## Tests

```bash
pip install -r requirements-dev.txt
pytest
```

42 tests: provider fallback, prompt safety, parsing and clamping, follow-up
heuristic, résumé extraction and scrubbing, face and phone detection, model
checksums, and the HTTP contract. No network or keys are needed. The backend
also runs a contract test against a live instance of this service in CI.
