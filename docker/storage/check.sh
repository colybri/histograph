#!/bin/sh
# Used by `make test`. Confirms that every bucket exists.
set -eu
found=$(echo s3.bucket.list | weed shell 2>/dev/null)
for bucket in $(echo "$S3_BUCKET" | tr , ' '); do
  if ! echo "$found" | grep -qw "$bucket"; then
    echo "missing bucket: $bucket" >&2
    exit 1
  fi
  echo "ok: bucket $bucket"
done
