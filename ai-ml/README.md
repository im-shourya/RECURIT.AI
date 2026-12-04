# AI/ML services

Every piece of AI and machine-learning code in RECRUIT.AI lives here, as
independent services. The backend (`backend/`) contains none: no models,
prompts, inference or ML packages. It calls these services over HTTP through
the clients in `backend/app/integrations/`.

```mermaid
flowchart LR
    F[Frontend<br/>Vercel] --> B[Backend API<br/>Render]
    B -- "X-Api-Key" --> I[interview-ai<br/>Render]
    B -- "X-Api-Key" --> G[git-analyzer<br/>Render]
    I --> P[Gemini / Groq]
    G --> P2[Gemini]
    G --> GH[GitHub API]
```

| Service | Folder | Does | Python | Render service |
|:--|:--|:--|:--|:--|
| Interview AI | [`interview-ai/`](interview-ai/README.md) | Interview questions, follow-ups, scoring, fit screening, résumé reading, voice, face and phone detection | 3.13 | `recruit-ai-interview` |
| Git analyzer | [`git-analyzer/`](git-analyzer/README.md) | Analyses a candidate's GitHub repository (stack, structure, quality) for screening and interview questions | 3.11 | `recruit-ai-git-analyzer` |

## Rules every service follows

- **Own everything:** its own `requirements*.txt`, `.env.example`, tests,
  README and Render service. Nothing is imported across services.
- **Private by key:** every endpoint except health needs `X-Api-Key`. A
  service with no key refuses calls unless `ENVIRONMENT` is `development` or
  `test`.
- **Browsers never call it:** only the backend does, so model keys and the
  shared key stay server-side.
- **Fail soft:** the backend's client returns `None` when a service is down,
  slow or wrong, and the backend has a non-AI path for every feature.
- **Traceable:** `X-Request-ID` from the backend is echoed and logged.
- **Independent deploys:** each Render service has its own `rootDir` and
  `buildFilter`, so a change here never redeploys the backend, and the other
  way round.

## Model lifecycle

Nothing is trained here. The services use:

- **Hosted models** (Gemini, Groq), chosen by settings and called over HTTPS.
  Changing a model is a configuration change; the tests use fakes.
- **Packaged models** (two small ONNX files in `interview-ai/artifacts/`),
  with source, licence, inputs and outputs, and checksums in
  [`MODELS.md`](interview-ai/artifacts/MODELS.md). A test fails if a file
  changes without its checksum.
- **Downloaded models** for the optional self-hosted voice, fetched on first use
  and refused if their sha256 differs from the pinned value.

Large models or datasets should not be committed. Store them in object
storage and download them at start-up with a pinned checksum, the way
`local_voice.py` does.

## Adding a service

1. Create `ai-ml/<name>/` with an app, `requirements.txt`, `.env.example`,
   tests and a README.
2. Protect it with `X-Api-Key` and add `GET /health`.
3. Add a web service to `render.yaml` with `rootDir: ai-ml/<name>` and
   `buildFilter.paths: ["ai-ml/<name>/**"]`.
4. Add a client in `backend/app/integrations/` that never raises, and a
   fallback in the backend.
5. Add a CI job and update `docs/ARCHITECTURE.md`.
