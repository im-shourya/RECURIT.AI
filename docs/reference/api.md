# API reference

The backend is a FastAPI application. This page lists every endpoint. For
exact field types and limits, run the API locally and open the generated
OpenAPI docs at <http://localhost:8000/docs> (not served when
`ENVIRONMENT=production`). Request and response models live in
`backend/app/models/schemas.py`.

## Conventions

**Base URL.** All endpoints are under `/api`. Browsers call `/api/*` on the
frontend's own origin, and Next.js forwards the call to the API (see
[Architecture](../explanation/architecture.md#sessions)). Other clients can call the API
directly.

**Format.** JSON in and out, unless noted as multipart (file uploads). Dates
are ISO 8601. IDs are UUIDs.

**Authentication.** Organisation endpoints accept either:

- the `recruit_session` cookie set by sign-in. Every write (`POST`, `PATCH`,
  `DELETE`) made with the cookie must also send `X-Requested-With: fetch`,
  which blocks cross-site request forgery; or
- `Authorization: Bearer <token>`, for non-browser clients.

Candidate endpoints need no account. They are reached through a random token
in the URL (the apply, submit, status or interview link).

**Access levels** used in the tables:

| Level | Who |
|:--|:--|
| Public | Anyone. |
| Token | Anyone holding the candidate link. |
| Member | Any signed-in user of the organisation (owner, admin or member). |
| Admin | Owner or admin. |
| Owner | Owner only. |

Every organisation endpoint only sees the caller's own organisation's data.
A record belonging to another organisation returns `404`, not `403`.

**Errors.** Errors return a JSON body with a `detail` field:

```json
{ "detail": "Interview not found or link is invalid" }
```

| Status | Meaning |
|:--|:--|
| `400` | The request is not allowed in the current state (for example a closed drive), or the file type is not allowed. |
| `401` | Not signed in, or the session expired. |
| `403` | Signed in, but the role is not allowed to do this. |
| `404` | Not found, or not in your organisation. |
| `409` | Conflicts with existing data. |
| `410` | The link has expired. |
| `413` | The upload is too large. |
| `422` | Validation failed. `detail` is a list of `{loc, msg, type}` entries. |
| `429` | Rate limit reached. The `Retry-After` header gives the seconds to wait. |
| `502` | Object storage failed to store a file or sign a link. Try again. |
| `503` | A required service is not configured, for example file storage. |

**Rate limits** are per client IP, or per link token on candidate
endpoints. They are listed with each endpoint as *requests per window*.

## Health

| Method | Path | Access | Description |
|:--|:--|:--|:--|
| GET | `/` | Public | Service name, status and version. |
| GET | `/health` | Public | `200 {"status":"healthy"}` when MongoDB answers, else `503 {"status":"degraded"}`. Used by Render's health check. |

## Accounts and sign-in: `/api/auth`

| Method | Path | Access | Body → Response | Limit |
|:--|:--|:--|:--|:--|
| POST | `/auth/register` | Public | `{name, email, password, description?, domain_tags?, logo_url?}` → `202`. Emails a confirmation link; nothing is created until it is used. | 5/hour |
| POST | `/auth/verify-email` | Public | `{token}` → `201` organisation profile, signed in | 10/hour |
| POST | `/auth/login` | Public | `{email, password}` → organisation profile, or a two-factor challenge. Five failures lock the account for 15 minutes. | 10/5 min |
| POST | `/auth/login/2fa` | Public | `{code}` (authenticator or recovery code) → organisation profile | 10/5 min |
| POST | `/auth/logout` | Public | → `204`, clears the cookie | 30/5 min |
| GET | `/auth/me` | Member | → organisation profile | |
| PATCH | `/auth/me` | Admin | profile fields → organisation profile | |
| POST | `/auth/me/logo` | Admin | multipart `file` (png, jpg, svg, webp; up to 2MB) → organisation profile | |
| DELETE | `/auth/me/logo` | Admin | → organisation profile | |
| POST | `/auth/switch` | Member | `{org_id}` → profile of the other organisation | 30/5 min |
| POST | `/auth/change-password` | Member | `{current_password, new_password}` → `204` | |
| POST | `/auth/forgot-password` | Public | `{email}` → `204` whether or not the address exists | 5/hour |
| POST | `/auth/reset-password` | Public | `{token, new_password}` → `204` | 10/hour |
| POST | `/auth/2fa/setup` | Member | → `{secret, otpauth_uri, setup_token}` for an authenticator app | 10/5 min |
| POST | `/auth/2fa/enable` | Member | `{code, setup_token, password}` → recovery codes (shown once) | 10/5 min |
| POST | `/auth/2fa/disable` | Member | `{password, code}` → `204` | 10/5 min |
| DELETE | `/auth/me` | Owner | `{current_password, confirm}` → `204`, deletes the organisation and all its data | |

### Sign in with Google or GitHub: `/api/auth/oauth`

| Method | Path | Access | Description | Limit |
|:--|:--|:--|:--|:--|
| GET | `/auth/oauth/providers` | Public | Which providers are configured. | 60/min |
| GET | `/auth/oauth/{provider}/start` | Public | Redirects to Google or GitHub. | 30/5 min |
| GET | `/auth/oauth/{provider}/callback` | Public | Provider redirect target. Signs in, or starts a sign-up. | 30/5 min |
| GET | `/auth/oauth/signup` | Public | The pending sign-up (name and email from the provider). | 30/5 min |
| POST | `/auth/oauth/signup` | Public | `{name}` (organisation name) → `201` organisation profile. | 5/hour |

## Drives: `/api/drives`

| Method | Path | Access | Body → Response |
|:--|:--|:--|:--|
| POST | `/drives` | Admin | `{name, domain, task_type: "task"\|"github", task_description?, question_level?: "beginner"\|"intermediate"\|"advanced", apply_deadline, task_deadline?, auto_invite?}` → `201` drive. The organisation profile must be complete. |
| GET | `/drives` | Member | → list of drives |
| GET | `/drives/{drive_id}` | Member | → drive with applicant counts |
| PATCH | `/drives/{drive_id}` | Admin | changed fields → drive |
| PATCH | `/drives/{drive_id}/status` | Admin | `{status: "active"\|"closed"}` → drive |
| DELETE | `/drives/{drive_id}` | Owner | → `204`, deletes the drive's applicants and files |
| GET | `/drives/{drive_id}/applicants` | Member | → applicants of the drive |

## Candidate endpoints (no account)

| Method | Path | Access | Body → Response | Limit |
|:--|:--|:--|:--|:--|
| GET | `/apply/{link_token}` | Token | → public drive details for the apply form | 120/hour |
| POST | `/apply/{link_token}` | Token | multipart: `payload` (JSON `{name, email, confirm_age: true, github_url, linkedin_url, website_url?, reg_no?, skills?, primary_domain?}`; `confirm_age` must be `true`, else `422`) and `resume` (PDF or .docx, up to 5MB) → `201` | 10/hour |
| POST | `/submit/{submit_token}` | Token | `{file_url?, github_url?, description?}` → `201` submission | 10/hour |
| POST | `/submit/{submit_token}/upload` | Token | multipart `file` (pdf, zip, doc, docx, png, jpg, txt, md; up to 10MB) → `{file_url, filename}` | 10/hour |
| GET | `/status/{submit_token}` | Token | → the candidate's own status, deadlines and `grievance_email` | 120/hour |
| GET | `/status/{submit_token}/export` | Token | → JSON copy of all the candidate's data (no storage keys or tokens); audited | 10/hour |
| POST | `/status/{submit_token}/correction` | Token | `{message}` (5-2000 chars) → `202`; the organisation is notified; audited | 10/hour |
| POST | `/status/{submit_token}/erasure` | Token | → `204`; deletes the application and its files; organisation notified without the name; audited | 10/hour |

### Interview: `/api/interview/{token}`

| Method | Path | Access | Body → Response | Limit |
|:--|:--|:--|:--|:--|
| GET | `/interview/{token}` | Token | → interview configuration. `410` once the link expires. | 60/hour |
| POST | `/interview/{token}/start` | Token | → first prompt | 10/hour |
| POST | `/interview/{token}/answer` | Token | `{answer_text?, question_text?, round_name?, intent?}` → the next prompt (a question, a follow-up, or the closing) | 60/hour |
| POST | `/interview/{token}/end` | Token | `{}` → completion summary | 10/hour |
| POST | `/interview/{token}/event` | Token | `{type, detail?}` integrity event (tab switch, fullscreen exit, extra screen…) → `204` | 300/hour |
| GET | `/interview/{token}/question-audio` | Token | → spoken audio of the current prompt | 40/hour |
| POST | `/interview/{token}/transcribe` | Token | multipart `file` (recorded answer) → transcribed text | 30/hour |
| POST | `/interview/{token}/snapshot?kind=camera\|screen` | Token | multipart `file` (JPEG, up to 1MB) → `204`. Faces and phones are counted by the interview AI service; `503` while it is unavailable (nothing is stored). | 150/hour |

## Applicants: `/api/applicants`

| Method | Path | Access | Body → Response | Limit |
|:--|:--|:--|:--|:--|
| GET | `/applicants?drive_id=&status=&q=&limit=50&offset=0` | Member | → array of applicants. `limit` is 1-200. The total is in the `X-Total-Count` header. `status` is one of `applied, task_sent, submitted, interview_sent, interviewed, selected, rejected`. | |
| GET | `/applicants/export` | Member | → CSV, up to 10,000 rows. Audited. | 10/hour |
| GET | `/applicants/{id}` | Member | → applicant with submission, résumé summary and email log | |
| GET | `/applicants/{id}/submission-file` | Member | → `{url, expires_in_seconds}`, a signed link valid 5 minutes | |
| GET | `/applicants/{id}/resume-file` | Member | → `{url}` signed link to the original résumé | |
| GET | `/applicants/{id}/recording-file` | Member | → `{url}`. Legacy: interviews no longer record video. | |
| GET | `/applicants/{id}/snapshots` | Member | → signed links to interview photos and screenshots | |
| GET | `/applicants/{id}/interview` | Member | → transcript, scores, rationale and integrity flags | |
| POST | `/applicants/{id}/invite` | Admin | → applicant, interview invitation emailed | |
| POST | `/applicants/{id}/decision` | Admin | `{decision: "selected"\|"rejected"}` → result; the candidate is emailed | |
| POST | `/applicants/bulk-decision` | Admin | `{applicant_ids: [up to 100], decision}` → `{updated, skipped, status}` | |
| POST | `/applicants/{id}/resend-email` | Admin | `{type: "applied"\|"task"\|"interview"\|"result"}` → `204` | |
| DELETE | `/applicants/{id}` | Owner | → `204`, erases the applicant and their stored files | |

`GET /api/interview/{token}/detail` (Member) returns the same interview detail
by interview token.

## Team, audit, analytics and notifications

| Method | Path | Access | Body → Response |
|:--|:--|:--|:--|
| GET | `/team` | Member | → members of the organisation |
| POST | `/team` | Owner | `{email, name?, role?: "admin"\|"member"}` → `201` member, invitation emailed |
| PATCH | `/team/{user_id}` | Owner | `{role}` → member |
| DELETE | `/team/{user_id}` | Owner | → `204` |
| GET | `/audit` | Member | → audit entries. Members see decisions and drives; team and account entries are for admins and owners. |
| GET | `/analytics/dashboard` | Member | → counts by status, by drive and over time |
| GET | `/notifications` | Member | → notifications and unread count |
| POST | `/notifications/read-all` | Member | → `204` |
| POST | `/notifications/{id}/read` | Member | → `204` |

## Webhooks

| Method | Path | Access | Description | Limit |
|:--|:--|:--|:--|:--|
| POST | `/webhooks/resend` | Signed | Resend `email.bounced` and `email.complained` events, verified with `RESEND_WEBHOOK_SECRET`. Unsigned or unconfigured calls are rejected. | 300/min |

## Internal AI services

Two services under `ai-ml/` are called **only by the backend**, never by
browsers, with the shared key in `X-Api-Key` and the backend's `X-Request-ID`.
They are not part of the public API.

### Interview AI (`ai-ml/interview-ai`)

JSON answers are `{"result": …}`; `null` means "no AI result", and the backend
falls back (fixed questions, completion score, typed answers).

| Method | Path | Body | Result |
|:--|:--|:--|:--|
| GET | `/health` | | `{"status":"ok"}` (no key) |
| POST | `/v1/interview/questions` | `{drive, candidate, repo_summary?, resume?}` | ten `{round, text}` or `null` |
| POST | `/v1/interview/follow-up` | `{question, answer}` | a question or `null` |
| POST | `/v1/interview/score` | `{transcript}` | `{intro, project, domain: {score, reason}}` or `null` |
| POST | `/v1/screening/fit` | `{drive, candidate}` | `{fit, reason}` or `null` |
| POST | `/v1/resume/extract` | multipart `file`, `ext`, `name` | scrubbed text; `422` unreadable |
| POST | `/v1/resume/parse` | `{drive, text}` | `{parsed, ats, note}` or `null` |
| POST | `/v1/voice/speak` | `{text}` | `audio/wav`, or `204` |
| POST | `/v1/voice/transcribe` | multipart `file`, `domain` | text or `null` |
| POST | `/v1/vision/snapshot` | multipart JPEG ≤1MB | `image/jpeg` + `X-Faces`, `X-Phones`; `422` undecodable |

Errors: `401` wrong or missing key, `503` service has no key outside
development, `413` file too large, `422` invalid input. Full field list:
[ai-ml/interview-ai/README.md](../../ai-ml/interview-ai/README.md#api-v1).

### Git analyzer (`ai-ml/git-analyzer`)

The backend uses `POST /api/analyze-repo`, `GET /api/status/{repo_id}` and
`GET /api/analysis/{repo_id}`. The service also offers `/api/ask`,
`/api/compare`, `/api/code-quality/{repo_id}`, `/ws/analysis/{repo_id}` and
`/api/health`; see [ai-ml/git-analyzer/README.md](../../ai-ml/git-analyzer/README.md).
