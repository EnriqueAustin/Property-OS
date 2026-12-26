#!/bin/sh
# Restores a backup into an EMPTY database and checks every table against it.
#
#   ./deploy/restore.sh .env.restore /var/backups/propertyos/2027-01-15_010000Z
#
# DB_* in the env file name the database to fill. A database that already has
# tables is refused, so this can never overwrite the live one.
set -eu
export MSYS_NO_PATHCONV=1

env_file=${1:?usage: restore.sh <env file> <backup>}
backup=$(cd "${2:?usage: restore.sh <env file> <backup>}" && { pwd -W 2>/dev/null || pwd; })
uploads=${UPLOADS_VOLUME-}
# Must be the server's Postgres version or newer.
pg_image=${PG_IMAGE:-postgres:16-alpine}
here=$(cd "$(dirname "$0")" && { pwd -W 2>/dev/null || pwd; })

docker run --rm --env-file "$env_file" ${DOCKER_NETWORK:+--network "$DOCKER_NETWORK"} \
  -v "$here:/deploy:ro" -v "$backup:/backup:ro" "$pg_image" sh /deploy/pg.sh restore

if [ -n "$uploads" ]; then
  docker run --rm -v "$uploads:/uploads" -v "$backup:/backup:ro" "$pg_image" \
    sh -c 'tar -xzf /backup/uploads.tar.gz -C /uploads && echo "Photos restored: $(find /uploads -type f | wc -l)"'
else
  echo "Photos not restored: set UPLOADS_VOLUME to restore them too."
fi
