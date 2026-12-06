# ADR-0012: Deploy to one Linux server with Docker Compose behind Caddy

## Status

Accepted. Supersedes the Azure Container Apps contract that
`docs/specs/deploy.md` described (CI-built GHCR image, revision at 0% traffic,
smoke test, promote).

## Context

The deploy spec assumed Azure Container Apps with scale-to-zero and a shared
class Postgres. Recipe Hub now has five long-running pieces — the Next.js
web app, the queue worker, the Python extraction API, Panoscribe
(speech-to-text and OCR on CPU) and Postgres — plus blob and queue storage.
Panoscribe needs a warm process and several GB of RAM, the extraction API
and Panoscribe must share a folder of videos, and the project has its own
server rather than an Azure subscription. Scale-to-zero would put a cold
model load in front of every first recipe.

## Decision

Run everything on one linux/amd64 server with Docker Compose
(`deploy/compose.yml`):

- **Caddy is the only public entry point** (80/443, automatic HTTPS). No
  other service publishes a port. Postgres, Azurite, the worker and the
  internal APIs sit on an `internal` network with no internet access;
  services that call third-party APIs (web, extraction API, Panoscribe for
  its model download) also join an egress-only network.
- **Images are built on the server** from pinned base images (exact
  version tags; Panoscribe by digest), run as non-root users where we build
  them, and declare healthchecks. Every service has a restart policy and
  capped logs.
- **Migrations run as a one-shot `migrate` service** that must succeed
  before the web app and worker start.
- **Storage stays behind the existing seam** (ADR-0008): Azurite in a
  private container by default, a real Azure Storage account by setting one
  connection string.
- **Secrets live only in `deploy/.env`** on the server (mode 600), passed to
  each container explicitly — a container receives only the variables it
  uses.

## Consequences

- **Easier**: one machine, one command (`docker compose up -d --build`), no
  cloud account; the internal APIs are unreachable from the internet by
  construction; Panoscribe stays warm.
- **Harder**: no zero-downtime revision swap — an update restarts
  containers (seconds of downtime, jobs resume from the queue). Backups of
  the Postgres and Azurite volumes are the operator's job. One server is a
  single point of failure.
- **Accepted tradeoff**: in-memory per-IP rate limits are correct only
  because there is one web and one extraction-API process; scaling out
  would need a shared limiter.
- Panoscribe currently publishes an arm64 image only; an amd64 build must
  exist before this deploy can run.

## See also

- [ADR-0008](0008-azurite-seam.md) — the storage seam this keeps.
- `docs/specs/deploy.md` — the current deploy contract.
- `README.md` → Deploy — the operator steps.
