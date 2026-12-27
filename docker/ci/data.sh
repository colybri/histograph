#!/bin/bash
# Keeps the volumes with the imported data and the tiles in a file, or puts them back. Only for
# continuous integration: it needs root, and overwrites the local data.
set -euo pipefail

file=.cache/data/volumes.tar
names=(db-data storage-data)
volumes=("${names[@]/#/histograph_}")
root=$(docker info --format '{{.DockerRootDir}}')/volumes

case $1 in
  save)
    # Nothing can be writing meanwhile.
    docker compose stop
    mkdir -p "$(dirname "$file")"
    sudo tar --create --numeric-owner --directory "$root" --file "$file" "${volumes[@]}"
    sudo chown "$USER" "$file"
    ;;
  load)
    for name in "${names[@]}"; do
      docker volume create --label com.docker.compose.project=histograph \
        --label "com.docker.compose.volume=$name" "histograph_$name"
    done
    sudo tar --extract --numeric-owner --directory "$root" --file "$file"
    ;;
  *)
    echo "Usage: data.sh save|load" >&2
    exit 1
    ;;
esac
