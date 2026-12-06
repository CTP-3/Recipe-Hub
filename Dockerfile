# syntax=docker/dockerfile:1
# Node images for Recipe Hub, built from the repo root:
#   docker build --platform linux/amd64 --target web     -t recipe-hub-web .
#   docker build --platform linux/amd64 --target worker  -t recipe-hub-worker .
#   docker build --platform linux/amd64 --target migrate -t recipe-hub-migrate .
# Pinned base, non-root runtime user, healthchecks. See docs/specs/deploy.md.

FROM node:22.23.5-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN apt-get update && \
    apt-get install -y --no-install-recommends openssl ca-certificates && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /repo

# ---- Install, generate the Prisma client, build the web app. ----
FROM base AS build
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm prisma:generate
RUN pnpm --filter @project/web build

# ---- Shared runtime: the built workspace, owned by root, run as `node`. ----
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /repo /repo
USER node

FROM runtime AS web
WORKDIR /repo/apps/web
ENV PORT=3000 HOSTNAME=0.0.0.0
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "node_modules/next/dist/bin/next", "start"]

FROM runtime AS worker
WORKDIR /repo/apps/worker
ENV WORKER_HEARTBEAT_FILE=/tmp/worker-heartbeat
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "const t=+require('fs').readFileSync(process.env.WORKER_HEARTBEAT_FILE,'utf8');process.exit(Date.now()-t<120000?0:1)"
CMD ["node", "--import", "tsx", "src/index.ts"]

FROM runtime AS migrate
WORKDIR /repo/apps/migrate
CMD ["node", "--import", "tsx", "src/index.ts"]
