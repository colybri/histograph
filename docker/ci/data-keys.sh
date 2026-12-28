#!/bin/bash
# Says under which names the imported data is kept between runs. A name comes from the content of
# everything that the data and its map are made of, in one commit.
#   key: the one of what is being tested.
#   bases: the ones of the last commits of main, if this pull request does not change the import.
#          Their data only needs the new migrations, and its map again.
set -euo pipefail

# What fills the database, and where.
import=(data apps/worker/src/import apps/worker/src/relief apps/worker/src/seed.ts
  apps/worker/src/relief.ts compose.yaml .env.example docker/ci Dockerfile)
# What changes the tables or draws the map from them.
rest=(apps/worker/src packages/db/src packages/db/migrations packages/domain/src pnpm-lock.yaml)

# Prints the name of what some paths have in a commit.
content() { git ls-tree -r "$1" -- "${@:2}" | sha256sum | cut -c1-32; }

echo "key=data-$(content HEAD "${import[@]}" "${rest[@]}")"

echo 'bases<<END'
if [ "${GITHUB_EVENT_NAME:-}" = pull_request ]; then
  # The first parent of the merge is main. Its last commit may still be importing.
  for commit in $(git rev-list --first-parent --max-count=5 HEAD^1); do
    if [ "$(content "$commit" "${import[@]}")" = "$(content HEAD "${import[@]}")" ]; then
      echo "data-$(content "$commit" "${import[@]}" "${rest[@]}")"
    fi
  done
fi
echo END
