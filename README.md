# Recipe Hub

Recipe Hub helps people turn cooking videos into structured recipes. Every
recipe that passes validation is published to Explore automatically; people
save the ones they want to their cookbook. For a video link, the web app
checks the source, puts an extraction job on a local queue, and a background
worker sends the video through Panoscribe for speech and on-screen text. A
recipe service then uses the configured Classroom AI endpoint to turn that
evidence into a recipe.

**Production hosting:** one Linux server with Docker Compose behind Caddy —
see [Deploy to the Azure VM](#deploy-to-the-azure-vm).

## What you need

| Install | Version | macOS (Homebrew) | Windows |
|---|---|---|---|
| [Git](https://git-scm.com/downloads) | any | `brew install git` | Use WSL2 (below) |
| [Node.js](https://nodejs.org/) | 24 | `brew install node@24` | Inside WSL2 |
| [pnpm](https://pnpm.io/installation) | 11.17.0 | `npm install -g pnpm@11.17.0` | Inside WSL2 |
| [Python](https://www.python.org/downloads/) | 3.9 or newer | `brew install python@3.12` | `sudo apt install python3 python3-venv` |
| [FFmpeg](https://ffmpeg.org/download.html) | any | `brew install ffmpeg` | `sudo apt install ffmpeg` |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | current | `brew install --cask docker` | Install on Windows; enable WSL integration |

Keep about 40 GB of disk space free: the Panoscribe image alone is about 10 GB.
You do not need to install PostgreSQL or Azure Storage; the app runs its own.

On Windows, install [WSL2](https://learn.microsoft.com/windows/wsl/install)
and run every command in its Ubuntu terminal. The setup has only been run on
an Apple Silicon Mac so far.

Ask the team privately for these values. Never commit or post them:
`SMVD_RAPIDAPI_KEY`, `CLASSROOM_AI_URL`, `CLASSROOM_AI_KEY`, `AUTH_GOOGLE_ID`,
and `AUTH_GOOGLE_SECRET`.

## First-time setup

### 1. Get the code and install

```sh
git clone https://github.com/olivia-jervise/Recipe-Hub.git
cd Recipe-Hub
git switch feature/recipe-pipeline-stabilization
pnpm install --frozen-lockfile
pnpm prisma:generate
python3 -m venv .venv
./.venv/bin/python -m pip install -r services/recipe-extraction/requirements.txt
```

### 2. Add your settings

```sh
cp apps/web/.env.example apps/web/.env.local
cp services/recipe-extraction/.env.example services/recipe-extraction/.env
openssl rand -base64 32
```

Put the generated value in `AUTH_SECRET` in `apps/web/.env.local`, then fill in
the team values in both files. Both are ignored by Git. The Google OAuth client
must list this redirect URI, and your Google account must be one of its test
users if the client is still in testing:

```text
http://localhost:3000/api/auth/callback/google
```

### 3. Build Panoscribe (once)

Panoscribe is a separate public project. Open Docker Desktop, wait until it is
running, then build the image Recipe Hub expects. This downloads several
gigabytes and can take a long time.

```sh
cd ..
git clone https://github.com/dagonet/panoscribe.git
cd panoscribe
git checkout a6b6364
sed -i.bak '/uv sync/s/--extra photo/--extra photo --extra api/' Dockerfile
docker build -t panoscribe-api:latest .
cd ../Recipe-Hub
```

The `sed` line adds Panoscribe's HTTP API, which its Dockerfile leaves out.

## Run it every day

Open Docker Desktop, wait until it is running, then from `Recipe-Hub`:

```sh
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). `pnpm dev` checks ports and
settings, starts Panoscribe, then runs the web app, worker, database, storage
emulator, and extraction API. The first start creates the database and applies
migrations. Keep the terminal open, and do not run a second `pnpm dev`.

After pulling new code, run
`pnpm install --frozen-lockfile && pnpm prisma:generate` first.

## Try the video recipe flow

1. Sign in with the team's Google OAuth setup using **Sign in**.
2. Choose **Create** and paste a public TikTok video link (or upload a
   video of at most 25 MB).
3. Choose **Make recipe** and wait for the background job.
4. The finished recipe is published to **Explore** automatically — there is
   no Publish toggle and no Regenerate. Choose **Save to cookbook** to keep
   it in your cookbook. Only an admin (`ADMIN_EMAILS`) can unpublish a
   recipe.

The first live extraction also depends on the video being available to the
configured link-inspection provider and on Panoscribe and Classroom AI being
reachable. Those external services may have their own access limits.

## Stop and restart

- Press **Ctrl+C** in the `pnpm dev` terminal. Your recipes stay on disk.
- To also stop Panoscribe: `docker compose stop panoscribe-api`
- To restart, open Docker Desktop and run `pnpm dev`.

A video that was processing when you stopped resumes after a restart. Do not
delete `.pgdata/` or `.azurite/`, and do not run `pnpm db:reset`: they hold your
recipes.

## Common problems

| Problem | What to do |
|---|---|
| "These ports are already in use" | Recipe Hub is already running, or another program has the port. Press Ctrl+C in the other terminal. `lsof -nP -iTCP:3000 -sTCP:LISTEN` shows what uses a port. |
| "Cannot connect to the Docker daemon" | Open Docker Desktop, wait until it is running, and rerun `pnpm dev`. |
| Docker cannot find or pull `panoscribe-api:latest` | Build it with step 3 of the setup. |
| `No module named uvicorn` | Rerun the two Python commands in step 1. |
| "Classroom AI credentials are not configured." | Fill in `services/recipe-extraction/.env`, then restart. |
| "The video service is not configured." | Set `SMVD_RAPIDAPI_KEY` in `apps/web/.env.local`, then restart. |
| Google sign-in fails | Check the three Google and auth settings, the redirect URI, and the OAuth client's test users. |
| "Recipe extraction was interrupted." | The worker stopped mid-job. Submit the link again. |
| "Panoscribe API request failed." | Run `docker compose ps`; if Panoscribe is not healthy, run `docker compose up -d panoscribe-api`. |
| A video is too large | Links are limited to 250 MB and uploads to 25 MB. |
| Processing takes minutes | Expected: Panoscribe runs on the CPU. A 3-minute video took about 3.5 minutes on a MacBook Air. |

## Current project status

Verified on a local Mac with the live services: TikTok link extraction, reuse of
an earlier recipe, video upload, creator attribution, cover images, persistence
across restarts, and recovery after the worker is killed.

Only TikTok links are offered in the app. Not yet verified live: the browser
flow of signing in, saving, and automatic publishing to Explore, which has
automated tests only.

AI-generated amounts and times can be wrong; check them against the video.

## Tests and checks

Run these from the repository root:

```sh
pnpm test
pnpm typecheck
pnpm build
```

The automated tests use local/in-memory test data and do not require the live
video services. Python extraction-service tests can be run with:

```sh
cd services/recipe-extraction
../../.venv/bin/pip install -r requirements-dev.txt
../../.venv/bin/python -m unittest test_main tests.test_nutrition tests.test_api_routes tests.test_security
```

## Deploy to the Azure VM

Recipe Hub runs on one linux/amd64 VM as a Docker Compose stack. Only the
Caddy reverse proxy is reachable from the internet; it gets HTTPS
certificates automatically. The contract is in
[docs/specs/deploy.md](docs/specs/deploy.md) and the decision in
[ADR-0012](docs/adr/0012-own-server-compose-deploy.md).

**Live:** <https://20-120-33-221.sslip.io> — VM static IP `20.120.33.221`.
[sslip.io](https://sslip.io) resolves `20-120-33-221.sslip.io` to that IP, so
no DNS setup is needed and Caddy gets the certificate automatically.

**VM:** Ubuntu 24.04 LTS, x64 (not Arm), 4+ vCPUs, 8 GB RAM (e.g.
Standard_D4s_v5 / B4ms), 64 GB disk, a static public IP, and a host name
that resolves to it: either `<ip-with-dashes>.sslip.io` or your own domain
with a DNS A record.

The steps use `/opt/recipe-hub` as the checkout folder; it can be anywhere.
Every `docker compose` command below runs from its `deploy/` folder.

1. **Network security group:** allow inbound 22 (SSH, from your IP only),
   80 and 443 (TCP and UDP). Deny everything else. Docker bypasses `ufw`,
   which is why the compose file publishes only the proxy's 80/443 and
   nothing else.
2. **Install Docker** (on the VM):
   ```sh
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER   # log out and back in
   docker compose version
   ```
3. **Get the code:**
   ```sh
   sudo mkdir -p /opt/recipe-hub && sudo chown $USER /opt/recipe-hub
   git clone <repo URL> /opt/recipe-hub && cd /opt/recipe-hub
   git checkout <release tag or commit>
   ```
4. **Panoscribe image (amd64).** The published image is arm64 only. Build
   it on the VM (amd64 natively; see [Build Panoscribe](#3-build-panoscribe-once)
   for the checkout and the `--extra api` edit), then pin it by ID:
   ```sh
   docker build -t panoscribe-api:prod ~/panoscribe
   docker image inspect panoscribe-api:prod --format '{{.Id}}'
   ```
   Or build elsewhere with `docker buildx build --platform linux/amd64
   --push -t <registry>/panoscribe-api:<tag> .` and use
   `<registry>/panoscribe-api@sha256:<digest>`.
5. **Configure:**
   ```sh
   cd /opt/recipe-hub/deploy
   cp .env.example .env && chmod 600 .env
   ```
   Fill in every value (`SITE_ADDRESS=20-120-33-221.sslip.io` — the host
   name only, no `https://`; `openssl rand -hex 32` for `POSTGRES_PASSWORD`,
   `openssl rand -base64 32` for `AUTH_SECRET`; `PANOSCRIBE_IMAGE` from
   step 4; `ADMIN_EMAILS` for who may unpublish). In Google Cloud Console
   the OAuth client's authorized redirect URI must be exactly
   `https://<SITE_ADDRESS>/api/auth/callback/google` (live:
   `https://20-120-33-221.sslip.io/api/auth/callback/google`).
   A missing required value stops `docker compose` with its name.
6. **Start:**
   ```sh
   docker compose up -d --build
   docker compose ps     # every service "healthy"; migrate "exited (0)"
   ```
   Migrations run automatically (the `migrate` service) before the web app
   and worker start; each migration is one transaction.
7. **Check:** `curl -I https://<SITE_ADDRESS>/api/health` returns 200, and
   from another machine only 80 and 443 answer (`nmap -Pn <SITE_ADDRESS>`).

**Update** (from your checkout, e.g. `/opt/recipe-hub`):
```sh
git fetch && git checkout <new tag or commit>
cd deploy
mkdir -p ~/backups
docker compose exec -T postgres pg_dump -U recipehub -Fc recipehub > ~/backups/recipehub-pre-update-$(date +%F).dump
docker compose up -d --build
```
Jobs in progress resume from the queue.

**Rollback:** check out the previous tag or commit and run
`docker compose up -d --build` again. Migrations only move forward; if the
release you are leaving applied a migration the old code cannot run
against, restore the backup taken before the update (below) first.

**Logs:** `docker compose logs -f --tail=200 web worker recipe-api`
(also `proxy`, `migrate`, `panoscribe-api`, `postgres`). Each container
keeps at most 5 × 10 MB of JSON logs under `/var/lib/docker/containers/`.

**Backups:** the data lives in the `postgres-data` and `azurite-data`
volumes. Database dump (run nightly from cron, and before every update),
from the `deploy/` folder of your checkout, wherever it is:
```sh
cd <checkout>/deploy        # e.g. /opt/recipe-hub/deploy
mkdir -p ~/backups
docker compose exec -T postgres pg_dump -U recipehub -Fc recipehub > ~/backups/recipehub-$(date +%F).dump
```
Nightly, as the user that runs Docker: `crontab -e` and add one line (put
your checkout path in place of `/opt/recipe-hub`; cron needs `%` escaped as
`\%`). It dumps at 03:15 server time, writes to a temporary file first so a
failed dump never looks like a good one, and only then deletes dumps older
than 14 days:
```cron
15 3 * * * cd /opt/recipe-hub/deploy && mkdir -p "$HOME/backups" && docker compose exec -T postgres pg_dump -U recipehub -Fc recipehub > "$HOME/backups/recipehub.tmp" && mv "$HOME/backups/recipehub.tmp" "$HOME/backups/recipehub-$(date +\%F).dump" && find "$HOME/backups" -name 'recipehub-*.dump' -mtime +13 -delete
```
Check it ran with `ls -lt ~/backups | head`. The pruning also removes
`recipehub-pre-update-*` and `recipehub-pre-rename-*` dumps older than 14 days;
copy any you want to keep off the VM first.

Restore into a running stack:
```sh
docker compose stop web worker
docker compose exec -T postgres pg_restore -U recipehub -d recipehub --clean --if-exists < ~/backups/recipehub-<date>.dump
docker compose start web worker
```
Copy dumps off the VM (e.g. `az storage blob upload`). Uploaded covers live
in `azurite-data`; back it up with
`docker run --rm -v recipe-hub-prod_azurite-data:/data -v ~/backups:/b alpine tar czf /b/azurite-$(date +%F).tgz -C /data .`.

**Cost protection.** Paid external calls for one **new** TikTok recipe:

| Call | Count | When |
|---|---|---|
| RapidAPI video provider (`SMVD_RAPIDAPI_KEY`) | 1 | Create, before queueing (uploads skip it) |
| Video download from the provider's host | 1, up to 3 | Worker; retried only on download/Panoscribe/network errors |
| Classroom AI | 1, at most 2 | `summarize`, then `generate` only if the first answer is invalid; AI failures are never retried |
| USDA FoodData Central (free key) | 0 at Create | Later, when a signed-in user opens the recipe: up to 3 per ingredient not already cached, then served from the database |

Panoscribe runs on the VM (CPU only, no per-call cost). A video already
made, or already in progress, costs no paid calls. Limits on Create:

| Limit | Default | Scope | Setting |
|---|---|---|---|
| New recipes per 24 h | 20 | per account (counted in the database), guests per IP (in memory) | `RATE_LIMIT_NEW_RECIPES` |
| Starting an extraction or inspecting a link | 10 per 10 min | per IP | `RATE_LIMIT_EXTRACTIONS`, `RATE_LIMIT_EXTRACTIONS_WINDOW_SECONDS` |
| Link inspections (`POST /api/media/inspect`, sign-in required) | 20 per 24 h | per account (in memory) | `RATE_LIMIT_INSPECTIONS` |
| Every other API call | 300 per min | per IP | `RATE_LIMIT_API_PER_MINUTE` |
| Extraction API calls | 30 per min | per caller — in practice all of web + worker, so global | `RATE_LIMIT_EXTRACT_PER_MINUTE` in the extraction service (not passed through `deploy/compose.yml`) |
| Worker | one job at a time | global | — |

So one account costs at most about 40 RapidAPI calls (20 recipes plus 20
inspections) and 40 Classroom AI calls a day. No route runs an extraction
outside the queue. There is no global daily cap.

**Compose project name:** `deploy/compose.yml` sets `name: recipe-hub-prod`,
so its containers, networks and volumes (`recipe-hub-prod_postgres-data`,
`recipe-hub-prod_azurite-data`, `recipe-hub-prod_caddy-data`, …) never clash
with local development, whose project is `recipe-hub`. A server first
deployed before this rename runs as project `recipe-hub` with volumes named
`recipe-hub_*`. **Renaming a project does not move its volumes:** pulling the
new compose file and running `docker compose up` would start an empty
database next to the old one (and fail on ports 80/443 while the old stack
runs). Do not apply the rename on a live server without a backup. Move the
data once, from the `deploy/` folder, while still on the old commit:
```sh
mkdir -p ~/backups
docker compose exec -T postgres pg_dump -U recipehub -Fc recipehub > ~/backups/recipehub-pre-rename-$(date +%F).dump
docker run --rm -v recipe-hub_azurite-data:/data -v ~/backups:/b alpine tar czf /b/azurite-pre-rename-$(date +%F).tgz -C /data .
docker compose down        # stops project recipe-hub; its volumes are kept
for v in postgres-data azurite-data caddy-data caddy-config; do
  docker volume create recipe-hub-prod_$v
  docker run --rm -v recipe-hub_$v:/from:ro -v recipe-hub-prod_$v:/to alpine cp -a /from/. /to/
done
git fetch && git checkout <commit with the rename>
docker compose up -d --build
docker compose ps          # every service healthy; sign in and open a recipe
```
Copying `caddy-data` keeps the existing certificate, so Caddy does not have
to request a new one. Compose may warn that a volume "already exists but was
not created by Docker Compose"; that is expected. If it ever asks to
recreate a volume, answer **No**. To roll back, `docker compose down`,
check out the old commit and `docker compose up -d`: the old `recipe-hub_*`
volumes are untouched. Once the new stack is verified, remove them with
`docker volume rm recipe-hub_postgres-data recipe-hub_azurite-data
recipe-hub_caddy-data recipe-hub_caddy-config recipe-hub_shared-videos`.

**Memory:** each service has a `mem_limit` (Panoscribe 4 GB, web, recipe
API and Postgres 1 GB, the rest 512 MB or less), overridable in `.env`
(`*_MEM_LIMIT`).

## More information

- [Project specifications](docs/specs/)
- [Development and contribution workflow](CONTRIBUTING.md)
- [Agent conventions](AGENTS.md)
