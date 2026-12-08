# Environment variables

Every setting the three services read, with its default. Start from the
commented templates:

| Service | Template | Copy to | Read by |
|:--|:--|:--|:--|
| Backend API | `backend/.env.example` | `backend/.env` | `backend/app/config.py` |
| Frontend | `frontend/.env.example` | `frontend/.env.local` | Next.js, at build time |
| Interview AI | `ai-ml/interview-ai/.env.example` | `ai-ml/interview-ai/.env` | `ai-ml/interview-ai/app/config.py` |
| Git analyzer | `ai-ml/git-analyzer/.env.example` | `ai-ml/git-analyzer/.env` | `os.getenv` in the service |

`.env` and `.env*.local` are ignored by git. Never commit real values. In
production, set them in the Render and Vercel dashboards.

**Sensitive** marks a value that grants access to data or an account. Keep it
out of the code, logs, screenshots and frontend variables.

## Backend (`backend/.env`)

Unrecognised variables are ignored. With `ENVIRONMENT=production` the API
refuses to start if `SECRET_KEY` is a placeholder or shorter than 32
characters, if `REDIS_URL` is unset, if `APP_URL` points at localhost, or if
`CORS_ALLOWED_ORIGINS` contains `*`.

### Core

| Variable | Default | Sensitive | Description |
|:--|:--|:--|:--|
| `ENVIRONMENT` | `development` | | `production` turns on the startup checks above, the `Secure` cookie, JSON logs, and hides `/docs`. |
| `LOG_LEVEL` | `INFO` | | Python logging level. |
| `MONGODB_URL` | `mongodb://localhost:27017` | **Yes** | MongoDB connection string (Atlas in production). Contains the database password. |
| `MONGODB_DB` | `recruit_ai` | | Database name. |
| `MONGODB_TIMEOUT_MS` | `5000` | | How long to wait for MongoDB before failing. |
| `REDIS_URL` | `redis://localhost:6379/0` | **Yes** | Shared rate-limit counters. Required in production. |

### Sessions and sign-in

| Variable | Default | Sensitive | Description |
|:--|:--|:--|:--|
| `SECRET_KEY` | placeholder | **Yes** | Signs session tokens. Generate with `openssl rand -hex 32`. Changing it signs everyone out. |
| `ALGORITHM` | `HS256` | | JWT signing algorithm. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `1440` | | Session lifetime. |
| `SESSION_COOKIE_NAME` | `recruit_session` | | Name of the session cookie. |
| `SESSION_COOKIE_SECURE` | unset | | Forces the cookie's `Secure` flag. Unset means on only in production. |
| `TOTP_ENCRYPTION_KEY` | empty | **Yes** | Encrypts authenticator (2FA) secrets. Empty derives it from `SECRET_KEY`. Set once and keep it: changing it disables every user's authenticator. |
| `PASSWORD_RESET_TOKEN_TTL_MINUTES` | `60` | | Password-reset link lifetime. |
| `INVITE_TOKEN_TTL_MINUTES` | `10080` | | Team-invitation link lifetime (7 days). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | empty | Secret: **Yes** | Google sign-in. Shown only when both are set. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | empty | Secret: **Yes** | GitHub sign-in. Shown only when both are set. |

OAuth callback URL to register with each provider:
`<FRONTEND_URL>/api/auth/oauth/<google|github>/callback`.

### URLs and browser access

| Variable | Default | Sensitive | Description |
|:--|:--|:--|:--|
| `FRONTEND_URL` | `http://localhost:3000` | | Base of every link emailed to candidates and users. In production, a local value falls back to `APP_URL`. |
| `APP_URL` | `https://recruitai.shouryaparashar.in` | | Absolute base for the logo and footer links inside emails. |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:3000` | | Exact browser origins, comma-separated. `*` is rejected. |

### Rate limiting

| Variable | Default | Sensitive | Description |
|:--|:--|:--|:--|
| `RATE_LIMIT_ENABLED` | `true` | | Turns rate limiting on or off. |
| `TRUST_PROXY_HEADERS` | `false` | | Read the client IP from `X-Forwarded-For`. Set only behind a proxy you control (Render). |
| `TRUSTED_PROXY_HOPS` | `1` | | Number of proxies in front of the API. `2` on Render behind the Vercel rewrite. |

### Email (Resend)

| Variable | Default | Sensitive | Description |
|:--|:--|:--|:--|
| `RESEND_API_KEY` | empty | **Yes** | Resend API key. Without it, emails are skipped; in production they are recorded as failed. Local sign-up needs it to receive the confirmation link. |
| `RESEND_FROM_EMAIL` | empty | | Sender address, on a domain verified in Resend. |
| `RESEND_FROM_NAME` | `RECRUIT.AI` | | Sender display name. |
| `RESEND_WEBHOOK_SECRET` | empty | **Yes** | Signing secret (`whsec_…`) of the Resend webhook. Unset, the webhook rejects every call. |
| `SUPPORT_EMAIL` | `support@shouryaparashar.in` | | Reply-to address on outgoing mail. |
| `GRIEVANCE_EMAIL` | empty | | Grievance contact shown to candidates (India DPDP Act). Empty uses `SUPPORT_EMAIL`. |
| `EMAIL_LOGO_URL` | empty | | Logo in emails. Empty uses `APP_URL/icon.png`. |
| `OUTBOX_SWEEPER_ENABLED` | `true` | | Runs the in-process retry loop for queued mail. |
| `OUTBOX_SWEEP_INTERVAL_SECONDS` | `60` | | How often the sweeper runs. |
| `OUTBOX_RETRY_DELAY_SECONDS` | `120` | | Wait before a pending message is retried. |

### File storage (S3 or S3-compatible)

Without credentials, upload endpoints return `503` and the rest of the app
works.

| Variable | Default | Sensitive | Description |
|:--|:--|:--|:--|
| `S3_BUCKET_NAME` | `recruit-ai-uploads` | | Bucket name. Keep the bucket private. |
| `S3_REGION` | `ap-south-1` | | Bucket region. |
| `AWS_ACCESS_KEY_ID` | empty | **Yes** | Access key of an IAM user limited to this bucket. |
| `AWS_SECRET_ACCESS_KEY` | empty | **Yes** | Its secret key. |
| `S3_ENDPOINT_URL` | empty | | Endpoint for R2, MinIO or another S3-compatible store. Empty uses AWS. |

### AI/ML services

The backend holds no model keys. It calls the two services in `ai-ml/` over
HTTP; their own settings are listed [below](#interview-ai-ai-mlinterview-aienv).

| Variable | Default | Sensitive | Description |
|:--|:--|:--|:--|
| `INTERVIEW_AI_URL` | empty | | Base URL of the interview AI service, e.g. `https://recruit-ai-interview.onrender.com`. Empty turns AI interviews off: fixed questions, typed answers, completion score. |
| `INTERVIEW_AI_API_KEY` | empty | **Yes** | Sent as `X-Api-Key`. Must equal that service's `INTERVIEW_AI_API_KEY`. |
| `GIT_ANALYZER_URL` | `http://localhost:8001` | | Base URL of the git analyzer. The old name `AI_SERVICE_URL` still works. |
| `GIT_ANALYZER_API_KEY` | empty | **Yes** | Sent as `X-Api-Key`; must equal that service's `GITANALYSER_API_KEY`. Empty turns repository analysis off. The old name `GITANALYSER_API_KEY` still works. |
| `INTERVIEW_TOKEN_TTL_DAYS` | `14` | | How long an interview link stays valid. |

### Error tracking

| Variable | Default | Sensitive | Description |
|:--|:--|:--|:--|
| `SENTRY_DSN` | empty | **Yes** | Sentry project DSN. Empty disables Sentry; the SDK is not even imported. |
| `SENTRY_TRACES_SAMPLE_RATE` | `0.0` | | Share of requests traced. |

## Frontend (`frontend/.env.local`)

`NEXT_PUBLIC_` variables are compiled into the JavaScript sent to every
visitor. **Never put a secret in one.** They are read at build time, so
rebuild (redeploy on Vercel) after changing them.

| Variable | Default | Required | Description |
|:--|:--|:--|:--|
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Yes | Backend base URL. The `/api` rewrite in `next.config.mjs` forwards to it, and the Content-Security-Policy allows it. |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Yes in production | Public site origin for canonical URLs, Open Graph, `robots.txt` and `sitemap.xml`. |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | `support@shouryaparashar.in` | No | Support address shown in the footer. |

## Interview AI (`ai-ml/interview-ai/.env`)

With neither Gemini nor Groq configured, every AI answer is `null` and the
backend uses its fallbacks.

| Variable | Default | Sensitive | Description |
|:--|:--|:--|:--|
| `ENVIRONMENT` | `production` | | `development` or `test` allow calls without a key and show `/docs`. Anything else refuses every call until a key is set. |
| `LOG_LEVEL` | `INFO` | | Python logging level (JSON lines). |
| `INTERVIEW_AI_API_KEY` | empty | **Yes** | Callers must send it as `X-Api-Key`. |
| `GEMINI_API_KEY` | empty | **Yes** | Gemini: questions, scoring, follow-ups, screening, résumé parsing and speech. Tried first. |
| `GEMINI_MODEL` | `gemini-2.5-flash` | | Gemini text model. |
| `GEMINI_TTS_MODEL` | `gemini-2.5-flash-preview-tts` | | Gemini speech model. |
| `GEMINI_TTS_VOICE` | `Kore` | | Gemini voice. |
| `GROQ_API_KEY` | empty | **Yes** | Groq: fallback for text, and Whisper transcription. |
| `GROQ_MODEL` | `openai/gpt-oss-20b` | | Groq text model. |
| `GROQ_STT_MODEL` | `whisper-large-v3-turbo` | | Groq speech-to-text model. |
| `LOCAL_VOICE` | `false` | | Use self-hosted faster-whisper and Kokoro first. Needs `requirements-voice.txt` and about 800MB of RAM. |
| `LOCAL_STT_MODEL` | `base` | | faster-whisper model size. |
| `LOCAL_TTS_VOICE` | `af_heart` | | Kokoro voice. |
| `VOICE_MODEL_DIR` | `~/.cache/recruit-voice` | | Where local voice models are downloaded. |

## Git analyzer (`ai-ml/git-analyzer/.env`)

| Variable | Default | Sensitive | Description |
|:--|:--|:--|:--|
| `GEMINI_API_KEY` | none | **Yes** | Required for AI analysis. |
| `GEMINI_MODEL` | `flash` | | `flash` or `pro`. |
| `GITHUB_TOKEN` | empty | **Yes** | Optional. Raises GitHub API rate limits. |
| `GITANALYSER_API_KEY` | empty | **Yes** | Callers must send it as `X-Api-Key`. Unset, protected endpoints return `503` unless `ENVIRONMENT` is `development` or `test`. |
| `ANALYSIS_RETENTION_DAYS` | `30` | | Analyses older than this are deleted with all their rows, at start-up and daily. |
| `ENVIRONMENT` | unset | | `development` or `test` allow open access without a key. |
| `CORS_ALLOWED_ORIGINS` | empty | | Browser origins allowed to call the API, comma-separated. `*` is refused. |
| `PORT` | `8000` | | Port when run with `python main.py`. Render sets it, and its start command passes it to `uvicorn`. |
