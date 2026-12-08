# RECRUIT.AI backend

The main API: accounts, organisations and roles, drives, applicants,
interviews, email, file storage, audit, notifications and analytics. FastAPI on
Python 3.13, with MongoDB through Beanie.

It contains **no AI or ML code**. Interview questions, scoring, screening,
résumé reading, voice and snapshot checks live in
[`ai-ml/interview-ai`](../ai-ml/interview-ai/README.md); repository analysis
lives in [`ai-ml/git-analyzer`](../ai-ml/git-analyzer/README.md). The backend
calls them through the clients in `app/integrations/` and keeps working
without them.

## Layout

```
backend/
├── app/
│   ├── main.py            App, CORS, security headers, request IDs, routers, /health
│   ├── config.py          Every setting, with production start-up checks
│   ├── db.py              MongoDB connection, indexes, background migrations
│   ├── routers/           HTTP endpoints: auth, oauth, drives, applicants,
│   │                      applicant_admin, interviews, analytics, audit, team,
│   │                      notifications, webhooks
│   ├── services/          Business logic: auth, email and outbox, storage, résumé
│   │                      queue, rate limits, audit, notifications, cascade deletes
│   ├── integrations/      HTTP clients for the AI/ML services (communication only)
│   │   ├── interview_ai.py
│   │   └── git_analyzer.py
│   └── models/            MongoDB documents and request/response schemas
├── scripts/               One-off PostgreSQL → MongoDB migration
├── tests/                 pytest suite (in-memory MongoDB, AI services faked)
├── requirements.txt       Runtime dependencies (no ML packages)
└── requirements-dev.txt   Test dependencies
```

## Run locally

```bash
docker compose up -d                  # from the repository root: MongoDB and Redis
cd backend
python3.13 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

API at <http://localhost:8000>, OpenAPI docs at <http://localhost:8000/docs>
(hidden in production).

To try the dashboard with sample data, seed a local database. The script
refuses any `MONGODB_URL` that is not on this machine, and writes the login to
`backend/.local-login` (git-ignored) rather than printing it:

```bash
MONGODB_URL=mongodb://localhost:27017 MONGODB_DB=recruit_ai_local \
  venv/bin/python -m scripts.seed_local
```

It creates an owner, three drives, applicants at every stage, teammates and a
few notifications. Run the API with the same two variables to use that data.

To use the AI features locally, start the services and point the backend at
them in `.env`:

```bash
INTERVIEW_AI_URL=http://localhost:8002   # ai-ml/interview-ai
GIT_ANALYZER_URL=http://localhost:8001   # ai-ml/git-analyzer
GIT_ANALYZER_API_KEY=<the service's GITANALYSER_API_KEY>
```

Without them, interviews use fixed questions, typed answers and a completion
score, and screening runs without repository insight.

## AI integration

`app/integrations/interview_ai.py` and `git_analyzer.py` are the only code that
talks to the AI services:

- Requests carry `X-Api-Key` and the current `X-Request-ID`.
- Timeouts: 30s for model calls, 35s for voice, 10s for snapshots, 15s for
  résumé reading. A refused connection is retried once; a timeout never is.
- Replies are validated. Any outage, error status, timeout or malformed reply
  becomes `None`, and the caller uses its fallback.
- Only "this file is unreadable" raises (`Unreadable`), because it is about the
  candidate's file, not the service.
- Snapshots are never stored unchecked: the service's re-encode is what strips
  EXIF, so the upload returns `503` while it is down.
- Opening an apply or interview page pings the interview AI's `/health`, so a
  sleeping free instance is awake by the time it is needed.

The service contract is documented in
[`ai-ml/interview-ai/README.md`](../ai-ml/interview-ai/README.md#api-v1) and
[the API reference](../docs/reference/api.md#internal-ai-services).

## Configuration

Copy `.env.example`; every setting is listed with its default in
[Environment variables](../docs/reference/environment.md#backend-backendenv). In
production the API refuses to start with a weak `SECRET_KEY`, without
`REDIS_URL`, with a local `APP_URL`, or with `*` in `CORS_ALLOWED_ORIGINS`.

## API

All endpoints are under `/api`; see [the API reference](../docs/reference/api.md).
`GET /health` checks MongoDB and is the Render health check.

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest -q
```

The suite runs against `mongomock-motor` and fakes the AI services, so it
needs no database server, network or keys.
`tests/test_contract_interview_ai.py` runs the client against a real interview
AI process when `CONTRACT_INTERVIEW_AI_URL` is set (CI does this).

## Deploy (Render)

`recruit-ai-api` in the root `render.yaml`: root directory `backend`, build
`pip install -r requirements.txt`, start
`uvicorn app.main:app --host 0.0.0.0 --port $PORT`, health check `/health`. It
rebuilds only when files under `backend/` change. Full steps:
[Deploy](../docs/how-to/deploy.md).
