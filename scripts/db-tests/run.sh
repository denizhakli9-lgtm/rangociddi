#!/usr/bin/env bash
# SQL tests for the database migrations, on a throwaway local PostgreSQL 16 database.
#
#   scripts/db-tests/run.sh                    # rebuild DB, run every test_*.sql
#   scripts/db-tests/run.sh test_scenario2_rango_paid_in_salon.sql   # only some tests
#   DB=rango_test2 scripts/db-tests/run.sh     # another database name (default rango_test)
#
# Steps: (1) start the local cluster if needed (PGDATA /tmp/rango-pgdata, socket /tmp/rango-pg, port 54329,
# user postgres); (2) drop and create database $DB; (3) apply supabase-stubs.sql (auth/storage/cron stand-ins,
# Supabase roles and default privileges); (4) apply every supabase/migrations/*.sql in order with ON_ERROR_STOP,
# with legacy_seed.sql applied just before the first migration >= $LEGACY_BEFORE (pre-existing data for the
# backfill test); (5) apply helpers.sql (schema dbt) and run each test_*.sql, reporting PASS/FAIL per file.
# Every test runs inside one transaction that ends with ROLLBACK, so tests do not see each other's data.
#
# It never connects to a Supabase project, and it refuses the database `rango` (used by the UI preview harness).
set -uo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$DIR/../.." && pwd)"
DB="${DB:-rango_test}"
LEGACY_BEFORE="${LEGACY_BEFORE:-20261129120000}"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
PGDATA="${PGDATA:-/tmp/rango-pgdata}"
export PGHOST="${PGHOST:-/tmp/rango-pg}" PGPORT="${PGPORT:-54329}" PGUSER="${PGUSER:-postgres}"

case "$DB" in
  rango|postgres|template0|template1) echo "Refusing to use database '$DB' (pick a throwaway name, e.g. rango_test)."; exit 2 ;;
esac
if ! [[ "$DB" =~ ^[a-z_][a-z0-9_]*$ ]]; then echo "Invalid database name '$DB'."; exit 2; fi

as_pg() { if [ "$(id -un)" = postgres ]; then sh -c "$1"; else su postgres -c "$1"; fi; }

# 1. Cluster ------------------------------------------------------------------------------------------------
mkdir -p "$PGHOST" && { [ "$(id -u)" -ne 0 ] || chown postgres:postgres "$PGHOST"; }
if [ ! -d "$PGDATA" ]; then
  mkdir -p "$PGDATA" && { [ "$(id -u)" -ne 0 ] || chown postgres:postgres "$PGDATA"; }
  as_pg "$PGBIN/initdb -D '$PGDATA' -U postgres --auth=trust >/dev/null"
fi
if ! as_pg "$PGBIN/pg_ctl -D '$PGDATA' status" >/dev/null 2>&1; then
  as_pg "$PGBIN/pg_ctl -D '$PGDATA' -o '-k $PGHOST -p $PGPORT -c listen_addresses=' -l $PGHOST/pg.log start" >/dev/null
  for _ in 1 2 3 4 5 6 7 8 9 10; do psql -X -q -d postgres -c 'SELECT 1' >/dev/null 2>&1 && break; sleep 0.5; done
fi

PSQL=(psql -X -q -v ON_ERROR_STOP=1 -d "$DB")

apply() { # file label
  local out
  if ! out=$("${PSQL[@]}" -f "$1" 2>&1); then
    echo "SETUP FAILED: $2"; echo "$out" | grep -v '^NOTICE\|^DETAIL\|^HINT' | tail -25; exit 1
  fi
}

# 2-3. Database + stubs -------------------------------------------------------------------------------------
psql -X -q -d postgres -c "DROP DATABASE IF EXISTS \"$DB\" WITH (FORCE)" -c "CREATE DATABASE \"$DB\"" || exit 1
apply "$DIR/supabase-stubs.sql" "supabase-stubs.sql"

# 4. Migrations (+ legacy data seeded before the new migrations) ------------------------------------------
legacy_done=0
count=0
for f in "$REPO"/supabase/migrations/*.sql; do
  name="$(basename "$f")"
  if [ "$legacy_done" -eq 0 ] && [ -f "$DIR/legacy_seed.sql" ] && ! [[ "${name:0:14}" < "$LEGACY_BEFORE" ]]; then
    apply "$DIR/legacy_seed.sql" "legacy_seed.sql"; legacy_done=1
  fi
  apply "$f" "$name"; count=$((count + 1))
done
if [ "$legacy_done" -eq 0 ] && [ -f "$DIR/legacy_seed.sql" ]; then echo "SETUP FAILED: no migration >= $LEGACY_BEFORE to seed legacy data before"; exit 1; fi
apply "$DIR/helpers.sql" "helpers.sql"
echo "Database $DB: $count migrations applied (legacy seed before $LEGACY_BEFORE)."

# 5. Tests --------------------------------------------------------------------------------------------------
if [ "$#" -gt 0 ]; then
  tests=(); for t in "$@"; do tests+=("$DIR/$(basename "$t")"); done
else
  tests=("$DIR"/test_*.sql)
fi
pass=0; fail=0
for t in "${tests[@]}"; do
  name="$(basename "$t")"
  start=$(date +%s.%N)
  if out=$("${PSQL[@]}" -o /dev/null -f "$t" 2>&1); then
    printf 'PASS  %-48s %5.1fs\n' "$name" "$(echo "$(date +%s.%N) - $start" | bc)"; pass=$((pass + 1))
  else
    printf 'FAIL  %s\n' "$name"; echo "$out" | grep -v '^NOTICE\|^DETAIL\|^HINT' | tail -15 | sed 's/^/      /'; fail=$((fail + 1))
  fi
done
echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
