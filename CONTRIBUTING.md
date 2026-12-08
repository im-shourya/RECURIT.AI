# Contributing

RECRUIT.AI is proprietary software (see [LICENSE](LICENSE)). The code is public
to read, but changes are made by the maintainer and invited collaborators.

If you are not a collaborator and want to suggest a change, open an
[issue](https://github.com/im-shourya/RECURIT.AI/issues) first. Do not open a
pull request without an agreed issue: it cannot be merged until the terms for
outside contributions are settled with the maintainer.

Security problems are reported privately; see [SECURITY.md](SECURITY.md).

## Setting up

Follow the [quick start](README.md#quick-start). You need
Node.js 20.9+, Python 3.13 and MongoDB (Docker works).

## Workflow

1. **Branch from `main`.** Name the branch after the change type:
   `feat/…`, `fix/…`, `chore/…`, `refactor/…`, `test/…`, `ci/…`.
   Nothing is committed to `main` directly.
2. **Keep commits small and focused.** Use
   [Conventional Commits](https://www.conventionalcommits.org/) for messages,
   for example `fix(interview): stop the timer when the tab closes`.
3. **Run the checks locally** (below) before you push.
4. **Open a pull request** against `main` and fill in the template: what
   changed, why, how you tested it, and screenshots for UI changes.
5. **Wait for review and CI.** The maintainer merges with *squash and merge*.

## Pull request titles decide the release

The squash commit takes the PR title, and on every push to `main` the
[release workflow](.github/workflows/release.yml) reads it to choose the next
version:

| Title starts with | Release |
|:--|:--|
| `feat:` | minor (1.1.0 → 1.2.0) |
| `fix:`, `perf:`, `refactor:` or `revert:` | patch (1.1.0 → 1.1.1) |
| `!` after the type, or `BREAKING CHANGE:` in the body | major |
| `docs:`, `chore:`, `ci:`, `test:`, `style:`, `build:` | no release |

The [`pr-title` check](.github/workflows/pr-title.yml) rejects titles that are
not Conventional Commits (summary up to 72 characters) and labels the PR with
the release it will make. Rules: [.github/scripts/bump-type.sh](.github/scripts/bump-type.sh).

## Checks

CI ([ci.yml](.github/workflows/ci.yml)) runs these on every pull request. Run
them first:

```bash
# Backend
cd backend
venv/bin/pip install -r requirements.txt -r requirements-dev.txt
venv/bin/python -m pytest -q

# Frontend
cd frontend
npm ci
npm run lint
npm test
npm run build      # also type-checks

# Links in the docs, from the repository root
python3 .github/scripts/check_links.py
```

Each AI service has its own tests and README:
[ai-ml/interview-ai](ai-ml/interview-ai/README.md#tests) and
[ai-ml/git-analyzer](ai-ml/git-analyzer/README.md). Run the suite of any
service you change; CI runs them all.

AI and ML code belongs in `ai-ml/`, never in `backend/`: the backend only calls
the services through `backend/app/integrations/` (see
[ai-ml/README.md](ai-ml/README.md)).

What the tests don't cover:

- The backend tests use an in-memory MongoDB that does not enforce unique
  indexes.
- S3, Resend, Gemini, Groq and GitHub are faked. Try them with real accounts
  before a release.
- There are no browser end-to-end tests yet.

## Code standards

- **Less code is better.** Reuse what exists before adding a helper,
  dependency or abstraction.
- **Tests:** new logic comes with a test; a bug fix comes with a test that
  failed before the fix.
- **Security:** validate input at the API boundary, scope every query to the
  caller's organisation, and check roles in the API, not only the interface.
  Never commit secrets or `.env` files; add new settings to the matching
  `.env.example` and to [the environment reference](docs/reference/environment.md).
- **Comments** explain why, not what.
- **Dependencies:** pin exact versions in `requirements*.txt`, and check the
  licence is compatible with [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
  before adding one.
- **Docs:** follow the [writing rules](docs/README.md#writing-rules). Update the
  README or `docs/` in the same pull request when
  behaviour, configuration or endpoints change. Add user-facing changes to
  `CHANGELOG.md` under `[Unreleased]`.
