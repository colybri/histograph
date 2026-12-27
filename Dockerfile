FROM node:26.15.1-bookworm-slim AS base
WORKDIR /app
RUN npm install --global pnpm@12.31.0

# Builds the tiles of the map. Debian has no package for it.
FROM node:26.15.1-bookworm AS tippecanoe
ADD --checksum=sha256:719b6d7b98f6be8aef102c75960cf91f5cb8bdbb2516f442b5668dcf1e181265 \
  https://codeload.github.com/felt/tippecanoe/tar.gz/68ab8dcc229f95b8b25877697d5e8d66783af503 \
  /tmp/tippecanoe.tar.gz
RUN mkdir /tmp/tippecanoe \
  && tar xzf /tmp/tippecanoe.tar.gz -C /tmp/tippecanoe --strip-components=1 \
  && make -C /tmp/tippecanoe -j"$(nproc)" tippecanoe \
  && mkdir -p /out/bin /out/lib \
  && cp /tmp/tippecanoe/tippecanoe /out/bin/ \
  && cp -L /usr/lib/*-linux-gnu/libsqlite3.so.0 /out/lib/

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
COPY packages/map/package.json packages/map/
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY --from=tippecanoe /out/ /usr/local/
RUN ldconfig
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
COPY --from=tippecanoe /out/ /usr/local/
RUN ldconfig
COPY --from=backend-dependencies /app ./
COPY data data
USER node
# The same image runs the worker, with: node apps/worker/src/main.ts
# and the migrations, with: node packages/db/src/migrate.ts
CMD ["node", "apps/api/src/main.ts"]
