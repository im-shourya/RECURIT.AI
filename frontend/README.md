# RECRUIT.AI frontend

The website for recruiters and candidates, built with Next.js 16, React 19 and
Tailwind CSS 4.

## Run it

Start the [backend](../backend/README.md#run-locally) first, then:

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open <http://localhost:3000>.

## Run with Docker

From the repository root (the notices page reads `THIRD_PARTY_NOTICES.md`):

```bash
docker build -f frontend/Dockerfile -t recruit-ai-web \
  --build-arg NEXT_PUBLIC_API_URL=http://localhost:8000 .
docker run -p 3000:3000 recruit-ai-web
```

`NEXT_PUBLIC_*` values are fixed when the image is built, so pass them as
`--build-arg`.

## Commands

| Command | What it does |
|:--|:--|
| `npm run dev` | Starts the site and reloads as you edit |
| `npm run lint` | Finds code problems |
| `npm test` | Runs the unit tests |
| `npm run build` | Checks types and builds for production |

## Find your way around

| Folder | What's inside |
|:--|:--|
| `app/(dashboard)/` | Recruiter pages |
| `app/apply`, `submit`, `status`, `interview` | Candidate pages, opened with a private link |
| `app/auth/` | Sign-in and registration |
| `components/` | Shared parts of the interface |
| `lib/api.ts` | The only place that calls the API |
| `app/globals.css` | Colours, sizes and fonts |

Values starting with `NEXT_PUBLIC_` reach every visitor's browser, so never put
a secret in one. `.env.example` lists every setting.
