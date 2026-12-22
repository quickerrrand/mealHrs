#!/usr/bin/env bash
# Logical backup of the MealHrs database in pg_dump custom format (OPS-2).
# Usage: DATABASE_URL=postgres://... scripts/db/backup.sh [output.dump]
# Managed Postgres snapshots/PITR remain the primary backup; this is the portable copy and drill input.
# PG_BIN may point at a client directory matching the server major (e.g. /usr/lib/postgresql/16/bin).
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
bin="${PG_BIN:+$PG_BIN/}"
out="${1:-backups/mealhrs-$(date -u +%Y%m%dT%H%M%SZ).dump}"
mkdir -p "$(dirname "$out")"
start=$(date +%s.%N)
"${bin}pg_dump" --format=custom --compress=6 --no-owner --no-acl --file="$out" "$DATABASE_URL"
end=$(date +%s.%N)
"${bin}pg_restore" --list "$out" > /dev/null # fails if the archive is unreadable
printf 'backup ok: %s (%s bytes, %.2fs)\n' "$out" "$(stat -c %s "$out")" "$(awk "BEGIN{print $end - $start}")"
