# Backend

The backend is the main API. It handles accounts, drives, candidates, interviews
and email, and it's the only part that can reach the database.

It's written in Python with FastAPI. To run it, see
[backend/README.md](../../backend/README.md#run-locally).

## What happens when a request arrives

1. `main.py` gives the request an ID, so you can follow it through the logs.
2. A **router** checks who is calling, whether they're allowed, and how often.
3. Pydantic checks the data. Anything malformed gets a `422` error.
4. The router or a **service** does the work.
5. The answer goes back as JSON with security headers.

Every database query for a recruiter also filters by their organisation
(`org_id`). **Forgetting this would show one company another company's
candidates**, so check it first in any review.

## Routers: the endpoints

In `backend/app/routers/`. Each handles one area of the
[API](api.md).

| File | Address | What it does |
|:--|:--|:--|
| `auth.py` | `/api/auth` | Sign-up, sign-in, passwords, two-factor, organisation profile |
| `oauth.py` | `/api/auth/oauth` | Sign-in with Google and GitHub |
| `drives.py` | `/api/drives` | Create, edit, close and delete drives |
| `applicants.py` | `/api/apply`, `/submit`, `/status` | What candidates do: apply, send work, control their data |
| `applicant_admin.py` | `/api/applicants` | What recruiters do: review, invite, decide, export, erase |
| `interviews.py` | `/api/interview` | Runs the interview |
| `team.py` | `/api/team` | Invite and manage teammates |
| `audit.py` | `/api/audit` | Lists recorded actions |
| `analytics.py` | `/api/analytics` | Dashboard numbers |
| `notifications.py` | `/api/notifications` | The bell |
| `webhooks.py` | `/api/webhooks` | Hears from Resend when an email bounces |

## Services: the logic

In `backend/app/services/`.

| File | What it does |
|:--|:--|
| `auth_service.py` | Passwords, sessions, two-factor codes and role checks |
| `oauth.py` | Talks to Google and GitHub. Trusts only verified email addresses |
| `email_service.py` | Sends email through Resend |
| `email_templates.py` | The wording and design of each email |
| `email_outbox.py` | Saves each email before sending and retries failures. Also runs the background jobs |
| `storage_service.py` | Uploads files to S3 and makes short-lived links |
| `resume.py` | Queues résumés for reading and deletes old ones |
| `cascade.py` | Deletes records together with everything that belongs to them |
| `audit.py` | Records who did what |
| `notifications.py` | Adds items to the bell |
| `rate_limit.py` | Limits how often someone can call an endpoint |

## Integrations: the AI services

In `backend/app/integrations/`.

| File | Talks to |
|:--|:--|
| `interview_ai.py` | The interview AI: questions, scores, résumés, voice, photos |
| `git_analyzer.py` | The git analyzer: candidates' repositories |

If an AI service is down, these return `None` instead of failing, and the
backend [carries on without AI](../explanation/architecture.md#aiml-services).

## Other files

| File | What it does |
|:--|:--|
| `main.py` | Starts the app and registers the routers |
| `config.py` | Holds every [setting](environment.md) |
| `db.py` | Connects to MongoDB, creates indexes and runs migrations |
| `models/documents.py` | Defines the [database](database.md) |
| `models/schemas.py` | Defines what each endpoint accepts and returns |
| `security_headers.py` | Adds browser protections to every reply |
| `logging_config.py` | Formats the logs |
| `error_tracking.py` | Sends crashes to Sentry, if you set it up |

## Background jobs

The backend has no separate worker. One loop inside it runs every 60 seconds
(`OUTBOX_SWEEP_INTERVAL_SECONDS`) and, in order:

1. retries unsent email,
2. closes drives past their deadline,
3. starts and checks repository analyses,
4. runs waiting fit checks,
5. reads waiting résumés,
6. deletes résumé files 90 days after their drive closes, and
7. deletes interview photos after 60 days.

If one job crashes, the jobs after it wait for the next minute. Look for
`outbox sweeper iteration failed` in the logs.

## Roles

| Role | Can |
|:--|:--|
| Member | Review candidates and export them |
| Admin | Also create drives, invite and decide |
| Owner | Also manage the team and delete things |

`require_role` in `auth_service.py` enforces this. Hiding a button in the
website isn't protection.

## Add an endpoint

1. Define its input and output in `models/schemas.py`.
2. Add it to the right router. Use `require_role` for recruiters and `RateLimit` for anything public.
3. Filter every query by the caller's `org_id`.
4. If it's an important action, record it with `audit.record`.
5. Test it, **including that another organisation can't use it** (copy from `tests/test_org_isolation.py`).
6. Add it to the [API reference](api.md).

## Test it

```bash
cd backend
source venv/bin/activate
pip install -r requirements-dev.txt
python -m pytest -q
```

You don't need a database, internet or keys.
