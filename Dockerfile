FROM node:26.15.1-bookworm-slim AS base
WORKDIR /app
RUN npm install --global pnpm@12.31.0

# Local development: every dependency and the source. compose.yaml chooses the application.
FROM base AS dev
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/admin/package.json apps/admin/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/domain/package.json packages/domain/
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
ENV ASTRO_TELEMETRY_DISABLED=1

# Production: one image for the API and the worker, with only what they need.
# Node.js runs TypeScript directly, so there is no build step.
FROM base AS backend-dependencies
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api apps/api
COPY apps/worker apps/worker
COPY packages packages
RUN pnpm install --prod --frozen-lockfile --ignore-scripts \
  --filter @histograph/api... --filter @histograph/worker...

FROM node:26.15.1-bookworm-slim AS backend
ARG APP_VERSION=development
ENV NODE_ENV=production HOST=0.0.0.0 APP_VERSION=$APP_VERSION
WORKDIR /app
COPY --from=backend-dependencies /app ./
USER node
# The same image runs the worker, with: node apps/worker/src/main.ts
# and the migrations, with: node packages/db/src/migrate.ts
CMD ["node", "apps/api/src/main.ts"]
