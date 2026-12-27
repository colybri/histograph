#!/bin/bash
# Says which slow checks a pull request needs, from the files that it changes. In main, all of them.
set -euo pipefail

if [ "${GITHUB_EVENT_NAME:-}" != pull_request ]; then
  printf 'app=true\ndeployment=true\n'
  exit
fi

files=$(git diff --name-only --no-renames HEAD^1 HEAD)
# Prints whether some file matches, or does not with -v.
any() { if grep -qE "$@" <<< "$files"; then echo true; else echo false; fi; }

echo "app=$(any -v '^(docs/|[^/]+\.md$)')"
# What the production images are made of, except the code itself, and how they are deployed.
echo "deployment=$(any '^(deploy/|docker/|\.github/workflows/|Dockerfile$|\.dockerignore$|\.node-version$|pnpm-|packages/db/migrations/)|(^|/)package\.json$')"
