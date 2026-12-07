#!/bin/bash
# Yerel Postgres 17 üzerinde: Supabase taslağı + tüm migration'lar + özellik testleri.
# Kullanım: PGHOST=... PGPORT=... PGUSER=postgres supabase/tests/run.sh [veritabani_adi]
set -e
DIR=$(cd "$(dirname "$0")" && pwd); DB=${1:-rango_test}
psql -qc "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "CREATE DATABASE $DB" postgres >/dev/null
if psql -At -c "SELECT 1 FROM pg_roles WHERE rolname='anon'" postgres | grep -q 1; then
  sed -n '/^CREATE SCHEMA extensions/,$p' "$DIR/00_supabase_stub.sql" | psql -q -v ON_ERROR_STOP=1 -d $DB >/dev/null
else
  psql -q -v ON_ERROR_STOP=1 -d $DB -f "$DIR/00_supabase_stub.sql" >/dev/null
fi
for f in $(ls "$DIR"/../migrations/*.sql | sort); do psql -q -v ON_ERROR_STOP=1 -1 -d $DB -f "$f" >/dev/null 2>&1 || { echo "FAILED: $f"; exit 1; }; done
psql -v ON_ERROR_STOP=1 -At -d $DB -f "$DIR/10_features_test.sql" 2>&1 | grep -E "ok:|FAILED|ERROR|===|GEÇTİ" | sed 's/^psql:[^ ]* NOTICE:  //'
