# Architecture

How RECRUIT.AI is put together: the services, how a request travels, where
data and files live, and how the security controls fit in.

## Overview

Three application layers, each deployed on its own:

- **Frontend** (`frontend/`, Vercel): pages for recruiters and candidates.
- **Backend** (`backend/`, Render): accounts, data, business rules, email,
  files. No AI or ML code.
- **AI/ML** (`ai-ml/`, two Render services): every model call, prompt and
  inference. Called only by the backend.

```mermaid
flowchart LR
    subgraph Browser
        R[Recruiter dashboard]
        C[Candidate pages]
    end
    subgraph Vercel
        N[Next.js app<br/>pages + /api rewrite]
    end
    subgraph Render
        A[Backend API<br/>+ background sweeper]
        RD[(Redis<br/>rate limits)]
        I[interview-ai<br/>questions, scoring, voice, snapshots]
        G[git-analyzer<br/>repository analysis]
    end
    M[(MongoDB Atlas)]
    S[(S3 bucket<br/>private files)]
    E[Resend<br/>email]
    L[Gemini / Groq]
    GH[GitHub API]

    R --> N
    C --> N
    N -- "/api/*" --> A
    C -- "file uploads" --> A
    A --> M
    A --> RD
    A --> S
    A --> E
    A -- "HTTPS + X-Api-Key" --> I
    A -- "HTTPS + X-Api-Key" --> G
    I --> L
    G --> L
    G --> GH
    E -- "bounce webhook" --> A
```

| Service | Code | Hosted on | Role |
|:--|:--|:--|:--|
| Frontend | `frontend/` (Next.js 16, React 19) | Vercel | Pages for recruiters and candidates. Forwards `/api/*` to the backend. |
| Backend API | `backend/` (FastAPI, Python 3.13) | Render `recruit-ai-api` | Business logic, authentication, data, storage, email. |
| Interview AI | `ai-ml/interview-ai/` (FastAPI, Python 3.13) | Render `recruit-ai-interview` | Questions, follow-ups, scoring, fit screening, résumé reading, voice, face and phone detection. Stateless. |
| Git analyzer | `ai-ml/git-analyzer/` (FastAPI, Python 3.11) | Render `recruit-ai-git-analyzer` | Analyses a candidate's GitHub repository with Gemini. |
| Database | MongoDB through Beanie | MongoDB Atlas | All application data. Only the backend connects. |
| Redis | | Render | Shared rate-limit counters across workers. |
| Object storage | boto3 | AWS S3 or any S3-compatible store | Submissions, résumés, logos, interview snapshots. Only the backend connects. |
| Email | httpx → Resend API | Resend | Transactional email. |

## Frontend and backend communication

The browser calls `/api/*` on the frontend's own origin. A rewrite in
`frontend/next.config.mjs` forwards those calls to `NEXT_PUBLIC_API_URL`. All
calls go through one typed client, `frontend/lib/api.ts`, which sends the
session cookie (`credentials: 'same-origin'`) and the `X-Requested-With`
header.

A few candidate calls that carry files or audio go straight to the API URL
instead, so large bodies skip the rewrite: the application (with its résumé),
the submission upload, interview question audio, answer transcription and
snapshots. None of them use the session cookie. The frontend's
Content-Security-Policy allows exactly that one extra origin.

### Sessions

The session token is a signed JWT (HS256, PyJWT) in an `httpOnly`,
`SameSite=Lax` cookie scoped to `/api`, and `Secure` in production. No script
on the page can read it. Because the browser reaches the API through the
frontend's origin, the cookie is first-party; set on the API's own domain it
would be a third-party cookie, which Safari drops.

A write authenticated by the cookie must also carry `X-Requested-With`. A
cross-site form cannot add that header, and a cross-site script that tries
needs a CORS preflight the API refuses. Non-browser clients can send
`Authorization: Bearer <token>` instead.

OAuth callbacks are registered as
`<FRONTEND_URL>/api/auth/oauth/<google|github>/callback`. The OAuth `state` and
Google's PKCE verifier travel in a signed, `httpOnly` cookie, so a callback
only completes in the browser that started it.

## Backend layout

```
backend/app/
├── main.py            App, CORS, security headers, request IDs, routers, /health
├── config.py          Every setting, with production start-up checks
├── db.py              MongoDB connection, indexes, background migrations
├── routers/           HTTP endpoints, one module per area
├── services/          Business logic: auth, email, storage, résumé queue,
│                      rate limits, audit, notifications, cascade deletes
├── integrations/      HTTP clients for the AI/ML services (no AI code)
└── models/
    ├── documents.py   MongoDB documents (Beanie) and enums
    └── schemas.py     Request and response models (Pydantic)
```

Routers validate input and check access; services hold the logic. Each module
logs through Python `logging`, as JSON lines outside development, tagged with
the request's `X-Request-ID`.

## Data

MongoDB has no migrations. Document shape is defined in
`backend/app/models/documents.py`, and indexes are created when the app
starts. Adding a field is a code change; renaming or removing one needs a
backfill, because old documents keep the old key.

- **Collections:** `organisations`, `users`, `drives`, `applicants`,
  `password_reset_tokens`, `audit_log`, `email_outbox`, `notifications`.
- An **applicant** embeds its submission, résumé summary, interview and email
  log.
- A **user** document is one person's membership of one organisation, unique
  on `(email, org_id)`. One person can belong to several organisations.
- **Organisation scoping:** applicants and drives carry `org_id`, and every
  organisation query filters on the caller's `org_id`.
- **Retention:** audit entries expire after 730 days and notifications after 90
  days (TTL indexes). Résumé files are deleted 90 days after their drive
  closes.
- **Deletes** cascade in `backend/app/services/cascade.py`, which also removes
  stored files. `cascade.count_orphans()` reports anything a delete missed.

## A candidate's path

```
applied ──▶ task_sent ──▶ submitted ──(recruiter invites)──▶ interview_sent ──▶ interviewed ──▶ selected / rejected
```

1. The candidate applies through the drive's public link with a résumé. The
   interview AI service reads it and scrubs contact details; it is parsed in
   the background.
   They are emailed the task and a private status link.
2. They submit work (a file, a GitHub link or both) before the deadline.
3. If the submission has a GitHub link and the git analyzer is configured, the
   repository is analysed first. Then an AI fit screen scores the application.
   Screening never rejects anyone.
4. A recruiter invites the candidate to interview, or the drive's "invite good
   fits automatically" setting does.
5. The candidate takes the interview in the browser (below).
6. An admin selects or rejects. The candidate is emailed the result.

On a GitHub drive the repository is part of the application, so step 2 is
skipped.

## Interview

- **Questions:** ten per candidate, written for the role and the candidate by
  Gemini, with Groq as the fallback, or a fixed set if neither is configured.
  A vague answer can get one short follow-up (at most three per interview).
- **Scoring:** each answer gets an advisory score with reasons. A person makes
  every decision.
- **Voice:** questions are spoken (Gemini TTS, or self-hosted Kokoro) and
  spoken answers are transcribed (Groq Whisper, or self-hosted
  faster-whisper). An answer is sent after a pause in speech. Typing always
  works.
- **Integrity signals:** after a consent screen, the page takes camera and
  screen snapshots at random moments, not continuous video. The interview AI
  service counts faces (OpenCV YuNet) and looks for phones (NanoDet-Plus) on
  its own CPU and re-encodes the image without metadata; the images are never
  sent to a model provider. Tab switches, leaving fullscreen
  and extra screens are recorded. All of these are flags for a person to
  review, never an automatic decision.
- **Prompt injection:** candidate text is passed to the model as data, with
  instructions never to follow instructions inside it.

## Background work

The API has no separate worker. A sweeper task inside the web process runs
every `OUTBOX_SWEEP_INTERVAL_SECONDS` (60 by default) and:

- retries queued email,
- closes drives whose deadline has passed,
- starts and polls git analyzer jobs,
- runs fit screens that are still pending,
- parses résumés that are still pending, and deletes expired résumé files.

FastAPI background tasks handle work that follows a single request, such as
parsing a résumé or screening a fresh submission.

## Email (Resend)

Templates live in `backend/app/services/email_templates.py`, with HTML and
plain-text parts. Every message is written to the `email_outbox` collection
first, then sent with the Resend HTTP API. A failed send stays in the outbox
and the sweeper retries it, so a restart does not lose mail. Resend's webhook
(`POST /api/webhooks/resend`, signed with `RESEND_WEBHOOK_SECRET`) marks
bounces and complaints on the outbox row and the applicant's email log.
Recipient addresses are masked in logs.

## File storage (S3)

`backend/app/services/storage_service.py` handles every file.

- Object keys are built on the server (`submissions/`, `resumes/`, `logos/`,
  `snapshots/`, `recordings/` + an ID + a random name). The client's file name
  is never used.
- Only allowlisted extensions are accepted, and the stored content type comes
  from the extension, not the client.
- Size limits are counted from the bytes received: 10MB for submissions, 5MB
  for résumés, 2MB for logos, 1MB per snapshot.
- Uploads are streamed in chunks and written as private objects.
- Reads use presigned GET links that expire after five minutes. The bucket
  never needs public access.

## AI/ML services

All AI and ML code lives in `ai-ml/`; see [ai-ml/README.md](../ai-ml/README.md).

**Boundaries.** The backend owns data, identity and decisions; it never holds
a model key, prompt or ML package. The AI services own prompts, model calls,
parsing of model output and local inference. They have no database access and
store nothing, apart from the git analyzer's analysis cache. The backend sends
only what a model needs: role details, skills, submission notes and parsed
résumé facts, never a name or email.

**Communication.** `backend/app/integrations/interview_ai.py` and
`git_analyzer.py` call the services over HTTPS with `X-Api-Key` and the
current `X-Request-ID`. The contracts are versioned (`/v1/...` for interview AI)
and listed in [API.md](API.md#internal-ai-services). The services fail closed:
without a key they refuse calls unless `ENVIRONMENT` is `development`.

**When a service is down.** Every client call returns `None` on a refused
connection (retried once), timeout, error status or malformed reply, and the
backend falls back:

| Feature | Without interview AI |
|:--|:--|
| Interview questions | Fixed question set |
| Follow-ups | None |
| Scoring | Completion score |
| Fit screening | Not a fit by default, reason "AI check unavailable; review manually." |
| Voice | Text on screen; the candidate types |
| Résumé | Application accepted, original file kept, marked unreadable |
| Snapshots | Not stored (only the service strips EXIF); upload returns `503` |

Without the git analyzer, screening waits for it for at most three attempts or
30 minutes, then runs without repository insight.

**Free-plan cold starts.** Free Render instances sleep after 15 minutes idle
and take about a minute to wake. The backend pings the interview AI's
`/health` when an apply or interview page opens, so it is usually awake by the
first real call.

## Deployment

```mermaid
flowchart TB
    GH[GitHub main] -->|every push| V[Vercel: frontend]
    GH -->|backend/**| API[Render: recruit-ai-api]
    GH -->|ai-ml/interview-ai/**| IA[Render: recruit-ai-interview]
    GH -->|ai-ml/git-analyzer/**| GA[Render: recruit-ai-git-analyzer]
```

`render.yaml` defines the three Render services and Redis. Each has its own
root directory and build filter, so a change in one folder rebuilds only that
service. Vercel builds the frontend on every push unless its "skip deployments
when the root directory is unchanged" project setting is turned on. Step-by-step setup is in [DEPLOYMENT.md](DEPLOYMENT.md).

## Security

- **Configuration:** secrets come only from environment variables. In
  production the API refuses to start with a weak `SECRET_KEY`, without
  `REDIS_URL`, with a localhost `APP_URL`, or with a `*` CORS origin.
- **HTTP headers:** the frontend sends a Content-Security-Policy,
  `X-Frame-Options: DENY`, `nosniff`, a referrer policy, a permissions policy
  (camera and microphone for this site only) and, in production, HSTS. The
  API sends `nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy:
  no-referrer`, its own Content-Security-Policy (except on the docs pages) and,
  in production, HSTS.
- **Accounts:** bcrypt password hashes, email verification before sign-up,
  lockout after five failed sign-ins, optional TOTP two-factor with recovery
  codes and Fernet-encrypted secrets.
- **Authorisation:** owner, admin and member roles, checked on the server for
  every route. Records from another organisation return `404`.
- **Candidate links:** 256-bit random tokens, per-token rate limits, and
  interview links that expire after `INTERVIEW_TOKEN_TTL_DAYS`.
- **Rate limits:** per IP or per token, shared through Redis.
- **Audit log:** decisions, invitations, erasures, drive changes, team changes
  and sign-ins are recorded.
- **Data rights:** CSV export, per-candidate erasure including stored files,
  and whole-account deletion.

## Design system

The interface uses one accent colour (a deep teal) on neutral surfaces, with
every text pair meeting WCAG AA in light and dark themes. Tokens live in
`frontend/app/globals.css`. The system font comes first, so Apple devices use
SF Pro; other platforms get Inter. Motion respects `prefers-reduced-motion`,
and the landing page's scroll animation drops to a still frame on reduced
motion, Save-Data or low-end devices.
