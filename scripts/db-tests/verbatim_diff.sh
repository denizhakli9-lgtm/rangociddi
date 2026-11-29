#!/usr/bin/env bash
# Shows that each redefined function in 20261129120000_business_appointments_and_customers.sql is a verbatim copy
# of its final earlier definition with only the stated change: prints `diff` of the two bodies per function.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
M="$REPO/supabase/migrations"
NEW="$M/20261129120000_business_appointments_and_customers.sql"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# Body of `CREATE OR REPLACE FUNCTION <name>(` up to and including the first line that is exactly '$$;'.
extract() { awk -v name="$2" '
  index($0, "CREATE OR REPLACE FUNCTION " name "(") == 1 { on = 1 }
  on { print }
  on && $0 == "$$;" { exit }' "$1"; }

check() { # function old-file
  extract "$M/$2" "$1" > "$TMP/old.sql"
  extract "$NEW" "$1" > "$TMP/new.sql"
  [ -s "$TMP/old.sql" ] && [ -s "$TMP/new.sql" ] || { echo "!! $1: body not found"; exit 1; }
  echo "=== $1  (from $2, $(wc -l < "$TMP/old.sql") lines)"
  diff "$TMP/old.sql" "$TMP/new.sql" || true
}

check private.get_available_slots         20261114200000_rango_security_hardening.sql
check private.business_update_appointment 20261124150000_appointment_decline_and_messages.sql
check private.admin_stats                 20261120111919_paytr_review_fixes.sql
check private.field_agent_businesses      20261124180000_field_agents_review_fixes.sql
check private.account_open_obligations    20261127150000_support_ai_consent_and_deletion_requests.sql
