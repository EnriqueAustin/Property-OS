#!/bin/sh
# Backs up the database and the uploaded photos into one dated folder.
#
#   ./deploy/backup.sh .env.prod /var/backups/propertyos
#
# The folder holds guests' personal details: keep it private, and copy it off this server.
set -eu
export MSYS_NO_PATHCONV=1

env_file=${1:?usage: backup.sh <env file> <backup folder>}
root=${2:?usage: backup.sh <env file> <backup folder>}
uploads=${UPLOADS_VOLUME-property-os_uploads}
keep_days=${BACKUP_KEEP_DAYS:-30}

if [ -n "$uploads" ] && [ ! -d "$uploads" ] && ! docker volume inspect "$uploads" > /dev/null 2>&1; then
  echo "There is no photo volume called $uploads. Set UPLOADS_VOLUME to its name (docker volume ls)." >&2
  exit 1
fi

umask 077
mkdir -p "$root"
root=$(cd "$root" && { pwd -W 2>/dev/null || pwd; })
# Must be the server's Postgres version or newer.
pg_image=${PG_IMAGE:-postgres:16-alpine}
here=$(cd "$(dirname "$0")" && { pwd -W 2>/dev/null || pwd; })
name=$(date -u +%Y-%m-%d_%H%M%SZ)
part="$root/$name.part"
mkdir "$part"

docker run --rm --env-file "$env_file" ${DOCKER_NETWORK:+--network "$DOCKER_NETWORK"} \
  -v "$here:/deploy:ro" -v "$part:/backup" "$pg_image" sh /deploy/pg.sh backup

if [ -n "$uploads" ]; then
  docker run --rm -v "$uploads:/uploads:ro" -v "$part:/backup" "$pg_image" \
    tar -czf /backup/uploads.tar.gz -C /uploads .
fi

# Only a finished backup gets its real name, so a half-written one is never mistaken for one.
mv "$part" "$root/$name"
find "$root" -mindepth 1 -maxdepth 1 -type d -name '20??-??-??_??????Z' -mtime "+$keep_days" -exec rm -rf {} +
echo "Backup finished: $root/$name"
