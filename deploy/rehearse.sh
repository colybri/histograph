#!/bin/bash
# Rehearses a deployment on this machine, with everything but Cloudflare and the server itself:
# the first one, an update, and a broken version that must go back to the previous one.
set -euo pipefail
cd "$(dirname "$0")/.."

registry=histograph-rehearsal-registry
work=$(mktemp -d)
compose() { (cd "$work" && VERSION=${VERSION:-none} docker compose "$@"); }
# Called by the trap below. ShellCheck changed the code of this warning in 0.11.
# shellcheck disable=SC2317,SC2329
cleanup() {
  compose --profile migrate down --volumes --remove-orphans || true
  docker rm --force --volumes "$registry" > /dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

docker run --detach --name "$registry" --publish 127.0.0.1::5000 registry:3 > /dev/null
REGISTRY=$(docker port "$registry" 5000/tcp)
cp deploy/{compose.yaml,rehearsal.yaml,deploy.sh} "$work"
cat > "$work/.env" <<ENV
REGISTRY='$REGISTRY'
POSTGRES_PASSWORD='rehearsal'
AUTH_SECRET='rehearsal-rehearsal-rehearsal-rehearsal'
PANEL_URL='https://admin.example.org'
S3_ACCESS_KEY='rehearsal'
S3_SECRET_KEY='rehearsal-secret'
S3_PROVIDER='Other'
S3_ENDPOINT='http://storage:8333'
BACKUP_BUCKET='histograph-backups'
TILES_BUCKET='tiles'
COMPOSE_FILE='compose.yaml:rehearsal.yaml'
ENV

publish() { # <version> <backend image>
  docker tag "$2" "$REGISTRY/histograph-backend:$1"
  docker tag histograph-backup "$REGISTRY/histograph-backup:$1"
  docker push --quiet "$REGISTRY/histograph-backend:$1"
  docker push --quiet "$REGISTRY/histograph-backup:$1"
}
running() {
  VERSION=$1 compose exec -T api node -e "
    fetch('http://127.0.0.1:3000/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ version }' }),
    }).then((r) => r.json()).then(({ data }) => {
      if (data.version !== '$1') throw new Error('it runs ' + data.version);
    })"
}

docker build --quiet --tag histograph-backup docker/backup
for version in one two; do
  docker build --quiet --target backend --build-arg APP_VERSION=$version --tag histograph-backend:$version .
  publish $version histograph-backend:$version
done
docker build --quiet --tag histograph-backend:broken - <<'DOCKERFILE'
FROM histograph-backend:two
CMD ["node", "-e", "process.exit(1)"]
DOCKERFILE
publish broken histograph-backend:broken

"$work/deploy.sh" one
running one
"$work/deploy.sh" two
running two
if "$work/deploy.sh" broken; then
  echo "the broken version was accepted" >&2
  exit 1
fi
running two
echo "ok: the broken version was rejected and the previous one is back"

# The copy made on starting takes a moment.
for _ in {1..30}; do
  if BACKUP_BUCKET=histograph-backups \
    NETWORK=histograph-production_default \
    RCLONE_CONFIG_STORAGE_TYPE=s3 RCLONE_CONFIG_STORAGE_PROVIDER=Other \
    RCLONE_CONFIG_STORAGE_ENDPOINT=http://storage:8333 \
    RCLONE_CONFIG_STORAGE_ACCESS_KEY_ID=rehearsal \
    RCLONE_CONFIG_STORAGE_SECRET_ACCESS_KEY=rehearsal-secret \
    deploy/check-backup.sh; then exit; fi
  sleep 2
done
exit 1
