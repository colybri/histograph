#!/bin/bash
# Backs up when it starts, and then every day at 03:00 UTC. A failure is retried every hour.
# The monitoring workflow warns when there is no recent copy.
set -uo pipefail

while true; do
  if backup.sh; then
    next=$(date -u -d 'today 03:00' +%s)
    now=$(date -u +%s)
    [ "$next" -gt "$now" ] || next=$(date -u -d 'tomorrow 03:00' +%s)
    sleep $((next - now))
  else
    echo "the backup failed, trying again in an hour" >&2
    sleep 3600
  fi
done
