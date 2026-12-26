#!/bin/sh
# Runs inside the postgres image for backup.sh and restore.sh.
set -eu

export PGHOST="$DB_HOST" PGPORT="${DB_PORT:-5432}" PGUSER="$DB_USER" PGPASSWORD="$DB_PASSWORD" PGDATABASE="$DB_NAME"
export PGTZ=UTC
[ "${DB_SSL:-false}" = true ] && export PGSSLMODE=require

# Row count and content hash of every table.
fingerprint="SELECT format('%s %s', table_name, array_to_string(xpath('/row/*/text()', query_to_xml(format(
    'SELECT count(*) AS n, md5(coalesce(string_agg(md5(t::text), '''' ORDER BY md5(t::text) COLLATE \"C\"), '''')) AS h FROM public.%I t',
    table_name), false, true, '')), ' '))
  FROM information_schema.tables
  WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
  ORDER BY table_name COLLATE \"C\""

case "$1" in
  backup)
    # Both read the same snapshot, so bookings made meanwhile cannot make them differ.
    psql -qAtX -v ON_ERROR_STOP=1 <<SQL
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT pg_export_snapshot() AS snapshot \gset
\setenv SNAPSHOT :snapshot
\! pg_dump --format=custom --no-owner --no-acl --snapshot="\$SNAPSHOT" --file=/backup/database.dump || touch /backup/failed
\o /backup/tables.txt
$fingerprint;
\o
COMMIT;
SQL
    if [ -e /backup/failed ]; then
      echo "pg_dump failed. No backup was made." >&2
      exit 1
    fi
    pg_restore --list /backup/database.dump > /dev/null
    test -s /backup/tables.txt
    echo "Database saved: $(wc -l < /backup/tables.txt) tables"
    ;;
  restore)
    tables=$(psql -qAtX -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")
    if [ "$tables" != 0 ]; then
      echo "Refused: $PGDATABASE already has $tables tables. Restore into an empty database." >&2
      exit 1
    fi
    pg_restore --exit-on-error --no-owner --no-acl --dbname="$PGDATABASE" /backup/database.dump
    psql -qAtX -v ON_ERROR_STOP=1 -c "$fingerprint" > /tmp/restored.txt
    if ! diff /backup/tables.txt /tmp/restored.txt; then
      echo "The restored data does NOT match the backup." >&2
      exit 1
    fi
    echo "Database restored: all $(wc -l < /tmp/restored.txt) tables match the backup"
    ;;
esac
