#!/bin/bash
# Backs PGDATABASE up, restores the copy into a temporary database and compares both.
# Anything written meanwhile shows up as a difference. The job queue is left out
# because the worker writes to it all the time.
set -euo pipefail

copy="${PGDATABASE:?}_rehearsal"
work=$(mktemp -d)
cleanup() {
  dropdb --maintenance-db=postgres --if-exists --force "$copy"
  rm -rf "$work"
}
trap cleanup EXIT

contents() {
  pg_dump --no-owner --restrict-key=rehearsal --exclude-schema=pgboss --dbname="$1"
}

dropdb --maintenance-db=postgres --if-exists --force "$copy"
backup.sh
restore.sh "$copy"
contents "$PGDATABASE" > "$work/original.sql"
contents "$copy" > "$work/restored.sql"
diff "$work/original.sql" "$work/restored.sql"
echo "ok: the restored copy matches $PGDATABASE"
