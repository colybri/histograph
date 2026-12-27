#!/bin/bash
# Restores a copy of PGDATABASE into a new database. Never touches an existing one.
# Usage: restore.sh <new database> [copy, the latest by default]
set -euo pipefail

: "${PGDATABASE:?}" "${BACKUP_BUCKET:?}"
target=${1:?missing the name of the new database}
folder="storage:$BACKUP_BUCKET/$PGDATABASE"
name=${2:-$(rclone lsf "$folder" --files-only --include '*.dump' | sort | tail -n 1)}
[ -n "$name" ] || { echo "there are no copies of $PGDATABASE" >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

rclone copyto "$folder/$name" "$work/$name"
createdb --maintenance-db=postgres --template=template0 "$target"
pg_restore --exit-on-error --no-owner --dbname="$target" "$work/$name"
echo "ok: restored $PGDATABASE/$name into $target"
