#!/bin/bash
# Fails if the bucket has no recent copy of the database. rclone reads the remote called
# "storage" from the environment.
set -euo pipefail

args=()
while read -r name; do args+=(--env "$name"); done < <(compgen -e RCLONE_)
recent=$(docker run --rm --network "${NETWORK:-bridge}" "${args[@]}" rclone/rclone:1.76.1 \
  lsf "storage:${BACKUP_BUCKET:?}/histograph" --files-only --include '*.dump' --max-age "${MAX_AGE:-26h}")
[ -n "$recent" ] || { echo "there is no backup from the last ${MAX_AGE:-26h}" >&2; exit 1; }
echo "ok: $(tail -n 1 <<< "$recent")"
