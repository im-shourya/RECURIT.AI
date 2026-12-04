<div align="center">

# RECRUIT.AI

**A hiring pipeline: publish a drive, collect applications and task submissions, run an AI-assisted voice interview, and decide, all in one place.**

[![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=for-the-badge&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Python](https://img.shields.io/badge/Python_3.10+-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)

[Live site](https://recruitai.shouryaparashar.in) · [Report a bug](https://github.com/im-shourya/RECURIT.AI/issues)

</div>

---

## Contents

- [Beta](#beta)
- [What it does](#what-it-does)
- [Current limitations](#current-limitations)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Design](#design)
- [Getting started](#getting-started)
- [Project structure](#project-structure)
- [API](#api)
- [Testing](#testing)
- [Deployment](#deployment)
- [Environment variables](#environment-variables)
- [Contributing](#contributing)
- [Changelog](CHANGELOG.md)

---

## Beta

This is `v1.0.0-beta.1`, the first beta. It works end to end, but expect rough
edges, and see [Current limitations](#current-limitations) before relying on
it. Interview scores and fit screening are advice for a recruiter, never a
decision.

## What it does

An organisation creates a **recruitment drive** and shares its link or QR code.
Candidates apply without making an account. From there the drive runs through
a fixed pipeline, and a recruiter makes every hiring decision.

**For recruiters**

- **Drives:** create, edit, open and close drives. Each drive gets a public apply link and a QR code, and is either *task-based* (candidates submit work) or *GitHub-based* (candidates give a repository URL when they apply). The organisation profile must be complete before a drive can be created.
- **Fit screening:** after a candidate submits, an AI fit screen scores the application against the role. A per-drive switch, "Invite good fits automatically" (off by default), sends interview invitations to strong fits. Screening never rejects anyone.
- **Candidate review:** filter, search and page through applicants, read submissions, download uploaded files, read interview transcripts, scores and integrity flags, and view interview photos.
- **Interview checkpoint:** a submitted candidate is only interviewed if a recruiter invites them (or the drive's automatic invitation does).
- **Decisions:** select or reject one candidate or up to 100 at once. The candidate is emailed the outcome.
- **Teams and roles:** owner, admin and member. Members can review but not decide. The API enforces roles; the interface only reflects them.
- **Sign in with Google or GitHub:** an existing account signs straight in, a pending team invitation is accepted, and someone new only has to name their organisation. Only verified provider email addresses are accepted. Each provider appears once its credentials are configured.
- **Several organisations per person:** the same email can belong to more than one organisation, with one password shared across all of them. Sign-in opens the organisation used most recently, and the account menu switches between them.
- **Account security:** a verified email is required before a password sign-up creates an account. Five failed sign-in attempts lock the account for 15 minutes. Optional authenticator-app two-factor sign-in comes with recovery codes, and the secret is encrypted at rest.
- **Audit trail:** decisions, interview invitations, erasures, drive creation, edits, opening, closing and deletion, membership changes, password changes, registration, sign-ins and failed sign-ins are all recorded, and entries are kept for two years. Members see decision and drive history; team and account entries are for admins and owners.
- **Notifications:** the bell in the dashboard lists new applications, task submissions and finished interviews, each linking to the candidate. Read state is per person, and notifications are kept for 90 days.
- **Analytics:** applicant counts per status, per drive and over time.
- **Data rights:** CSV export, per-candidate erasure (including stored files), and whole-account deletion.

**For candidates**

- A single apply form, then one private link that shows their progress and deadlines, and where they submit task work (files up to 10MB).
- A browser-based interview in a room with the conversation, an animated AI orb and the camera preview.

### The interview

- **Questions.** Ten questions are written for each candidate and role by Gemini, with Groq as the fallback: 2 introduction, 4 about their projects and 4 about the domain. If neither is configured or both fail, a fixed question set is used instead.
- **Scoring.** The AI scores each answer and gives reasons. The score is advisory and a recruiter reads it alongside the transcript. With no AI configured, the score only reflects how many answers were given.
- **Voice.** The interviewer speaks (Gemini text-to-speech, or the optional self-hosted Kokoro module). The candidate's speech is transcribed (Groq Whisper, or local faster-whisper) with adaptive voice detection. Typing always works, so a candidate without a microphone can still interview.
- **Integrity.** A consent screen comes first. During the interview the app takes random camera photos and screenshots, not continuous video. A local face counter (OpenCV YuNet) checks only whether a face is present. Tab switches, leaving fullscreen and extra screens are flagged for a human to review. There is no emotion or lie detection.

**Email.** Application received, task assigned, interview invitation, result
and password reset are sent through [Resend](https://resend.com). Mail goes
through a database outbox and is retried, so it isn't lost if a send fails.
Recruiters are also emailed when a candidate finishes an interview; admins can
turn this off on the settings page.

## Current limitations

| Area | Today |
|:-----|:------|
| GitHub analysis | `aiml/GitAnalyser` is a working standalone service, but the platform never calls it, so screening does not read candidate repositories. |
| Follow-ups | Questions are written before the interview starts. They do not follow up on what the candidate just said. |
| Local voice | The self-hosted voice module needs about 800MB of RAM, so it does not fit 512MB hosts such as Render's free plan. Use the Gemini or Groq voice there. |
| Recordings | `POST /api/interview/{token}/recording` and `GET /api/applicants/{id}/recording-file` are legacy. The interview now uses photos and screenshots, not video. |
| Scores | AI scores and fit screening are advisory and can be wrong. Without a Gemini or Groq key they fall back to a completion count. |

---

## How it works

```mermaid
flowchart LR
    subgraph Browser
        R[Recruiter dashboard]
        C[Candidate pages]
    end
    subgraph Vercel
        N[Next.js app<br/>+ /api rewrite]
    end
    subgraph Render
        A[FastAPI API<br/>+ email outbox sweeper]
        RD[(Redis<br/>rate limits)]
    end
    M[(MongoDB Atlas)]
    S[(S3 / R2 bucket<br/>files + interview photos)]
    E[Resend]
    L[Gemini / Groq<br/>questions, scoring, voice]

    R --> N
    C --> N
    N -- "/api/*" --> A
    C -- "large uploads" --> A
    A --> M
    A --> RD
    A --> S
    A --> E
    A --> L
```

The browser always calls `/api/*` on the frontend's own origin, and Next.js
forwards those calls to the API. This keeps the session cookie first-party
(see [Sessions](#sessions)). The only exception is the large candidate
uploads, which go straight to the API.

### A candidate's path through a task drive

```
applied ──▶ task_sent ──▶ submitted ──(recruiter invites)──▶ interview_sent ──▶ interviewed ──▶ selected / rejected
```

1. The candidate applies through the drive link and is emailed the task, along with a private link for status and submission.
2. They submit work before the task deadline, while the drive is still open. The fit screen runs.
3. A recruiter reviews the work and either invites them to interview or decides straight away. If the drive has automatic invitations on, good fits are invited without waiting.
4. The candidate takes the interview in the browser. Photos, answers and flags are saved, and the organisation is notified.
5. An admin selects or rejects. The candidate is emailed the result.

On a GitHub drive the repository URL is part of the application, so step 2
doesn't exist and the interview invitation is sent when they apply.

### Sessions

The session token lives in an `httpOnly`, `SameSite=Lax` cookie scoped to
`/api` (and `Secure` in production), so no script on the page can read it.
Because the browser reaches the API through the frontend's own origin, the
cookie stays first-party; if the API set it on its own domain, Safari would
drop it as a third-party cookie.

A write that authenticates with the cookie must also send `X-Requested-With`,
which a cross-site form cannot add. Non-browser clients can send
`Authorization: Bearer <token>` instead.

OAuth callbacks are registered as `<FRONTEND_URL>/api/auth/oauth/<google|github>/callback`.
The `state` value and Google's PKCE verifier travel in a signed, httpOnly
cookie, so a callback only completes in the browser that started it. People who
sign up this way have no password until they set one through "forgot password".

### Data

MongoDB has no migrations. Document shape is defined in
`backend/app/models/documents.py`, and indexes are created when the app starts.
Adding a field is a code change alone; removing or renaming one leaves the old
key on existing documents, so a rename needs a backfill script.

- Collections: `organisations`, `users`, `drives`, `applicants`, `password_reset_tokens`, `audit_log`, `email_outbox`, `notifications`.
- An applicant document embeds its submission, interview and email log.
- A `users` document is one person's membership of one organisation, unique on `(email, org_id)`.
- `audit_log` is separate so it outlives what it describes. A TTL index removes entries after 730 days. Notifications expire after 90 days.
- There are no foreign keys. Deletes cascade in `backend/app/services/cascade.py`, and `cascade.count_orphans()` reports anything a delete missed.

---

## Tech stack

| Layer | Technology |
|:------|:-----------|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui on Radix, Framer Motion, Recharts, qrcode.react |
| Backend | FastAPI, Beanie ODM on Motor (MongoDB), Pydantic v2, python-jose (JWT), bcrypt, boto3 |
| Interview AI | Gemini (primary) and Groq (fallback) for questions and scoring; Gemini TTS and Groq Whisper for voice; optional local faster-whisper and Kokoro; OpenCV YuNet for face counting |
| Data | MongoDB (Atlas in production), Redis for shared rate-limit counters |
| Files | Any S3-compatible bucket (S3, R2, MinIO), with private objects served through short-lived signed links |
| Email | Resend, with versioned templates in `backend/app/services/email_templates.py` |
| Hosting | Vercel (frontend), Render (API + Redis) |
| GitAnalyser | Separate FastAPI service using Gemini, SQLite and WebSocket progress, deployable to Railway (not connected, see above) |

---

## Design

The interface takes its cues from Apple's own sites, adapted to a hiring tool:

- **Colour.** Paper neutrals and ink text, with one accent, a deep lagoon teal,
  reserved for primary actions, links, focus and the active state. Every text
  pair meets WCAG AA in light and dark. The tokens live in
  `frontend/app/globals.css`.
- **Type.** The system font comes first, so Apple devices render SF Pro (it
  can't be self-hosted under its licence). Every other platform gets Inter,
  loaded through `next/font`.
- **Shape.** Controls use 8-12px radii; cards and panels go larger.
- **Liquid glass.** One translucent material, used only for navigation bars and
  overlays. It falls back to an opaque surface when the system asks to reduce
  transparency or the browser lacks `backdrop-filter`.
- **Motion.** The landing page's pipeline section scrubs a canvas with scroll
  position. Reduced motion, Save-Data and low-end devices get a single still
  frame, and Framer Motion animations honour `prefers-reduced-motion`.

---

## Getting started

### Prerequisites

- **Node.js 20.9+** (required by Next.js 16)
- **Python 3.10+**
- **MongoDB.** Either use `docker compose` (below) to run it locally, or use a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster.

Redis, S3, Resend and the AI keys are optional locally:

- Without Redis, rate limits are counted in memory (production refuses to start without it).
- Without S3, uploads return a clear `503`.
- Without Resend, emails are logged instead of sent.
- Without Gemini or Groq keys, interviews use fixed questions and a completion score.

### 1. Clone

```bash
git clone https://github.com/im-shourya/RECURIT.AI.git
cd RECURIT.AI
```

### 2. Start MongoDB and Redis

```bash
docker compose up -d
```

This only starts **MongoDB 7** on `localhost:27017` and **Redis 7** on
`localhost:6379`. If you use Atlas instead, skip this step.

### 3. Backend

```bash
cd backend
python3 -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt

cp .env.example .env              # defaults work against the local MongoDB
uvicorn app.main:app --reload --port 8000
```

The API is at <http://localhost:8000>, and its interactive docs are at
<http://localhost:8000/docs> (not served when `ENVIRONMENT=production`).

For the self-hosted voice, also run `pip install -r requirements-voice.txt` and
set `LOCAL_VOICE=true`. See [Environment variables](#environment-variables).

### 4. Frontend

In a second terminal, from the repository root:

```bash
cd frontend
npm install
cp .env.example .env.local        # points at http://localhost:8000
npm run dev
```

Open <http://localhost:3000>, register an organisation, complete its profile,
and create a drive.

---

## Project structure

```
RECURIT.AI/
├── frontend/                  Next.js app
│   ├── app/
│   │   ├── (dashboard)/       Signed-in recruiter pages: drives, applicants,
│   │   │                      analytics, audit, team, settings
│   │   ├── auth/              Sign-in, registration, email verification, password reset
│   │   ├── apply/[token]/     Public application form
│   │   ├── submit/[token]/    Candidate task submission
│   │   ├── status/[token]/    Candidate's own progress page
│   │   └── interview/[token]/ Candidate interview room
│   ├── components/            Landing sections, interview room, shadcn/ui components
│   ├── lib/api.ts             Typed API client
│   └── next.config.mjs        Security headers and the /api rewrite
│
├── backend/                   FastAPI API
│   ├── app/
│   │   ├── routers/           auth, oauth, drives, applicants, applicant_admin,
│   │   │                      interviews, analytics, audit, team,
│   │   │                      notifications, webhooks
│   │   ├── services/          auth, email + outbox, storage, cascade deletes,
│   │   │                      audit, rate limiting, llm, interview_ai, voice,
│   │   │                      local_voice, face_count
│   │   ├── assets/            YuNet face-detection model
│   │   └── models/            Beanie documents and API schemas
│   ├── scripts/               One-off maintenance, e.g. the Postgres to Mongo migration
│   └── tests/                 pytest suite (runs against an in-memory MongoDB)
│
├── aiml/GitAnalyser/          Standalone repository-analysis service (not connected)
├── docker-compose.yml         Local MongoDB + Redis
└── render.yaml                Render blueprint for the API and Redis
```

---

## API

A running API serves OpenAPI docs at `/docs` with every endpoint. The groups:

- **Organisation endpoints** (`/api/auth`, `/api/drives`, `/api/applicants`, `/api/team`, `/api/audit`, `/api/analytics`, `/api/notifications`) authenticate with the session cookie and check the caller's role.
  - `/api/auth` covers register, email verification, login, `login/2fa`, `2fa/setup`, `2fa/enable`, `2fa/disable`, logout, organisation switch, profile and logo, password change and reset, and OAuth under `/api/auth/oauth`.
  - `/api/applicants` covers list, CSV export (up to 10,000 rows, 10 an hour, audited), detail, submission file, interview transcript and `snapshots`, resend email, invite, decision, bulk decision (up to 100) and erasure.
- **Candidate endpoints** (`/api/apply`, `/api/submit`, `/api/status`, `/api/interview`) are reached through unguessable tokens in the URL and are rate-limited. Interview endpoints: `start`, `answer`, `end`, `event` (integrity flags), `question-audio`, `transcribe`, `snapshot`, and the legacy `recording`.
- **Webhooks:** `POST /api/webhooks/resend` records bounces and complaints, and rejects every call unless `RESEND_WEBHOOK_SECRET` is set.

Files: uploads are private objects in S3 or any S3-compatible store, read
through short-lived signed links. Allowed submission types are pdf, zip, doc,
docx, png, jpg, txt and md.

---

## Testing

```bash
cd backend
source venv/bin/activate
pip install -r requirements-dev.txt
python -m pytest -q
```

The suite uses `mongomock-motor`, an in-process MongoDB, so it runs real
queries without a server. The stand-in does not enforce unique indexes, so the
uniqueness tests check that each index is declared.

For the frontend there is no test suite yet. The build type-checks the code,
and lint is clean:

```bash
cd frontend
npm run build
npm run lint
```

There is no CI yet ([#75](https://github.com/im-shourya/RECURIT.AI/issues/75)).

---

## Deployment

**API on Render.** [`render.yaml`](render.yaml) is a blueprint for the API and
a Redis instance. Connect the repository in the Render dashboard as a
Blueprint, then fill in the values marked `sync: false` (MongoDB URL, frontend
URL, CORS origins, Resend, S3 and AI keys). MongoDB is hosted on Atlas, not
Render. Outbound email is retried by a sweeper inside the web service, so no
separate worker is needed. Keep `LOCAL_VOICE` off on a 512MB plan.

**Frontend on Vercel.** Import `frontend/` as a Next.js project. Set
`NEXT_PUBLIC_API_URL` to the Render API URL and `NEXT_PUBLIC_APP_URL` to the
public site URL. `NEXT_PUBLIC_API_URL` is read at **build** time by the `/api`
rewrite, so redeploy after you change it.

**Bucket.** Interview photos and screenshots are stored under `snapshots/`.
Add a lifecycle rule on the bucket that expires that prefix after 60 days.

---

## Environment variables

`backend/.env.example` and `frontend/.env.example` are commented starting
points. `backend/app/config.py` holds every backend setting and its default.
Unrecognised variables are ignored.

### Backend (`backend/.env`)

**Required**

- `ENVIRONMENT`: `production` turns on the startup checks and the `Secure` cookie.
- `MONGODB_URL`: MongoDB connection string.
- `MONGODB_DB`: database name (default `recruit_ai`).
- `MONGODB_TIMEOUT_MS`: how long to wait for MongoDB before failing (default `5000`).
- `SECRET_KEY`: signs session tokens; in production at least 32 characters and not a placeholder (`openssl rand -hex 32`).
- `ALGORITHM`: JWT algorithm (default `HS256`).
- `ACCESS_TOKEN_EXPIRE_MINUTES`: session lifetime (default `1440`).
- `SESSION_COOKIE_SECURE`: force the cookie's `Secure` flag on or off (default: on only in production).
- `FRONTEND_URL`: base of every link emailed to candidates.
- `CORS_ALLOWED_ORIGINS`: exact frontend origins, comma-separated; `*` is rejected. Required in production.
- `REDIS_URL`: shared rate-limit counters; the API refuses to start in production without it.
- `RATE_LIMIT_ENABLED`: turn rate limiting on or off (default `true`).
- `TRUST_PROXY_HEADERS`: read the client IP from `X-Forwarded-For`; set only behind a proxy such as Render.
- `LOG_LEVEL`: logging level (default `INFO`).
- `RESEND_API_KEY`: Resend key; without it emails are logged, and in production recorded as failed.
- `RESEND_FROM_EMAIL`: verified sender address.
- `RESEND_FROM_NAME`: sender display name.
- `SUPPORT_EMAIL`: support address in emails.
- `APP_URL`: absolute base for the logo and footer links in emails.
- `EMAIL_LOGO_URL`: override for the email logo (default `APP_URL/icon.png`).
- `PASSWORD_RESET_TOKEN_TTL_MINUTES`: reset link lifetime (default `60`).
- `INVITE_TOKEN_TTL_MINUTES`: team invitation lifetime (default `10080`).
- `INTERVIEW_TOKEN_TTL_DAYS`: interview link lifetime (default `14`).
- `OUTBOX_SWEEPER_ENABLED`: run the email retry sweeper (default `true`).
- `OUTBOX_SWEEP_INTERVAL_SECONDS`: how often it runs (default `60`).
- `OUTBOX_RETRY_DELAY_SECONDS`: wait before retrying a failed send (default `120`).
- `TOTP_ENCRYPTION_KEY`: encrypts authenticator secrets at rest; keep it once set, since changing it disables every user's authenticator. Empty derives it from `SECRET_KEY`.
- `AI_SERVICE_URL`: GitAnalyser address; declared but not called by the app.

**Uploads (S3, R2 or MinIO)**

Without credentials, upload endpoints return `503`. Add a lifecycle rule that
expires the `snapshots/` prefix after 60 days.

- `S3_BUCKET_NAME`: bucket name.
- `S3_REGION`: bucket region.
- `AWS_ACCESS_KEY_ID`: access key.
- `AWS_SECRET_ACCESS_KEY`: secret key.
- `S3_ENDPOINT_URL`: endpoint for R2, MinIO or another S3-compatible store.

**AI and voice**

With neither key, interviews use fixed questions and a completion score.

- `GEMINI_API_KEY`: Gemini key, tried first for questions, scoring and speech.
- `GEMINI_MODEL`: Gemini model (default `gemini-2.5-flash`).
- `GROQ_API_KEY`: Groq key, the fallback for questions and scoring, and used for Whisper transcription.
- `GROQ_MODEL`: Groq model (default `openai/gpt-oss-20b`).

**Optional**

- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: Google sign-in; both are needed.
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`: GitHub sign-in; both are needed.
- `RESEND_WEBHOOK_SECRET`: signing secret for the Resend webhook (events `email.bounced`, `email.complained`).
- `SENTRY_DSN`: error tracking; empty disables it.
- `SENTRY_TRACES_SAMPLE_RATE`: Sentry trace sampling (default `0.0`).
- `LOCAL_VOICE`: use self-hosted faster-whisper and Kokoro before Gemini or Groq voice (default `false`). Install `requirements-voice.txt` first; needs about 800MB of RAM, and models download on first use.
- `LOCAL_STT_MODEL`: faster-whisper model size (default `base`).
- `LOCAL_TTS_VOICE`: Kokoro voice (default `af_heart`).

### Frontend (`frontend/.env.local`)

**Required**

- `NEXT_PUBLIC_API_URL`: API base URL; read at build time by the `/api` rewrite.
- `NEXT_PUBLIC_APP_URL`: public site origin for canonical URLs, Open Graph, robots.txt and the sitemap.

**Optional**

- `NEXT_PUBLIC_SUPPORT_EMAIL`: support address in the footer (default `support@shouryaparashar.in`).

### GitAnalyser (`aiml/GitAnalyser/.env`)

- `GEMINI_API_KEY`: required; Google Gemini API key.
- `GEMINI_MODEL`: `flash` (default) or `pro`.
- `GITHUB_TOKEN`: optional; higher GitHub API rate limits.

---

## Contributing

1. Branch from `main` (`git switch -c fix/short-description`).
2. Make focused commits using [Conventional Commits](https://www.conventionalcommits.org/).
3. Run the backend tests and `npm run build` in `frontend/`.
4. Open a pull request that explains what changed, why, and how you tested it.

The open issues labelled `audit` are a good map of known problems.

---

<div align="center">

Built by [Shourya Parashar](https://shouryaparashar.in)

</div>
