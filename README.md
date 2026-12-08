# RECRUIT.AI

**AI-assisted hiring for companies and teams of any size: one apply link, task and project submissions, AI voice interviews, and recruiter decisions in one place.**

[![CI](https://github.com/im-shourya/RECURIT.AI/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/im-shourya/RECURIT.AI/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/im-shourya/RECURIT.AI)](https://github.com/im-shourya/RECURIT.AI/releases)
[![License: proprietary](https://img.shields.io/badge/license-proprietary-lightgrey)](LICENSE)

[![RECRUIT.AI: create drives, interview candidates, evaluate with evidence](frontend/public/og-image.png)](https://recruitai.shouryaparashar.in)

[Visit the site](https://recruitai.shouryaparashar.in) · [Read the docs](docs/README.md) · [See what's new](CHANGELOG.md)

You create a hiring **drive** for a role and share one link. Candidates apply
without an account, send in their work and take a spoken interview in the
browser. You review everything in one dashboard, and **a person makes every
hiring decision**.

## What you can do

- **Collect applications** with one link or QR code, and read each résumé
  alongside the candidate's GitHub and LinkedIn.
- **Set a task**, or ask for a GitHub project and have it analysed for you.
- **Interview at any hour.** The AI writes questions for the role and the
  candidate, and asks a follow-up when an answer is vague.
- **Compare with evidence:** transcripts, scores with reasons, and integrity
  flags to check yourself.
- **Work as a team** with owner, admin and member roles and an audit log.
- **Respect candidates' data.** They can download, correct or delete it.

## Quick start

You need [Node.js](https://nodejs.org) 20.9 or newer,
[Python](https://www.python.org) 3.13 and [Docker](https://www.docker.com).

**1. Get the code and start the databases.**

```bash
git clone https://github.com/im-shourya/RECURIT.AI.git
cd RECURIT.AI
docker compose up -d
```

**2. Start the API with sample data.**

```bash
cd backend
python3.13 -m venv venv
source venv/bin/activate            # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
python -m scripts.seed_local        # saves your login in backend/.local-login
uvicorn app.main:app --reload --port 8000
```

**3. Start the website in a second terminal,** from the `RECURIT.AI` folder.

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

Open <http://localhost:3000> and sign in with the email and password in
`backend/.local-login`.

You don't need any API keys for this. Without them, interviews use fixed
questions, and emails and file uploads are off. To turn them on, see
[Environment variables](docs/reference/environment.md).

## Documentation

| You are | Start here |
|:--|:--|
| A recruiter | [Run your first drive](docs/guides/run-your-first-drive.md) |
| A candidate | [Candidate help](docs/guides/candidate-help.md) |
| A developer | [Architecture](docs/explanation/architecture.md), then [pages](docs/reference/pages.md), [backend](docs/reference/backend.md) or [database](docs/reference/database.md) |
| Working on AI | [How our AI works](docs/explanation/machine-learning.md), then [the AI services](ai-ml/README.md) |
| Contributing | [Contributing](CONTRIBUTING.md) |
| Deploying it | [Deploy RECRUIT.AI](docs/how-to/deploy.md) |
| Using the API | [API reference](docs/reference/api.md) |

## Limits to know about

- **AI scores can be wrong.** They advise; they never reject anyone. Read
  [how scoring works](docs/explanation/ai-scoring.md).
- **India only, 18 or older.** We don't offer it elsewhere yet.
- **Slow first reply.** On the free hosting plan, the AI services take about a
  minute to wake. Until then, interviews fall back to fixed questions.
- **No captions** on interview audio yet
  ([#180](https://github.com/im-shourya/RECURIT.AI/issues/180)). Questions also
  appear on screen.

## Help

- **Found a bug or have an idea?** [Open an issue](https://github.com/im-shourya/RECURIT.AI/issues).
- **Found a security problem?** Report it privately: see [SECURITY.md](SECURITY.md).
- **Anything else?** Email support@shouryaparashar.in.

## License

Proprietary, all rights reserved. You may read this code, but you need written
permission to use, copy, change or host it. See [LICENSE](LICENSE) and
[third-party notices](THIRD_PARTY_NOTICES.md).

Made by [Shourya Parashar](https://shouryaparashar.in).
