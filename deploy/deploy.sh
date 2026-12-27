#!/bin/bash
# Runs on the server, in the folder with compose.yaml and .env. Usage: deploy.sh <version>
# If the new version does not become healthy, the previous one comes back and the script fails.
set -euo pipefail
cd "$(dirname "$0")"

version=${1:?missing the version}
previous=$(cat current 2>/dev/null || true)

start() {
  VERSION=$1 docker compose up --detach --wait --wait-timeout 180 --remove-orphans
}

export VERSION=$version
docker compose --profile migrate pull --quiet
# Migrations work with the previous version too, so it keeps serving meanwhile.
docker compose run --rm migrate

if start "$version"; then
  echo "$version" > current
  docker image prune --all --force --filter until=168h > /dev/null
  echo "ok: running $version"
  exit
fi

docker compose logs --tail 50 api worker >&2
if [ -n "$previous" ]; then
  echo "$version is not healthy, going back to $previous" >&2
  start "$previous"
fi
exit 1
