#!/bin/bash
# Copies the database PGDATABASE to the bucket, then deletes its copies older than 7 days.
# If a copy fails nothing is deleted, so the last good ones remain.
set -euo pipefail

: "${PGDATABASE:?}" "${BACKUP_BUCKET:?}"
folder="storage:$BACKUP_BUCKET/$PGDATABASE"
name="$(date -u +%Y-%m-%dT%H%M%SZ).dump"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

pg_dump --format=custom --file="$work/$name"
rclone copyto "$work/$name" "$folder/$name"
rclone check "$work" "$folder" --one-way --download --quiet
rclone delete "$folder" --min-age 7d
echo "ok: backup $PGDATABASE/$name, $(stat -c %s "$work/$name") bytes"
