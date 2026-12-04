# Deployment

Production runs on four hosts, all deployed from `main`:

| Part | Host | Config |
|:--|:--|:--|
| Frontend | Vercel | `frontend/vercel.json`, `frontend/next.config.mjs` |
| Backend API and Redis | Render | `render.yaml` (Blueprint) |
| GitAnalyser | Railway | `aiml/GitAnalyser/railway.json`, `Procfile`, `runtime.txt` |
| Database | MongoDB Atlas | connection string in Render |

Plus three external services: an S3 bucket, Resend for email, and Gemini
and/or Groq for AI. Every variable is described in
[ENVIRONMENT.md](ENVIRONMENT.md).

Deploy in this order, because each part needs the URL of the one before:
database → GitAnalyser → API → frontend → webhooks and OAuth callbacks.

## 1. MongoDB Atlas

1. Create a cluster and a database user with read and write access to one
   database (default name `recruit_ai`).
2. Under **Network Access**, allow Render's outbound addresses. On Render plans
   without static outbound IPs that means `0.0.0.0/0`, which makes the
   database password the only protection, so use a long random one.
3. Copy the `mongodb+srv://…` connection string for `MONGODB_URL`.

No migration step is needed: indexes are created when the API starts.

## 2. GitAnalyser on Railway (optional)

Skip this to run without repository analysis.

1. Create a Railway service from this repository with root directory
   `aiml/GitAnalyser`. Railway builds it with Nixpacks on Python 3.11
   (`runtime.txt`) and starts `uvicorn main:app --host 0.0.0.0 --port $PORT`.
2. Set `GEMINI_API_KEY`, a long random `GITANALYSER_API_KEY`
   (`openssl rand -hex 32`), and optionally `GITHUB_TOKEN`. Leave
   `ENVIRONMENT` unset or `production`: `development` disables the key check.
3. Note the public URL for the API's `AI_SERVICE_URL`.

GitAnalyser keeps its results in SQLite on the container's disk. They are lost
on redeploy, which only means a repository is analysed again.

## 3. Backend API on Render

1. In Render, **New → Blueprint**, and select this repository. `render.yaml`
   creates:
   - `recruit-ai-api`: a Python web service with root `backend`, build
     `pip install -r requirements.txt`, start
     `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, health check
     `/health`, Python 3.13.5;
   - `recruit-ai-redis`: a Redis instance reachable only inside Render, wired
     to `REDIS_URL`.
2. Render generates `SECRET_KEY` and `TOTP_ENCRYPTION_KEY` once. Do not
   regenerate them: a new `SECRET_KEY` signs everyone out, and a new
   `TOTP_ENCRYPTION_KEY` breaks every user's two-factor sign-in.
3. Fill in every value marked `sync: false`:

   | Variable | Value |
   |:--|:--|
   | `MONGODB_URL` | Atlas connection string |
   | `FRONTEND_URL`, `APP_URL` | The public site, e.g. `https://recruitai.shouryaparashar.in` |
   | `CORS_ALLOWED_ORIGINS` | The same origin (comma-separate any others) |
   | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `SUPPORT_EMAIL` | See [Resend](#5-resend) |
   | `RESEND_WEBHOOK_SECRET` | After step 5 |
   | `S3_BUCKET_NAME`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | See [S3](#4-aws-s3) |
   | `GEMINI_API_KEY`, `GROQ_API_KEY` | At least one, for AI interviews |
   | `AI_SERVICE_URL`, `GITANALYSER_API_KEY` | From step 2, or leave the key empty |
   | `GOOGLE_*`, `GITHUB_*` | Optional, see [OAuth](#7-sign-in-with-google-and-github) |
   | `SENTRY_DSN` | Optional |

4. The blueprint already sets `ENVIRONMENT=production`,
   `TRUST_PROXY_HEADERS=true` and `TRUSTED_PROXY_HOPS=2` (Vercel's rewrite,
   then Render's proxy).
5. Deploy, then check `https://<api-host>/health` returns
   `{"status":"healthy"}`.

The API refuses to start in production if `SECRET_KEY` is weak, `REDIS_URL` is
missing, `APP_URL` is local or CORS contains `*`. The error is in the Render
log.

Keep `LOCAL_VOICE` off on plans with 512MB of RAM. The self-hosted voice needs
about 800MB and `requirements-voice.txt`, which the blueprint does not
install.

## 4. AWS S3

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

## 5. Resend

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

## 6. Frontend on Vercel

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

## 7. Sign in with Google and GitHub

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
| [`ci.yml`](../.github/workflows/ci.yml) | Pull requests and pushes to `main` | Backend `pytest`; frontend `npm ci`, lint, unit tests and build. |
| [`pr-title.yml`](../.github/workflows/pr-title.yml) | Pull requests | Checks the title is a Conventional Commit, blocks assistant attribution, and labels the release the merge will make. |
| [`release.yml`](../.github/workflows/release.yml) | Pushes to `main` | Works out the SemVer bump from the commits since the last tag, then creates the tag and a GitHub release. |

The flow:

1. Open a pull request. CI runs, and Vercel builds a preview.
2. The maintainer squash-merges into `main`.
3. `release.yml` tags the release. Vercel and Render deploy `main`.
4. Check `/health` on the API and load the site.

Before a release, update `CHANGELOG.md`, and set the version in
`backend/app/main.py` and `frontend/package.json` to the version the release
workflow will tag.

## Rolling back

- **Vercel:** promote the previous deployment in the dashboard.
- **Render:** redeploy the previous commit from the service's Events page.
- **Code:** revert the merge commit on `main` with a pull request.

There are no database migrations to undo. Before rolling back across a release
that changed `backend/app/models/documents.py`, check the older code can read
documents written by the newer one.
