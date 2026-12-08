# Security policy

## Reporting a vulnerability

Email **support@shouryaparashar.in** with the subject line `Security report`.
Please do not open a public issue, pull request or discussion for a
vulnerability.

Include:

- what is affected (endpoint, page or file) and the version or commit,
- steps to reproduce, or a proof of concept,
- the impact you expect (for example, reading another organisation's
  candidates).

You will get an acknowledgement within 5 working days. Please give us a
reasonable time to fix the issue before you disclose it.

Test only against your own local or self-hosted copy. Do not test against the
live site at recruitai.shouryaparashar.in, and never access, change or delete
data that is not yours.

## Supported versions

Only the latest release receives security fixes. Releases are listed at
<https://github.com/im-shourya/RECURIT.AI/releases>.

## What is in scope

Reports are especially welcome for:

- one organisation reading or changing another organisation's data,
- bypassing roles (a member deciding on candidates, an admin managing the team),
- guessing or reusing candidate links (apply, submit, status, interview),
- sign-in, session, two-factor or OAuth weaknesses,
- unsafe file uploads or access to stored files,
- prompt injection that changes AI interview scoring or screening.

## How the application protects data

A summary for reviewers. Details are in
[the architecture page](docs/explanation/architecture.md#security).

- **Secrets** are read from environment variables only. `.env` files are
  ignored by git, and the API refuses to start in production with a weak or
  placeholder `SECRET_KEY`.
- **Sessions** use an `httpOnly`, `SameSite=Lax` cookie (`Secure` in
  production). Cookie-authenticated writes must send `X-Requested-With`, which
  blocks cross-site request forgery.
- **Authorisation** is enforced by the API on every route. Every query is
  scoped to the caller's organisation, and roles (owner, admin, member) are
  checked server-side.
- **Accounts:** email verification before sign-up, lockout after five failed
  sign-ins, optional authenticator-app two-factor with encrypted secrets.
- **Candidate links** carry 256-bit random tokens, are rate-limited, and
  interview links expire.
- **Uploads** are checked by extension and size, stored as private objects
  under server-generated keys, and read back through links that expire after
  five minutes.
- **Dependencies** are pinned. CI runs the backend tests, frontend lint, unit
  tests and build on every pull request.
