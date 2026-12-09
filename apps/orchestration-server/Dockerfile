# syntax=docker/dockerfile:1.7
FROM node:24.18.1-bookworm-slim@sha256:235600a8101ab264e117b1768e925532262668dc9b581ef1dd7d96ced463b8e7 AS build

RUN corepack enable && corepack prepare pnpm@9.0.0 --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json tsconfig.base.json ./
COPY apps/orchestration-server ./apps/orchestration-server
# Other workspace manifests must exist for `pnpm install --frozen-lockfile`; the lockfile covers every importer.
COPY apps/mission-control-ui/package.json ./apps/mission-control-ui/package.json
COPY apps/workflow-executor/package.json ./apps/workflow-executor/package.json
COPY packages ./packages
# @fdlc/fab is a file: dependency on a vendored tarball.
COPY vendor ./vendor
COPY agents ./agents
COPY contracts ./contracts
COPY convex ./convex

RUN pnpm install --frozen-lockfile \
  && pnpm run ci:prepare \
  && pnpm --filter @mission-control/orchestration-server build

FROM node:24.18.1-bookworm-slim@sha256:235600a8101ab264e117b1768e925532262668dc9b581ef1dd7d96ced463b8e7 AS runtime

ENV NODE_ENV=production \
    ORCHESTRATION_PORT=4100
WORKDIR /app

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/apps/orchestration-server ./apps/orchestration-server
COPY --from=build --chown=node:node /app/packages ./packages
COPY --from=build --chown=node:node /app/agents ./agents
COPY --from=build --chown=node:node /app/contracts ./contracts
COPY --chown=node:node infra/cloud-worker/entrypoint.sh /usr/local/bin/mc-cloud-worker-entrypoint

# Persistent worker state (accounting journal). A named volume mounted here inherits this ownership on first use.
RUN mkdir -p /var/lib/mc-worker/journal && chown -R node:node /var/lib/mc-worker

USER node
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4100/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]

CMD ["node", "apps/orchestration-server/dist/apps/orchestration-server/src/index.js"]
