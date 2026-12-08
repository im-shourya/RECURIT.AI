# Deploy RECRUIT.AI

Use this to set up production for the first time, or to
[roll back](#rolling-back) a bad release.

Production runs from `main` on these hosts:

| Part | Host | Config |
|:--|:--|:--|
| Frontend | Vercel | `frontend/vercel.json`, `frontend/next.config.mjs` |
| Backend API and Redis | Render (`recruit-ai-api`, `recruit-ai-redis`) | `render.yaml` |
| Interview AI | Render (`recruit-ai-interview`, free) | `render.yaml`, `ai-ml/interview-ai/` |
| Git analyzer | Render (`recruit-ai-git-analyzer`, free) | `render.yaml`, `ai-ml/git-analyzer/` |
| Database | MongoDB Atlas | connection string in Render |

Plus external services: an S3 bucket, Resend for email, and Gemini and/or Groq
for AI. Every variable is described in [Environment variables](../reference/environment.md).

Order: database → Render Blueprint (all three services) → frontend → webhooks
and OAuth callbacks.

## 1. MongoDB Atlas

1. Create a cluster and a database user with read and write access to one
   database (default name `recruit_ai`).
2. Under **Network Access**, allow Render's outbound addresses. On Render plans
   without static outbound IPs that means `0.0.0.0/0`, which makes the
   database password the only protection, so use a long random one.
3. Copy the `mongodb+srv://…` connection string for `MONGODB_URL`.

No migration step is needed: indexes are created when the API starts.

## 2. Render: API, AI services and Redis

1. In Render, **New → Blueprint**, and select this repository. `render.yaml`
   creates:

   | Service | Root | Start | Health | Python |
   |:--|:--|:--|:--|:--|
   | `recruit-ai-api` | `backend` | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` | `/health` | 3.13.5 |
   | `recruit-ai-interview` | `ai-ml/interview-ai` | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` | `/health` | 3.13.5 |
   | `recruit-ai-git-analyzer` | `ai-ml/git-analyzer` | `uvicorn main:app --host 0.0.0.0 --port $PORT` | `/api/health` | 3.11.11 |
   | `recruit-ai-redis` | | | | |

   Each builds with `pip install -r requirements.txt` from its own folder and
   rebuilds only when that folder changes (`rootDir` and `buildFilter`).
2. Render generates `SECRET_KEY` and `TOTP_ENCRYPTION_KEY` for the API, and an
   API key for each AI service (`INTERVIEW_AI_API_KEY`, `GITANALYSER_API_KEY`).
   The API reads the AI keys from those services (`fromService`). Check the
   API's `INTERVIEW_AI_API_KEY` and `GIT_ANALYZER_API_KEY` are filled after the
   first sync; if not, copy them from the AI services by hand. Never regenerate
   `SECRET_KEY` (signs everyone out) or `TOTP_ENCRYPTION_KEY` (breaks every
   user's two-factor sign-in).
3. Fill in every value marked `sync: false`:

   | Service | Variable | Value |
   |:--|:--|:--|
   | API | `MONGODB_URL` | Atlas connection string |
   | API | `FRONTEND_URL`, `APP_URL` | The public site, e.g. `https://recruitai.shouryaparashar.in` |
   | API | `CORS_ALLOWED_ORIGINS` | The same origin (comma-separate any others) |
   | API | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `SUPPORT_EMAIL` | See [Resend](#4-resend) |
   | API | `RESEND_WEBHOOK_SECRET` | After step 4 |
   | API | `S3_BUCKET_NAME`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | See [S3](#3-aws-s3) |
   | API | `INTERVIEW_AI_URL` | The interview service's URL, e.g. `https://recruit-ai-interview.onrender.com` |
   | API | `GIT_ANALYZER_URL` | The git analyzer's URL, e.g. `https://recruit-ai-git-analyzer.onrender.com` |
   | API | `GOOGLE_*`, `GITHUB_*`, `SENTRY_DSN` | Optional, see [OAuth](#6-sign-in-with-google-and-github) |
   | Interview AI | `GEMINI_API_KEY`, `GROQ_API_KEY` | At least one, for AI interviews and voice |
   | Git analyzer | `GEMINI_API_KEY` | Required for analysis |
   | Git analyzer | `GITHUB_TOKEN` | Optional, higher GitHub rate limits |

   The URLs are public HTTPS addresses: free instances cannot receive Render
   private-network traffic, so the API calls them over HTTPS with the shared
   key.
4. The blueprint sets `ENVIRONMENT=production` on all three, plus
   `TRUST_PROXY_HEADERS=true` and `TRUSTED_PROXY_HOPS=2` on the API (Vercel's
   rewrite, then Render's proxy).
5. Check each health endpoint: the API's `/health` returns
   `{"status":"healthy"}`, the interview AI's `/health` and the git analyzer's
   `/api/health` answer `200`.

The API refuses to start in production if `SECRET_KEY` is weak, `REDIS_URL` is
missing, `APP_URL` is local or CORS contains `*`. The error is in the Render
log.

**Free plan.** Both AI services sleep after 15 minutes idle and take about a
minute to wake. The API wakes the interview AI when an apply or interview page
opens, and falls back (fixed questions, typed answers) if a call still times
out. Keep `LOCAL_VOICE` off on 512MB instances.

**Moving from the old setup.** Earlier versions ran GitAnalyser on Railway and
the interview AI inside the API. After this Blueprint is live and both AI
services pass their health checks, point `GIT_ANALYZER_URL` at Render, then
delete the Railway service and the API's old `GEMINI_*`, `GROQ_*`,
`AI_SERVICE_URL` and `GITANALYSER_API_KEY` variables (the old names still work
until then).

## 3. AWS S3

1. Create a bucket in the region you set in `S3_REGION`. Keep **Block all
   public access** on. Objects are written private and read through
   five-minute signed links, so nothing needs to be public, and the bucket
   needs no CORS rule.
2. Create an IAM user (or role) limited to this bucket:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": ["s3:PutObject", "s3:PutObjectAcl", "s3:GetObject", "s3:DeleteObject"],
         "Resource": "arn:aws:s3:::YOUR-BUCKET-NAME/*"
       }
     ]
   }
   ```

   `s3:PutObjectAcl` is needed because uploads set the `private` canned ACL.
   If the bucket's Object Ownership is *Bucket owner enforced* (the default for
   new buckets), confirm with one test upload that S3 accepts it.
3. Add a lifecycle rule that expires the `snapshots/` prefix after 60 days.
   Interview snapshots are not needed after the hiring decision.
4. Put the access key in `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` on
   Render.

For Cloudflare R2, MinIO or another S3-compatible store, also set
`S3_ENDPOINT_URL`.

Without storage configured, file uploads return `503`. Applications still
work: the résumé text is read and parsed, but the original file is not kept.

## 4. Resend

1. Add and verify your sending domain in Resend (the SPF and DKIM DNS records
   it shows). Mail from an unverified domain is rejected.
2. Create an API key with sending access for `RESEND_API_KEY`, and set
   `RESEND_FROM_EMAIL` to an address on the verified domain.
3. Add a webhook to `https://<api-host>/api/webhooks/resend` for the events
   `email.bounced` and `email.complained`. Put its signing secret (`whsec_…`)
   in `RESEND_WEBHOOK_SECRET`.

Without `RESEND_API_KEY` or `RESEND_FROM_EMAIL`, no email is sent: in
production the API logs an error at start-up and records every message as
failed. Failed sends are retried by the outbox sweeper.

## 5. Frontend on Vercel

1. Import the repository into Vercel with **Root Directory** `frontend`.
   Vercel detects Next.js; `vercel.json` sets the framework. Install and build
   use the defaults (`npm install`, `npm run build`).
2. Set, for Production (and Preview if you use it):

   | Variable | Value |
   |:--|:--|
   | `NEXT_PUBLIC_API_URL` | The Render API URL, e.g. `https://recruit-ai-api.onrender.com` |
   | `NEXT_PUBLIC_APP_URL` | The public site URL |
   | `NEXT_PUBLIC_SUPPORT_EMAIL` | Optional |

   These are read at build time, so **redeploy after changing them**.
   `NEXT_PUBLIC_API_URL` sets the `/api` rewrite target and the
   Content-Security-Policy.
3. Add your custom domain, then make sure it matches `FRONTEND_URL`, `APP_URL`
   and `CORS_ALLOWED_ORIGINS` on Render.

## 6. Sign in with Google and GitHub

Optional. Register this callback with each provider, using the public site
URL (the call goes through the frontend's `/api` rewrite so the session cookie
is first-party):

```
<FRONTEND_URL>/api/auth/oauth/google/callback
<FRONTEND_URL>/api/auth/oauth/github/callback
```

- Google: <https://console.cloud.google.com/apis/credentials>, an OAuth client
  of type *Web application*.
- GitHub: <https://github.com/settings/developers>, an OAuth App.

Set both the client ID and secret on Render. A provider's button appears only
when both are set.

## CI/CD

| Workflow | Runs on | Does |
|:--|:--|:--|
| [`ci.yml`](../../.github/workflows/ci.yml) | Pull requests and pushes to `main` | Backend tests (backend packages only), interview AI tests, git analyzer tests (Python 3.11), a contract test of the backend client against a running interview AI, and the frontend lint, unit tests and build. |
| [`pr-title.yml`](../../.github/workflows/pr-title.yml) | Pull requests | Checks the title is a Conventional Commit, blocks assistant attribution, and labels the release the merge will make. |
| [`release.yml`](../../.github/workflows/release.yml) | Pushes to `main` | Works out the SemVer bump from the commits since the last tag, then creates the tag and a GitHub release. |

The flow:

1. Open a pull request. CI runs, and Vercel builds a preview.
2. The maintainer squash-merges into `main`.
3. `release.yml` tags the release. Vercel deploys the frontend; Render rebuilds only the services whose folders changed.
4. Check the health endpoints and load the site.

Before a release, update `CHANGELOG.md`, and set the version in
`backend/app/main.py` and `frontend/package.json` to the version the release
workflow will tag.

## Rolling back

- **Vercel:** promote the previous deployment in the dashboard.
- **Render:** redeploy the previous commit from the service's Events page. Each service rolls back on its own; the backend and the interview AI share the `/v1` contract, so roll both back if a release changed it.
- **Code:** revert the merge commit on `main` with a pull request.

There are no database migrations to undo. Before rolling back across a release
that changed `backend/app/models/documents.py`, check the older code can read
documents written by the newer one.
