# Changelog

All notable changes to RECRUIT.AI are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.5.1] - 2026-12-08

### Changed

- **Documentation reorganised.** A shorter README, guides for recruiters and
  candidates, and `docs/` sorted into guides, how-to, reference and
  explanation. CI now checks links between documents, and issues have
  templates.

### Fixed

- **Public pages match what the product does.** Interview invitations can be
  automatic when the recruiter chooses; nobody is selected or rejected
  automatically. The interview needs a camera and takes up to 30 minutes, and
  there is no video recording.
- Deleting a drive now also deletes the emails queued for or sent to its
  candidates.

## [1.5.0] - 2026-12-07

### Added

- **Applications ask for GitHub and LinkedIn.** Both are required on every
  drive, with an optional website or portfolio. Addresses are checked
  (LinkedIn must be on linkedin.com, scripts and other schemes are refused)
  and shown as links on the candidate page and in the candidate's data export.
- **Dashboard redesign.** A sidebar with a separate "New drive" action and a
  lime active state; a "Needs you" card that lists the candidates waiting for
  review or a decision, each one click away; a detailed applications chart
  with a 7 and 30 day range; a segmented completion gauge; bold stat tiles.
- **Team page:** summary tiles, filter tabs, search, and a table with role,
  status, joined and last active.
- **Settings page:** a section menu, one panel per section and a save bar that
  stays in reach.
- `GET /api/analytics/dashboard?days=30` for a month of daily applications
  (default 7; other values are refused).
- The candidate list opens pre-filtered with `?status=submitted` and similar.
- Local sample data: `scripts/seed_local.py` creates an owner, drives,
  applicants at every stage, teammates and notifications, and refuses to run
  against anything but a local database.
- `docs/EMAIL-BIMI.md` and a BIMI-ready logo for showing the RECRUIT.AI logo
  next to the sender in inboxes.

### Changed

- **Depth across the app:** raised panels with a lit top edge and layered
  shadow, recessed inputs and tab tracks, raised selected controls.
- Every email uses the brand palette, the logo in the header and footer, and
  the canonical tagline. The footer no longer tells recruiters a message is
  about "an application you submitted".
- Charts, stat tiles and the pipeline donut use brand shades only, with each
  pipeline stage coloured by meaning.
- Landing page: colour and depth for features and the audience section.
- The account menu shows the organisation's logo and refreshes as soon as it
  is uploaded; the top bar greets the person by first name.
- Notifications use brand icon chips with a clear unread state.
- Team, Activity, Settings and candidate pages fill the full content width.

### Fixed

- Drive cards open the drive when clicked anywhere, not only from the menu.
- The candidate page said "Interview sent automatically" for every good fit,
  even when auto-invite was off and nothing was sent. It now says so only when
  an invite went out.
- An AI check that could not run is shown as "did not run", not as a verdict.
- Bar charts on the analytics page lost their axis labels.
- Cards rendered with no shadow, because their clip path cut it off.

## [1.4.0] - 2026-12-06

### Added

- Third-party notices page on the site, rendered from `THIRD_PARTY_NOTICES.md`.
- FAQ section on the landing page.

### Changed

- Landing page reduced to one story per section.

### Fixed

- "Remember me for 30 days" now keeps the session for 30 days; it was never
  sent to the API.

## [1.3.0] - 2026-12-06

### Changed

- Obsidian and cobalt redesign of the landing page, dashboard and interview
  room, with Geist type and new brand assets.

### Fixed

- Ending an interview no longer flags the candidate for leaving full screen.

## [1.2.0] - 2026-12-06

### Added

- **Candidate data rights (India DPDP Act).** From the status link a candidate
  can download their data, request a correction (sent to the organisation) and
  delete their application and files. A grievance contact is shown
  (`GRIEVANCE_EMAIL`, else `SUPPORT_EMAIL`).
- Applying requires confirming the applicant is 18 or older; the consent and
  notice version are stored.
- Pages explaining how AI is used and listing sub-processors.

### Changed

- Privacy Policy, Terms and Cookie Policy rewritten for India's DPDP Act and
  SPDI Rules (marked as drafts under legal review). The service is offered in
  India only, to people aged 18 or older.
- Interview photos are deleted after 60 days by the backend itself; the S3
  lifecycle rule is now only a backstop.
- The git analyzer deletes analyses after 30 days (`ANALYSIS_RETENTION_DAYS`)
  and no longer logs any part of `GEMINI_API_KEY`.
- Copyright notices name Shourya Parashar, matching the LICENSE.

### Upgrade notes

- API clients that create applications must send `"confirm_age": true`.

## [1.1.1] - 2026-12-05

### Changed

- **AI/ML moved out of the backend.** All AI code now lives in `ai-ml/`, as two
  services deployed separately on Render: `ai-ml/interview-ai` (questions,
  follow-ups, scoring, fit screening, résumé reading, voice, face and phone
  detection) and `ai-ml/git-analyzer` (moved from `aiml/GitAnalyser`, and from
  Railway to Render). The backend calls them over HTTPS with a shared key
  through `backend/app/integrations/`, and keeps a non-AI fallback for every
  feature when a service is unavailable.
- The backend no longer installs OpenCV, pypdf or python-docx, and holds no
  model keys.
- Requests carry an `X-Request-ID`, logged by the backend and the AI services.

### Upgrade notes

- Sync the Render Blueprint: it adds `recruit-ai-interview` and
  `recruit-ai-git-analyzer`. Set their model keys, then set `INTERVIEW_AI_URL`
  and `GIT_ANALYZER_URL` on the API. Details: `docs/DEPLOYMENT.md`.
- Move `GEMINI_API_KEY` and `GROQ_API_KEY` from the API to the AI services.
  `AI_SERVICE_URL` and `GITANALYSER_API_KEY` still work on the API as aliases
  of `GIT_ANALYZER_URL` and `GIT_ANALYZER_API_KEY`.
- Interview snapshots are not stored while the interview AI service is down,
  because only its re-encoding removes image metadata.

### Documentation

- Rewritten README, plus `docs/ARCHITECTURE.md`, `docs/API.md`,
  `docs/DEPLOYMENT.md` and `docs/ENVIRONMENT.md`.
- `LICENSE` (proprietary, all rights reserved), `THIRD_PARTY_NOTICES.md`,
  `SECURITY.md`, `CONTRIBUTING.md` and `.editorconfig`.

## [1.1.0] - 2026-12-04

### Added

- **Résumés at apply.** Candidates upload a PDF or Word résumé. Contact details
  are scrubbed, the text is parsed in the background for an advisory keyword
  match and interview context, and the file is stored privately. It never ranks
  or screens anyone.
- **Repository analysis.** A submission with a GitHub link is analysed by
  GitAnalyser before screening when `GITANALYSER_API_KEY` and `AI_SERVICE_URL`
  are set.
- **Interview proctoring signals.** Spoken answers are sent after a pause, and
  camera and screen snapshots are taken at random intervals. Snapshots are
  checked locally for extra faces and phones.
- An Appearance card in Settings (light, dark or system), alongside the
  switchers in the account menu and footer.
- A real scroll button in the hero, and a back-to-top button once the hero is
  out of view.
- Categorical chart colour tokens that follow the theme.
- CI runs frontend lint and unit tests.

### Changed

- The landing page is a quarter shorter (14.8 screens instead of 19.4): the
  statement section is no longer pinned, and every pinned section scrolls for
  less.
- Sentence-case eyebrows instead of letter-spaced capitals; tighter headlines.
- Text sizes, radii, chart colours, the QR code and the global error page all
  come from the design tokens.

### Security

- Next.js 16.5.0, which fixes a critical advisory.
- python-multipart 0.0.31 and pydantic-settings 2.14.2. Session tokens are
  signed with PyJWT instead of the unmaintained python-jose, and
  `cryptography` (51.0.1, used to encrypt 2FA secrets) is now a direct
  dependency.
- GitAnalyser moves to FastAPI 0.135.3, which fixes several starlette
  advisories.
- Candidate email addresses are masked in logs.

### Fixed

- `render.yaml` sets `AI_SERVICE_URL`; without it every repository analysis
  called localhost and failed.
- The API root no longer points to `/docs` in production, where the docs are off.

### Removed

- Unused icons and logos, the `autoprefixer` dependency, a stray root
  lockfile, and unused GitAnalyser development dependencies.

### Upgrade notes

- Set `AI_SERVICE_URL` on Render to the GitAnalyser URL.
- Optional new settings are listed in `backend/.env.example`, including
  `RESEND_WEBHOOK_SECRET` and `TRUSTED_PROXY_HOPS`.

## [1.0.0-beta.1] - 2026-12-04

First public beta. Upgrade notes are at the end of this entry.

### Added

- **Per-candidate interview questions.** Each interview gets ten questions
  written for that candidate. Answers receive an advisory score with a short
  rationale; a person always makes the decision. Groq is the fallback when the
  primary model is unavailable, and fixed questions are used when neither is
  configured.
- **Server voice.** Questions are spoken (Gemini text-to-speech) and answers are
  transcribed (Groq Whisper). Optional self-hosted voice (Kokoro and
  faster-whisper) is installed from `requirements-voice.txt` and enabled with
  `LOCAL_VOICE=true`. Voice detection adapts to the speaker, and the next
  question's audio is prefetched.
- **Consent screen and integrity checks.** Candidates consent first. Random
  camera photos and screenshots replace video recording. Faces are counted
  locally (OpenCV YuNet, presence only, no identification). Integrity flags are
  shown to reviewers as signals for human review, never as verdicts.
- **AI fit screening after submission**, with an opt-in per-drive `auto_invite`
  setting. GitHub drives now follow it too. Screening is restart-safe: the
  outbox sweeper picks up unfinished work.
- **Two-factor sign-in (optional).** TOTP with hashed recovery codes; secrets are
  Fernet-encrypted at rest.
- New settings: `TOTP_ENCRYPTION_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`,
  `GROQ_API_KEY`, `GROQ_MODEL`, `LOCAL_VOICE`, `LOCAL_STT_MODEL`,
  `LOCAL_TTS_VOICE`.

### Changed

- **Redesigned interview room** with an animated orb for the interviewer.
- Design and accessibility pass across the dashboard, auth, landing and
  candidate pages.
- A company profile is required before a drive can be created.
- A verified email is required before a password signup creates an account.

### Security

- Account lockout after 5 failed sign-ins in 15 minutes.
- Prompt-injection hardening for candidate-supplied text sent to models.
- Pixel cap on uploaded snapshots; EXIF metadata is stripped.
- Limits on transcription uploads.
- Fixed races when starting and ending an interview.
- Model files are pinned to checksums.

### Upgrade notes

- Existing companies must complete their profile before creating drives.
- Set `TOTP_ENCRYPTION_KEY` once and never rotate it; changing it disables
  every user's authenticator.
- Add an S3 lifecycle rule that deletes `snapshots/` objects after 60 days.
- Accounts created before #197 that never verified their email must reset their
  password.

## [2.1.0] — 2026-10-18

### Added

- **Sign in with Google or GitHub.** An existing account signs straight in,
  pending team invitations are accepted, and someone new names their
  organisation. Only verified provider email addresses are accepted. (#157)
- **In-app notifications.** The dashboard bell lists new applications, task
  submissions and finished interviews, with read state kept per person. (#158)
- **Interview-completed email preference** on the settings page. (#120)
- **Audit entries** for registration, sign-in, failed sign-in and CSV exports.
  (#101, #121)
- **`GET /api/applicants/{id}/interview`** for reading a transcript by
  applicant id. (#95)
- **A new design system**: a lagoon accent on paper neutrals, SF Pro on Apple
  devices with Inter elsewhere, and control radii of 8–12px. (#161)
- **Liquid glass** for navigation bars and overlays, falling back to opaque
  surfaces when transparency is reduced. (#162)
- **A scroll-scrubbed canvas** on the landing page that follows a cohort from
  application to decision, with a static frame for reduced motion and
  low-end devices. (#163)
- **A rebuilt footer** with an appearance switcher and the release version.
  (#165)

### Changed

- **The landing page describes only features that ship.** Adaptive AI
  interviews, GitHub analysis, gaze tracking and NLP scoring were advertised
  but don't exist. (#164)
- **The sign-in panel shows real product facts** instead of an invented
  testimonial and usage figures. (#113)
- **Secondary text meets WCAG AA**: 4.9:1, up from 3.3:1. (#161)
- **Members no longer see team-administration history** in the audit
  trail. (#94)
- **Production deploys stop serving `/docs`, `/redoc` and `/openapi.json`.**
  (#116)
- **The frontend package is now `recruit-ai-frontend`**, versioned with the
  API. (#112)

### Fixed

- **Recruiters no longer receive candidates' interview tokens.** (#95)
- **Candidate-supplied links accept only http(s) URLs**, and GitHub links must
  point at github.com. (#92)
- **Registration requires eight-character passwords**, like every other
  password form. (#91)
- **Free text and interview transcripts have size limits**, so one candidate's
  record can't grow too large to save. (#96)
- **Skipped email is recorded as failed in production** instead of
  delivered. (#90)
- **The CSV export is rate-limited**, capped at 10,000 rows and audited.
  (#121)

### Removed

- **Dead API schemas** (`EmailLogResponse`, `ApplicantStatusUpdate`) and the
  ignored `recording_url` field on interview end. (#103)
- **Four landing sections that were never rendered.** (#109)

## [2.0.0]

The MongoDB release: the move from PostgreSQL, membership of several
organisations, the email outbox, roles and the audit trail. Recorded in the
pull request history up to #155.

[1.2.0]: https://github.com/im-shourya/RECURIT.AI/releases/tag/v1.2.0
[1.1.1]: https://github.com/im-shourya/RECURIT.AI/releases/tag/v1.1.1
[1.1.0]: https://github.com/im-shourya/RECURIT.AI/releases/tag/v1.1.0
[2.1.0]: https://github.com/im-shourya/RECURIT.AI/releases/tag/v2.1.0
[2.0.0]: https://github.com/im-shourya/RECURIT.AI/commits/c1e7709c
