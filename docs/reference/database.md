# Database

RECRUIT.AI stores its data in MongoDB. All of it is defined in one file:
`backend/app/models/documents.py`.

MongoDB keeps **documents** (like one filled-in form) in **collections** (like a
drawer of the same form). Files such as résumés are in S3; the database only
holds their addresses.

## The collections

```mermaid
erDiagram
    organisations ||--o{ users : "has members"
    organisations ||--o{ drives : runs
    drives ||--o{ applicants : receives
    organisations ||--o{ notifications : sees
    organisations ||--o{ audit_log : records
    users ||--o{ password_reset_tokens : requests
    organisations |o--o{ email_outbox : sends
```

| Collection | One document is | Deleted automatically |
|:--|:--|:--|
| [`organisations`](#organisations) | One company | Never |
| [`users`](#users) | One person's place in one company | Never |
| [`drives`](#drives) | One hiring round | Never |
| [`applicants`](#applicants) | One application, with its work and interview | Never |
| [`audit_log`](#audit_log) | One recorded action | After 730 days |
| [`notifications`](#notifications) | One item in the bell | After 90 days |
| [`email_outbox`](#email_outbox) | One email | 30 days after it's sent |
| [`password_reset_tokens`](#password_reset_tokens) | One reset or invitation link | When it expires |
| [`pending_signups`](#pending_signups) | One sign-up waiting for email confirmation | When it expires |
| `schema_migrations` | Internal: which updates have run | Never |

Every document's `id` is a random UUID. Times are in UTC.

## organisations

| Field | Type | What it holds |
|:--|:--|:--|
| `name` | text | Company name |
| `email` | text | Contact address. Not used to sign in |
| `description` | text | Shown to candidates |
| `domain_tags` | list of text | Fields the company works in |
| `logo_url` | text | Where the logo is stored |
| `notify_on_interview` | yes/no | Email the company when an interview finishes |
| `created_at` | time | When it was created |

A company can't create drives until `name`, `description` and `domain_tags` are filled in.

## users

| Field | Type | What it holds |
|:--|:--|:--|
| `org_id` | ID | Their organisation |
| `name`, `email` | text | Who they are |
| `password_hash` | text | Their scrambled password. Empty until an invited person sets one |
| `role` | choice | `owner`, `admin` or `member` |
| `is_active` | yes/no | Whether they can sign in |
| `email_verified` | yes/no | Whether they proved the address is theirs |
| `token_version` | number | Raising it signs them out everywhere |
| `totp_enabled` | yes/no | Whether two-factor is on |
| `totp_secret` | text | Two-factor secret, encrypted |
| `totp_recovery_hashes` | list of text | Unused recovery codes, scrambled |
| `totp_last_step`, `mfa_round` | number | Stop a code being used twice |
| `created_at`, `last_login_at` | time | |

Someone in two companies has two documents with the same email. They share one
password and one two-factor setup.

## drives

| Field | Type | What it holds |
|:--|:--|:--|
| `org_id` | ID | Whose drive it is |
| `name`, `domain` | text | The role and its field |
| `task_type` | choice | `task` or `github`. Can't be changed later |
| `task_description` | text | What candidates must do |
| `question_level` | choice | `beginner`, `intermediate` or `advanced` |
| `auto_invite` | yes/no | Invite good fits without asking. Off by default |
| `apply_deadline`, `task_deadline` | date | Compared with today's date in UTC |
| `link_token` | text | The code in the apply link |
| `status` | choice | `active` or `closed` |
| `created_at`, `closed_at` | time | `closed_at` starts the 90-day countdown for résumé files |

## applicants

The most sensitive collection: it holds candidates' personal data.

| Field | Type | What it holds |
|:--|:--|:--|
| `drive_id`, `org_id` | ID | Where they applied. `org_id` is copied from the drive for speed |
| `name`, `email`, `reg_no` | text | Who they are |
| `skills` | list of text | |
| `primary_domain` | text | Their field |
| `github_url`, `linkedin_url`, `website_url` | text | Their links |
| `submit_token` | text | The code in their private link |
| `status` | choice | How far they've got (below) |
| `submission` | group | [Their work](#submission) |
| `interview` | group | [Their interview](#interview) |
| `screening` | group | The AI fit check: `fit`, `reason`, `at` and more |
| `resume` | group | File address, reading status, extracted facts and match score |
| `consents` | group | What they agreed to, and when |
| `email_logs` | list | [Emails we sent them](#email-log) |
| `applied_at` | time | |

`status` moves through these values:

```
applied → task_sent → submitted → interview_sent → interviewed → selected or rejected
```

Three things live **inside** an applicant, so they're deleted with it.

### Submission

| Field | What it holds |
|:--|:--|
| `file_url` | Where the uploaded file is stored |
| `github_url` | Their repository |
| `description` | Their notes |
| `repolens_analysis` | The git analyzer's results |
| `submitted_at` | When they sent it |

### Interview

| Field | What it holds |
|:--|:--|
| `token`, `expires_at` | The code in the interview link, and when it stops working |
| `started_at`, `ended_at` | |
| `consent_at` | When they agreed to the conditions |
| `questions` | The AI-written questions. Empty when the fixed set is used |
| `transcript` | Every question and answer |
| `score_intro`, `score_project`, `score_domain`, `total_score` | Scores |
| `score_source` | `ai`, or `completion` when there was no AI |
| `ai_feedback` | The AI's reasons |
| `proctor_events` | Integrity flags |
| `snapshots` | Where photos and screenshots are stored |
| `recording_url` | Video from old interviews. No longer used |

### Email log

| Field | What it holds |
|:--|:--|
| `type` | `applied`, `task`, `interview` or `result` |
| `outbox_id` | The matching email in `email_outbox` |
| `status` | `pending`, `sending`, `sent`, `failed`, `bounced` or `complained` |
| `queued_at`, `sent_at` | |
| `provider_message_id` | Resend's reference |

## audit_log

| Field | What it holds |
|:--|:--|
| `org_id` | Whose record it is |
| `action` | What happened, such as `applicant.selected` |
| `entity_type`, `entity_id`, `entity_label` | What it happened to |
| `detail` | Extra information |
| `created_at` | |

It stays after a candidate is erased, so you can prove that you erased them.

## notifications

| Field | What it holds |
|:--|:--|
| `org_id` | Whose bell it's in |
| `kind` | What happened, such as `application.received` |
| `title`, `body` | The message |
| `link` | The dashboard page it opens |
| `drive_id`, `applicant_id` | What it's about |
| `read_by` | Which teammates have read it |
| `created_at` | |

## email_outbox

| Field | What it holds |
|:--|:--|
| `org_id` | Who it's from. Empty for system email |
| `to_email`, `subject`, `html`, `text` | The message |
| `status` | Same values as the email log |
| `attempts`, `last_error` | How often we tried, and what went wrong |
| `provider_message_id` | Resend's reference |
| `created_at`, `sent_at`, `claimed_at`, `next_attempt_at` | |

Emails that never send are kept until someone deletes them.

## password_reset_tokens

| Field | What it holds |
|:--|:--|
| `org_id`, `user_id` | Whose link it is |
| `token_hash` | The link's code, scrambled |
| `expires_at`, `used_at`, `created_at` | |

## pending_signups

| Field | What it holds |
|:--|:--|
| `email`, `name`, `password_hash` | The new account |
| `description`, `domain_tags`, `logo_url` | The new organisation |
| `token_hash` | The confirmation link's code, scrambled |
| `expires_at`, `created_at` | |

## Rules the database enforces

These come from unique indexes, so they hold even if two requests arrive at once:

- One application per email per drive
- One membership per person per organisation
- Every link code is different

## What gets deleted together

MongoDB doesn't do this for us. **Always delete through
`backend/app/services/cascade.py`.**

| If you delete | These go too |
|:--|:--|
| A candidate | Their work, interview, files, notifications and emails |
| A drive | Its candidates, their files and emails, and its notifications |
| A teammate | Their reset links |
| An organisation | Everything, including the audit log |

To look for leftovers, run `cascade.count_orphans()`.

## Change the database

**Add a field:** give it a default value in `documents.py`. Old documents use the default.

**Rename or remove a field:** old documents keep the old name, so write a migration:

1. Add an `async` function to `backend/app/db.py`. It must be safe to run twice.
2. Add it to the **end** of `MIGRATIONS`. Never reorder that list.

It runs in the background the next time the API starts.

**Add an index:** declare it in the model's `Settings.indexes`. It's created on
the next start. If you replace an index, add the old name to
`SUPERSEDED_INDEXES` in `db.py`.

Then update this page.
