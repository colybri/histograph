#!/bin/bash
# Replaces the development servers of the site and the panel with what visitors get, which loads
# much faster. Only for continuous integration.
set -euo pipefail

export PUBLIC_TILES_URL=http://localhost:8333/tiles VITE_TILES_URL=http://localhost:8333/tiles
export PUBLIC_API_URL=http://localhost:3000 API_URL=http://127.0.0.1:3000
pnpm build
docker compose stop web admin
nohup pnpm --filter @histograph/web run preview --ignore-lock --host 127.0.0.1 &> web.log &
nohup pnpm --filter @histograph/admin run preview --host 127.0.0.1 &> admin.log &
for port in 4321 5173; do
  curl --silent --show-error --fail --output /dev/null \
    --retry 30 --retry-delay 1 --retry-all-errors "http://localhost:$port"
done
