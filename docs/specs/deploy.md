---
type: infrastructure
---
# Deploy — one server, Docker Compose, one public door

## Purpose

Recipe Hub runs on a single linux/amd64 server as a Docker Compose stack
(`deploy/compose.yml`) behind Caddy. This spec is the contract every service
and every change to them keeps: what is exposed, how images are built, where
configuration and secrets live, and which limits protect the expensive
extraction pipeline.

## Topology

| Service | Image | Networks | Purpose |
|---|---|---|---|
| `proxy` | `caddy:2.11.9-alpine` | edge | HTTPS (automatic certificates), security headers, 30 MB body cap, sets `X-Real-IP` |
| `web` | root `Dockerfile`, target `web` | edge, backend | Next.js app and API |
| `worker` | root `Dockerfile`, target `worker` | backend | Queue jobs: extraction, covers, cleanup |
| `migrate` | root `Dockerfile`, target `migrate` | backend | One-shot: applies pending SQL migrations |
| `recipe-api` | `services/recipe-extraction/Dockerfile` | backend, egress | Python extraction + USDA lookup |
| `panoscribe-api` | `$PANOSCRIBE_IMAGE` (amd64, by digest) | backend, egress | Speech-to-text and OCR |
| `postgres` | `postgres:17.12-alpine3.23` | backend | Database |
| `azurite` | `mcr.microsoft.com/azure-storage/azurite:3.38.0` | backend | Blob + queue storage (ADR-0008 seam) |

- The Compose project is `recipe-hub-prod` (`name:` in
  `deploy/compose.yml`), distinct from the local development project. The
  data volumes have fixed explicit names — `recipe-hub_postgres-data`,
  `recipe-hub_azurite-data`, `recipe-hub_caddy-data`,
  `recipe-hub_caddy-config` — that do not follow the project name and are
  never changed.
- Only `proxy` publishes ports (80, 443/tcp+udp). `backend` is an
  `internal` network with no internet route; `egress` exists only so the
  services that call third-party APIs can reach them.
- Every service: `platform: linux/amd64`, `restart: unless-stopped`
  (`migrate`: no), `no-new-privileges`, at most 512 processes, logs capped
  at 5 × 10 MB, and a memory limit (`*_MEM_LIMIT`; defaults: Panoscribe
  4 GB; web, extraction API and Postgres 1 GB; worker, migrate and Azurite
  512 MB; proxy 256 MB). Every long-running service has a healthcheck
  (proxy → Caddy admin endpoint, Azurite → its blob port).
- Images we build use exact base tags, run as a non-root user (`node`,
  uid 10001 `app`) and define a `HEALTHCHECK`: web → `GET /api/health`,
  extraction API → `GET /healthz`, worker → a heartbeat file written every
  30 s (`WORKER_HEARTBEAT_FILE`). The worker, migrate and extraction API run
  with a read-only root filesystem.
- Start order: postgres healthy → migrate completed, azurite healthy → web and worker;
  panoscribe healthy → recipe-api healthy → web and worker; web healthy →
  proxy.

## Configuration

- All configuration is environment variables. `deploy/.env` (mode 600,
  git-ignored) holds the server's values; `deploy/.env.example` lists every
  one. Each container receives only the variables it uses.
- Local development keeps its own files: `apps/web/.env.local`,
  `services/recipe-extraction/.env`, documented by the matching
  `.env.example`. `.env*` is git-ignored except `*.env.example`.
- Third-party keys (RapidAPI, Classroom AI, USDA, Google OAuth secret) are
  read only by server processes; none is exposed through `NEXT_PUBLIC_*`.
- `ADMIN_EMAILS` (web only) lists the accounts allowed to unpublish
  recipes; empty means no admins.

## Protections

- **Links**: `POST /api/recipes/jobs` accepts TikTok links only
  (`tiktok.com`, `www.`/`m.`, `vm.tiktok.com`, `vt.tiktok.com`,
  `tiktok.com/t/`); short links are followed over HTTPS to TikTok hosts
  only. The extraction API downloads only from the provider's fixed HTTPS
  proxy host, refuses redirects, and refuses the download when that host
  resolves to any private, loopback, link-local or reserved address.
- **Uploads**: MP4, MOV, WebM or M4V, video content type, at most 25 MB
  (30 MB at the proxy), at most `MAX_VIDEO_SECONDS` (600) long by ffprobe;
  a file ffprobe cannot read is refused (415).
- **Rate limits**, per client IP: web — starting an extraction
  (`POST /api/recipes/jobs`, and an admin's
  `POST /api/admin/recipes/:id/regenerate`) and
  inspecting a link (`/api/media/inspect`, a paid provider call) 10 per
  10 minutes, signing in (`/api/auth/signin*`, `/api/auth/callback*`) 30
  per 10 minutes (`RATE_LIMIT_SIGNIN`), every other API call 300 per
  minute (`RATE_LIMIT_*`); new
  published recipes 20 per account (or guest IP) per 24 hours
  (`RATE_LIMIT_NEW_RECIPES`, see
  [video-recipes.md](recipes/video-recipes.md)); link inspections 20 per
  signed-in account per 24 hours (`RATE_LIMIT_INSPECTIONS`, see
  [video-inspection.md](media/video-inspection.md)); extraction
  API — 30 extraction calls and 600 nutrition calls per minute per caller.
  Over the limit: 429 with `Retry-After` and the standard error shape.
- **Timeouts** on every external call: RapidAPI 15 s, oEmbed and TikTok
  redirects 5 s, extraction service 15 min, USDA 30 s, Classroom AI 120 s,
  Panoscribe polling 10 min, ffmpeg/ffprobe 10–15 s, proxy upstream 120 s.
- **Untrusted text**: transcripts and on-screen text are NFKC-normalized,
  stripped of control characters and capped (50 000 / 500 characters)
  before they reach the model or the database.
- **Temporary videos**: the extraction API deletes each video when its
  request ends; a sweeper deletes anything in the shared-videos folder older
  than an hour (`SHARED_VIDEO_MAX_AGE_SECONDS`), every 10 minutes. The worker
  deletes a job's uploaded blob when the job ends.
- **Errors**: clients get `{ error: { code, message } }` from the web app
  and `{ detail }` from the extraction API — never a stack trace or
  upstream detail. The extraction API serves no `/docs` or OpenAPI unless
  `ENABLE_API_DOCS=1`, and sends no CORS headers unless
  `CORS_ALLOWED_ORIGINS` lists origins.
- **Queries**: every user route derives the user from the session and
  scopes its query; queries go through Prisma or tagged-template SQL
  (parameterized), never string-built SQL.

## Error states

| Failure | What happens |
|---|---|
| A required variable is missing from `deploy/.env` | `docker compose` refuses to start and names it. |
| A migration fails | It is rolled back (each file runs in one transaction with its `_migrations` record), so nothing is half-applied; `migrate` exits non-zero; web and worker do not start; the old containers (if any) keep running until removed. |
| Postgres down | `/api/health` returns 503 `db: "error"`; the web container turns unhealthy; the worker retries with backoff. |
| Worker event loop stuck | Heartbeat goes stale; container reported unhealthy. |
| Panoscribe or extraction API down | Jobs fail with a friendly message and can be retried; recipes and lists keep working. |

## Verify

- `docker compose -f deploy/compose.yml config --quiet` with a filled
  `.env` succeeds; `docker compose ps` shows every long-running service
  `healthy`.
- From another machine: only 80 and 443 answer (`nmap -Pn <server>`);
  `curl -I https://<domain>/api/health` → 200.
- `pnpm test` covers the rate limiter, the TikTok-only rule and the
  middleware; `python3 -m unittest tests.test_security` (in
  `services/recipe-extraction`) covers the address block, rate limit, text
  cleaning, video length, sweep, `/healthz` and friendly errors.

## Key ADRs

- [ADR-0012](../adr/0012-own-server-compose-deploy.md) — one server with
  Docker Compose behind Caddy (supersedes the Container Apps contract).
- [ADR-0008](../adr/0008-azurite-seam.md) — the storage seam.
