<div align="center">

# RECRUIT.AI

**AI-assisted hiring for companies and teams of any size: one apply link, task and project submissions, AI voice interviews, and recruiter decisions in one place.**

[![CI](https://github.com/im-shourya/RECURIT.AI/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/im-shourya/RECURIT.AI/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/im-shourya/RECURIT.AI)](https://github.com/im-shourya/RECURIT.AI/releases)
[![License: proprietary](https://img.shields.io/badge/license-proprietary-lightgrey)](LICENSE)
<br/>
[![Next.js 16](https://img.shields.io/badge/Next.js_16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Python 3.13](https://img.shields.io/badge/Python_3.13-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-47A248?logo=mongodb&logoColor=white)](https://www.mongodb.com/)

[Live site](https://recruitai.shouryaparashar.in) · [Report a bug](https://github.com/im-shourya/RECURIT.AI/issues) · [Changelog](CHANGELOG.md)

</div>

---

## Contents

- [Overview](#overview)
- [Features](#features)
- [Screenshots and demo](#screenshots-and-demo)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Development commands](#development-commands)
- [API](#api)
- [Deployment](#deployment)
- [Testing](#testing)
- [Security](#security)
- [Contributing](#contributing)
- [License](#license)
- [Copyright](#copyright)
- [Acknowledgements](#acknowledgements)
- [Contact and support](#contact-and-support)

Detailed documentation lives in [`docs/`](docs):
[Architecture](docs/ARCHITECTURE.md) ·
[API](docs/API.md) ·
[Deployment](docs/DEPLOYMENT.md) ·
[Environment](docs/ENVIRONMENT.md)

---

## Overview

RECRUIT.AI runs a hiring round from the first application to the final
decision. An organisation creates a **drive** for a role and shares its link
or QR code. Candidates apply without an account, submit a task or a GitHub
project, and take an AI-led voice interview in the browser. Recruiters review
everything in one dashboard and make every decision themselves.

**The problem.** Early hiring rounds are usually spread across a form tool, a
spreadsheet, email threads and a calendar. Screening calls take the most
recruiter time and are the hardest to compare fairly. RECRUIT.AI keeps the
whole round in one place and gives every candidate the same structured first
interview, while leaving the decision with a person.

**Who it is for.** Companies and teams of any size that hire in rounds:
technical hiring, internships and graduate intake, and any role where a short
task or a code sample says more than a CV.

**Status.** Version 1.2.0. Offered in India only, to people aged 18 or older. It works end to end, but it is young: read
[Current limitations](#current-limitations) before relying on it. AI scores
and fit screening are advice for a recruiter, never a decision.

## Features

### For recruiters

- **Drives:** create, edit, open and close drives, each with a public apply
  link and QR code. A drive is either *task-based* (candidates submit work) or
  *GitHub-based* (candidates give a repository when they apply).
- **Résumés:** every application includes a PDF or Word résumé. Contact
  details are scrubbed before the text is stored, and it is parsed for an
  advisory keyword match and interview context. It never ranks or screens
  anyone.
- **Repository analysis:** a submitted GitHub repository is analysed by the
  git analyzer service before screening, when it is configured.
- **Fit screening:** an AI fit screen scores each submission against the role.
  An optional per-drive setting invites strong fits to interview
  automatically. Screening never rejects anyone.
- **Review:** filter, search and page through applicants; read submissions,
  résumés, interview transcripts, scores and integrity flags; view interview
  snapshots.
- **Decisions:** select or reject one candidate or up to 100 at once; the
  candidate is emailed the outcome.
- **Teams and roles:** owner, admin and member, enforced by the API. Members
  review; admins decide; owners manage the team and delete data.
- **Accounts:** email verification, Google and GitHub sign-in, lockout after
  five failed sign-ins, optional authenticator-app two-factor, and one login
  across several organisations.
- **Audit trail, notifications and analytics:** decisions, invitations,
  erasures, drive and team changes and sign-ins are recorded; a notification
  bell lists new applications, submissions and finished interviews; charts
  show applicants by status, drive and time.
- **Data rights:** CSV export, per-candidate erasure including stored files,
  and whole-account deletion.

### For candidates

- One apply form, then one private link for progress, deadlines and task
  submission (files up to 10MB).
- A browser interview with a spoken interviewer. Answers can be spoken or
  typed, so a candidate without a microphone can still take part.
- Data rights from the same private link: download their data, request a
  correction, or delete their application (India's DPDP Act). Applicants
  confirm they are 18 or older.

### The interview

- **Questions:** ten per candidate, written for the role and the candidate by
  Gemini, with Groq as the fallback, or a fixed set when neither is
  configured. A vague answer can get one short follow-up question.
- **Scoring:** each answer gets an advisory score with reasons, read by a
  recruiter alongside the transcript.
- **Voice:** questions are spoken (Gemini text-to-speech) and answers are
  transcribed (Groq Whisper). A self-hosted option (Kokoro and
  faster-whisper) is available.
- **Integrity signals:** after a consent screen, the page takes camera and
  screen snapshots at random moments (not continuous video). Faces and phones
  are detected locally on the server, and tab switches and leaving fullscreen
  are recorded. These are flags for a person to review. There is no emotion
  or lie detection.

### Current limitations

| Area | Today |
|:--|:--|
| AI scores | Advisory and can be wrong. Without a Gemini or Groq key they fall back to a completion count. |
| Free-plan AI services | The AI services sleep after 15 minutes idle and take about a minute to wake. A call that arrives first gets the non-AI fallback (fixed questions, typed answers). |
| Self-hosted voice | Needs about 800MB of RAM, so it does not fit 512MB hosts such as Render's free plan. Use the Gemini and Groq voice there. |
| Repository analysis | Needs the git analyzer service. Its results are stored on the container's disk and are lost on redeploy ([#115](https://github.com/im-shourya/RECURIT.AI/issues/115)). |
| Interview media | No captions on interview audio yet ([#180](https://github.com/im-shourya/RECURIT.AI/issues/180)). |
| Recordings | `GET /api/applicants/{id}/recording-file` serves video from older interviews only; interviews now use snapshots. |

Planned work and known issues are tracked in
[GitHub issues](https://github.com/im-shourya/RECURIT.AI/issues).

## Screenshots and demo

The live site is <https://recruitai.shouryaparashar.in>. No screenshots or
demo video are committed to the repository yet.

## Technology stack

| Layer | Technology |
|:--|:--|
| Languages | TypeScript, Python 3.13 |
| Frontend | Next.js 16 (App Router), React 19, Tailwind CSS 4, shadcn/ui on Radix UI, Framer Motion, Recharts, lucide-react |
| Backend | FastAPI, Pydantic v2, Beanie ODM on Motor, PyJWT, bcrypt, pyotp, boto3, httpx (no ML packages) |
| Database | MongoDB (Atlas in production); Redis for shared rate limits |
| File storage | Amazon S3 or any S3-compatible store (Cloudflare R2, MinIO) |
| Email | Resend |
| AI/ML (`ai-ml/`) | Interview AI service: Google Gemini (questions, scoring, speech) with Groq as the fallback (text, Whisper transcription), OpenCV with YuNet and NanoDet-Plus for face and phone detection, pypdf and python-docx for résumés |
| Repository analysis | Git analyzer service: FastAPI with Gemini, SQLite and the GitHub API |
| Hosting | Vercel (frontend); Render (API, Redis, and the two AI services, each its own web service) |
| CI/CD | GitHub Actions: tests, lint, build, PR-title checks and automatic releases |
| Monitoring | Sentry (optional) and structured JSON logs |

## Architecture

Three layers, each deployed independently: the **frontend** (Vercel), the
**backend** API (Render), and the **AI/ML services** in `ai-ml/` (two more
Render services). The backend holds no model, prompt or ML package.

```mermaid
flowchart LR
    B[Browser] --> N[Next.js on Vercel]
    N -- "/api/* rewrite" --> A[Backend API on Render]
    A --> M[(MongoDB Atlas)]
    A --> R[(Redis)]
    A --> S[(S3 bucket)]
    A --> E[Resend]
    A -- "HTTPS + X-Api-Key" --> I[interview-ai on Render]
    A -- "HTTPS + X-Api-Key" --> G[git-analyzer on Render]
    I --> L[Gemini / Groq]
    G --> L
```

- The browser calls `/api/*` on the frontend's own origin, and Next.js
  forwards it to the API. That keeps the session cookie first-party. Calls
  that carry files or audio go straight to the API. Browsers never call the
  AI services.
- The API owns all logic and data. It stores documents in MongoDB, files as
  private S3 objects read through five-minute signed links, and queues email
  in a database outbox that a background sweeper retries.
- The API calls the AI services through `backend/app/integrations/`. If one is
  down or asleep, the call returns nothing and the API uses its non-AI path.
- The sweeper also drives repository analysis, pending fit screens and résumé
  parsing, so no separate worker service is needed.

Full detail, including service boundaries, sessions, data model, interview
flow and security controls: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Project structure

```
RECURIT.AI/
├── frontend/                   Next.js app (deployed to Vercel)
│   ├── app/
│   │   ├── (dashboard)/        Recruiter pages: drives, applicants, analytics,
│   │   │                       audit, team, settings
│   │   ├── auth/               Sign-in, registration, verification, password reset
│   │   ├── apply/[token]/      Public application form
│   │   ├── submit/[token]/     Task submission
│   │   ├── status/[token]/     Candidate's progress page
│   │   ├── interview/[token]/  Interview room, voice and snapshot hooks
│   │   └── privacy, terms, cookies
│   ├── components/             Landing sections, interview orb, layout, ui/ (shadcn)
│   ├── hooks/                  Shared React hooks
│   ├── lib/                    API client (api.ts), auth context, utilities
│   ├── proxy.ts                Redirects signed-out visitors away from /dashboard
│   └── next.config.mjs         Security headers and the /api rewrite
│
├── backend/                    FastAPI API (Render), no AI/ML code
│   ├── app/
│   │   ├── main.py, config.py  App setup and every setting
│   │   ├── routers/            auth, oauth, drives, applicants, applicant_admin,
│   │   │                       interviews, analytics, audit, team,
│   │   │                       notifications, webhooks
│   │   ├── services/           Business logic: auth, email and outbox, storage,
│   │   │                       résumé queue, rate limits, audit, cascade deletes
│   │   ├── integrations/       HTTP clients for the AI/ML services
│   │   └── models/             MongoDB documents and API schemas
│   ├── scripts/                One-off PostgreSQL → MongoDB migration
│   ├── tests/                  pytest suite
│   ├── requirements.txt        Runtime dependencies (pinned)
│   └── requirements-dev.txt    Test dependencies
│
├── ai-ml/                      All AI/ML code, as independent services
│   ├── interview-ai/           Questions, scoring, screening, résumés, voice,
│   │                           face and phone detection (Render)
│   │   ├── app/                FastAPI service
│   │   ├── artifacts/          ONNX models (YuNet, NanoDet-Plus) and MODELS.md
│   │   └── tests/              pytest suite
│   └── git-analyzer/           Repository analysis (Render)
├── docs/                       Architecture, API, deployment, environment
├── .github/                    CI, PR-title check, release workflow, PR template
├── docker-compose.yml          Local MongoDB and Redis
├── render.yaml                 Render blueprint: API, both AI services, Redis
├── CHANGELOG.md · CONTRIBUTING.md · SECURITY.md
└── LICENSE · THIRD_PARTY_NOTICES.md
```

## Getting started

### Prerequisites

| Tool | Version | Notes |
|:--|:--|:--|
| Node.js | 20.9 or newer | Required by Next.js 16. npm is the package manager. |
| Python | 3.13 | Backend and interview AI. The git analyzer uses 3.11. |
| MongoDB | 7 | Through Docker (below) or a free MongoDB Atlas cluster. |
| Docker | any recent | Optional, for local MongoDB and Redis. |

Redis, S3, Resend and the AI keys are optional for local development:

- Without Redis, rate limits are counted in memory.
- Without S3, file uploads return `503`; the rest of the app works.
- Without Resend, emails are skipped: only the recipient (masked) and subject
  are logged. Signing up needs the emailed confirmation link, so set up
  Resend (below) or Google/GitHub sign-in to create your first account.
- Without Gemini or Groq, interviews use fixed questions and a completion score.

### 1. Clone

```bash
git clone https://github.com/im-shourya/RECURIT.AI.git
cd RECURIT.AI
```

### 2. Start MongoDB and Redis

```bash
docker compose up -d
```

This starts MongoDB 7 on `localhost:27017` and Redis 7 on `localhost:6379`,
bound to your machine only. Skip it if you use Atlas.

### 3. Backend

```bash
cd backend
python3.13 -m venv venv
source venv/bin/activate            # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                # defaults work with the local MongoDB
uvicorn app.main:app --reload --port 8000
```

The API runs at <http://localhost:8000>, with interactive docs at
<http://localhost:8000/docs>.

### 4. Frontend

In a second terminal:

```bash
cd frontend
npm install
cp .env.example .env.local          # points at http://localhost:8000
npm run dev
```

Open <http://localhost:3000> and register an organisation. Registration
emails a confirmation link, so for local sign-up set `RESEND_API_KEY` and
`RESEND_FROM_EMAIL` in `backend/.env`. Without a verified domain, use
Resend's test sender `onboarding@resend.dev`, which only delivers to your own
Resend account's address, and register with that address. Or
configure Google or GitHub sign-in ([docs/ENVIRONMENT.md](docs/ENVIRONMENT.md#sessions-and-sign-in)).
Then complete the organisation profile and create a drive.

### 5. AI services (optional)

Without them the app works with fixed questions, typed answers and a
completion score. To run them, see
[ai-ml/interview-ai](ai-ml/interview-ai/README.md#run-locally) (port 8002) and
[ai-ml/git-analyzer](ai-ml/git-analyzer/README.md) (port 8001), then set
`INTERVIEW_AI_URL`, `GIT_ANALYZER_URL` and `GIT_ANALYZER_API_KEY` in
`backend/.env`. Model keys (`GEMINI_API_KEY`, `GROQ_API_KEY`) go in the AI
services' `.env` files, never the backend's.

## Environment variables

Each service has a commented template. Copy it and fill in what you need:

| Service | Template | Local file |
|:--|:--|:--|
| Backend | `backend/.env.example` | `backend/.env` |
| Frontend | `frontend/.env.example` | `frontend/.env.local` |
| Interview AI | `ai-ml/interview-ai/.env.example` | `ai-ml/interview-ai/.env` |
| Git analyzer | `ai-ml/git-analyzer/.env.example` | `ai-ml/git-analyzer/.env` |

The most important ones:

| Variable | Service | Sensitive | Purpose |
|:--|:--|:--|:--|
| `MONGODB_URL` | Backend | Yes | MongoDB connection string |
| `SECRET_KEY` | Backend | Yes | Signs sessions; at least 32 random characters in production |
| `TOTP_ENCRYPTION_KEY` | Backend | Yes | Encrypts two-factor secrets; never rotate casually |
| `REDIS_URL` | Backend | Yes | Shared rate limits; required in production |
| `FRONTEND_URL`, `APP_URL` | Backend | | Public site, for emailed links |
| `CORS_ALLOWED_ORIGINS` | Backend | | Exact frontend origins |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Backend | Key: yes | Email delivery |
| `S3_BUCKET_NAME`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Backend | Keys: yes | File storage |
| `INTERVIEW_AI_URL`, `INTERVIEW_AI_API_KEY` | Backend | Key: yes | Where the interview AI service is, and its shared key |
| `GIT_ANALYZER_URL`, `GIT_ANALYZER_API_KEY` | Backend | Key: yes | Where the git analyzer is, and its shared key |
| `GEMINI_API_KEY`, `GROQ_API_KEY` | AI services | Yes | Model providers; only the AI services hold them |
| `NEXT_PUBLIC_API_URL` | Frontend | | API URL, read at build time |
| `NEXT_PUBLIC_APP_URL` | Frontend | | Public site URL for metadata |

`NEXT_PUBLIC_` values are sent to every browser, so never put a secret in
one. The complete list, with defaults: [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md).

## Development commands

**Frontend** (`cd frontend`):

| Command | Does |
|:--|:--|
| `npm install` | Install dependencies (`npm ci` for a clean install from the lockfile) |
| `npm run dev` | Start the dev server on port 3000 |
| `npm run build` | Production build; also type-checks |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (Vitest) |
| `npx tsc --noEmit` | Type-check only |

**Backend** (`cd backend`, with the virtual environment active):

| Command | Does |
|:--|:--|
| `pip install -r requirements.txt` | Install runtime dependencies |
| `pip install -r requirements-dev.txt` | Install test dependencies |
| `uvicorn app.main:app --reload --port 8000` | Start the API with reload |
| `python -m pytest -q` | Run the test suite |

**Local services:** `docker compose up -d` and `docker compose down`.

## API

The API is grouped as:

- **Accounts** (`/api/auth`): register, verify email, sign in, two-factor,
  profile and logo, password change and reset, organisation switching, Google
  and GitHub sign-in.
- **Recruiter endpoints** (`/api/drives`, `/api/applicants`, `/api/team`,
  `/api/audit`, `/api/analytics`, `/api/notifications`): authenticated with the
  session cookie, scoped to the caller's organisation and checked by role.
- **Candidate endpoints** (`/api/apply`, `/api/submit`, `/api/status`,
  `/api/interview`): reached through random link tokens, and rate-limited.
- **Webhooks** (`/api/webhooks/resend`): signed Resend bounce and complaint
  events.
- **Health** (`/health`): checks the database, for the host's health check.

Errors return `{"detail": "…"}` with a standard HTTP status; `429` includes
`Retry-After`.

Every endpoint, with its access level, body, response and rate limit:
[docs/API.md](docs/API.md). A running API also serves OpenAPI docs at `/docs`
outside production.

## Deployment

| Part | Host | How |
|:--|:--|:--|
| Frontend | Vercel | Import with root directory `frontend`; set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_URL`. |
| API, AI services and Redis | Render | One Blueprint from `render.yaml` creates `recruit-ai-api`, `recruit-ai-interview` and `recruit-ai-git-analyzer` (each with its own root folder and build filter) and Redis; fill in the `sync: false` values. |
| Database | MongoDB Atlas | Connection string in `MONGODB_URL`. |
| Files | AWS S3 | Private bucket, IAM user limited to it, 60-day expiry on `snapshots/`. |
| Email | Resend | Verified sending domain, API key, webhook for bounces and complaints. |

Merges to `main` deploy to Vercel, and each Render service rebuilds only when its own folder changed. The release
workflow tags a version. Step-by-step setup for every service, the S3 IAM
policy, CI/CD and rollback: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Testing

| Suite | Command | Covers |
|:--|:--|:--|
| Backend | `cd backend && python -m pytest -q` | API routes, organisation isolation, roles, auth and two-factor, rate limits, uploads, email outbox, interview flow, résumé queue, the AI clients and their fallbacks |
| Interview AI | `cd ai-ml/interview-ai && pytest` | Prompts and parsing, provider fallback, résumé reading and scrubbing, face and phone detection, model checksums, the HTTP API |
| Contract | see [backend/README.md](backend/README.md#tests) | The backend client against a running interview AI service |
| Frontend | `cd frontend && npm test` | Voice-activity detection for spoken answers |
| Git analyzer | `cd ai-ml/git-analyzer && pytest --no-cov` | API endpoints, auth, CORS, GitHub client |

CI runs every suite, the frontend lint and the production build on every pull
request. The backend job installs only backend packages, which proves the API
runs without ML dependencies.

Limitations:

- The backend runs against `mongomock-motor`, an in-memory MongoDB. It does
  not enforce unique indexes, so those tests check that the indexes are
  declared.
- External services (S3, Resend, Gemini, Groq, GitHub) are mocked. Test them
  against real accounts before a release.
- There are no browser end-to-end tests yet.
- The git analyzer's `pytest.ini` requires 70% coverage, which the suite does
  not reach yet, so CI runs it with `--no-cov`.

## Security

- Secrets come only from environment variables; `.env` files are ignored by
  git. The API refuses to start in production with a weak `SECRET_KEY`.
- Sessions are `httpOnly`, `SameSite=Lax` cookies, with a required
  `X-Requested-With` header on writes against cross-site request forgery.
- Every query is scoped to the caller's organisation, and roles are checked on
  the server.
- Uploads are allowlisted by type, capped by size, stored privately under
  server-generated names, and read through links that expire after five
  minutes.
- Candidate links use 256-bit random tokens and are rate-limited.

**Found a vulnerability?** Do not open a public issue. Follow
[SECURITY.md](SECURITY.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the branch and commit conventions,
the checks to run, and how pull-request titles decide the release version.
In short: branch from `main`, use Conventional Commits, keep pull requests
small, and make sure CI passes.

## License

**Proprietary. All rights reserved.** See [LICENSE](LICENSE).

The source code is public to read, but no licence is granted to use, copy,
modify, distribute or host it without written permission from the copyright
holder. Third-party components keep their own licences; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Copyright

Copyright (c) 2026 Shourya Parashar. RECRUIT.AI is the name of the product.

Third-party libraries, models, fonts and icons belong to their respective
owners and are used under their licences, listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Product names such as
Next.js, FastAPI, MongoDB, AWS, Resend, Gemini and Groq are trademarks of their
owners.

## Acknowledgements

RECRUIT.AI is built on the work of these projects and services, among others:

- **Frameworks:** [Next.js](https://nextjs.org/), [React](https://react.dev/),
  [FastAPI](https://fastapi.tiangolo.com/), [Pydantic](https://docs.pydantic.dev/),
  [Beanie](https://beanie-odm.dev/)
- **Interface:** [Tailwind CSS](https://tailwindcss.com/),
  [shadcn/ui](https://ui.shadcn.com/), [Radix UI](https://www.radix-ui.com/),
  [Framer Motion](https://motion.dev/), [Recharts](https://recharts.org/),
  [Lucide](https://lucide.dev/) icons, [Inter](https://rsms.me/inter/) and
  [JetBrains Mono](https://www.jetbrains.com/lp/mono/) fonts
- **Models:** [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet)
  and [NanoDet-Plus](https://github.com/RangiLyu/nanodet) from the
  [OpenCV Zoo](https://github.com/opencv/opencv_zoo), run with
  [OpenCV](https://opencv.org/)
- **Services:** [MongoDB Atlas](https://www.mongodb.com/atlas),
  [Resend](https://resend.com/), [Google Gemini](https://ai.google.dev/),
  [Groq](https://groq.com/), [Vercel](https://vercel.com/),
  [Render](https://render.com/)

The full list, with versions and licences, is in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Contact and support

- **Repository:** <https://github.com/im-shourya/RECURIT.AI>
- **Bugs and feature requests:** [GitHub issues](https://github.com/im-shourya/RECURIT.AI/issues)
- **Security reports:** see [SECURITY.md](SECURITY.md)
- **Support and licensing:** support@shouryaparashar.in
- **Maintainer:** [Shourya Parashar](https://shouryaparashar.in)
