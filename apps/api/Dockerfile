# Production image for the API. Build from the repository root:
#
#   docker build -f apps/api/Dockerfile -t calendar-api:local .
#
# One image does two jobs: it runs the server (default command) and, with the
# command overridden, it applies database migrations (compose does that in the
# one-shot `migrate` service). No secret is read at build time; everything
# comes from the environment when the container starts.

ARG NODE_IMAGE=node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

# Shared base: TLS roots for outbound HTTPS (Brevo, Google) and OpenSSL for Prisma.
FROM ${NODE_IMAGE} AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl \
 && rm -rf /var/lib/apt/lists/*

# ── Build: install everything, compile ───────────────────────────────────────
FROM base AS build
RUN npm install --global pnpm@10.17.1
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/package.json
# The package's postinstall step runs `prisma generate`, so the schema has to be
# present before the install.
COPY apps/api/prisma apps/api/prisma
RUN pnpm install --frozen-lockfile --filter api...
COPY apps/api apps/api
RUN pnpm --filter api build

# ── Production dependencies only ──────────────────────────────────────────────
# Installed inside the workspace layout (not with `pnpm deploy`, whose output has
# no workspace file and so skips the install scripts that download the Prisma
# engines and generate the client).
FROM base AS prod-deps
RUN npm install --global pnpm@10.17.1
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/api/prisma apps/api/prisma
RUN pnpm install --frozen-lockfile --prod --filter api...

# ── Runtime ───────────────────────────────────────────────────────────────────
FROM base AS runtime
ARG APP_VERSION=local
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    APP_VERSION=${APP_VERSION} \
    CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1
WORKDIR /app
# Owned by root and read-only to the app user: the process cannot rewrite its own code.
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=prod-deps /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY --from=build /repo/apps/api/prisma ./apps/api/prisma
COPY --from=build /repo/apps/api/package.json ./apps/api/package.json
WORKDIR /app/apps/api
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/v1/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "dist/src/main.js"]
