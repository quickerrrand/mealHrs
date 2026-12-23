#!/usr/bin/env bash
# Restore a custom-format dump made by backup.sh into TARGET_DATABASE_URL (OPS-2).
# Usage: TARGET_DATABASE_URL=postgres://... scripts/db/restore.sh path/to.dump
# Refuses a target that already has tables unless CONFIRM_RESTORE=1 (then objects are dropped and replaced).
# Restore into a NEW database first, verify, then repoint the app; never restore over production in place.
set -euo pipefail
dump="${1:?usage: restore.sh path/to.dump}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL is required}"
bin="${PG_BIN:+$PG_BIN/}"
[ -f "$dump" ] || { echo "no such dump: $dump" >&2; exit 1; }
tables=$("${bin}psql" -At "$TARGET_DATABASE_URL" -c "select count(*) from information_schema.tables where table_schema = 'public'")
clean=()
if [ "$tables" != "0" ]; then
  [ "${CONFIRM_RESTORE:-}" = "1" ] || { echo "target has $tables tables; set CONFIRM_RESTORE=1 to replace them" >&2; exit 1; }
  clean=(--clean --if-exists)
fi
start=$(date +%s.%N)
"${bin}pg_restore" "${clean[@]}" --no-owner --no-acl --exit-on-error --single-transaction --dbname="$TARGET_DATABASE_URL" "$dump"
end=$(date +%s.%N)
printf 'restore ok: %s -> target (%.2fs)\n' "$dump" "$(awk "BEGIN{print $end - $start}")"
