# Restore drill (OPS-2)

A backup only counts once it has been restored. Repeat this drill before go-live, after any schema-heavy release, and at least quarterly; add a row to the log each time.

## Procedure

1. Back up: `DATABASE_URL=… scripts/db/backup.sh backups/<name>.dump` (pg_dump custom format, compression 6, no owners/ACLs; it re-reads the archive's table of contents before reporting success).
2. Create an empty target database (never the live one).
3. Restore: `TARGET_DATABASE_URL=… scripts/db/restore.sh backups/<name>.dump` (single transaction, stops on the first error; refuses a non-empty target unless `CONFIRM_RESTORE=1`).
4. Verify: compare row counts and checksums between source and target (query below), then run `node dist/migrate-cli.js` against the target (expect "No pending migrations") and boot the API on it (`/v1/health/ready` → `ready`).

Set `PG_BIN` to a client directory matching the server's major version if the default `pg_dump` is older.

Fingerprint query used in the drill:

```sql
SELECT 'tables', count(*)::text FROM information_schema.tables WHERE table_schema = 'public'
UNION ALL SELECT 'schema_migrations', count(*)::text FROM schema_migrations
UNION ALL SELECT 'orders', count(*)::text FROM orders
UNION ALL SELECT 'order_items', count(*)::text FROM order_items
UNION ALL SELECT 'orders.sum(total_kobo)', sum(total_kobo)::text FROM orders
UNION ALL SELECT 'orders.md5(ids)', md5(string_agg(id, ',' ORDER BY id)) FROM orders
UNION ALL SELECT 'order_items.md5', md5(string_agg(id || ':' || order_id, ',' ORDER BY id)) FROM order_items;
```

## Drill log

### 2026-12-22 — local PostgreSQL 16.16, pre-staging

Environment: PostgreSQL 16.16 (Ubuntu build) on one local VM, client and server on the same host (port 5433, trust auth). Source database seeded with `src/db/seed.ts` (12 migrations applied: 0000–0004, 0010–0013 and the in-progress 0020–0022), then padded with synthetic volume: the seeded orders and their items cloned 50,000 times each (orders keep every CHECK and foreign key). This is not production data and local disk is faster than a managed instance over the network, so treat the timings as a lower bound.

| Step | Result |
| --- | --- |
| Source size | 98 MB on disk; 30 tables; 100,002 orders; 100,002 order_items; 5 users; 6 vendors; 6 dishes; 3 meal_drops |
| `backup.sh` | OK — 1,512,654-byte dump in **0.55 s** |
| `restore.sh` into an empty database | OK — **1.59 s** |
| Fingerprints (counts, `sum(total_kobo)` = 82,001,640,000, md5 of all order and item ids) | **Identical** in source and target |
| `restore.sh` into the now non-empty target without confirmation | Refused: "target has 30 tables; set CONFIRM_RESTORE=1 to replace them" (exit 1) |
| `CONFIRM_RESTORE=1 restore.sh` (drop and replace) | OK — 1.88 s; fingerprints identical again |
| `node dist/migrate-cli.js` on the restored database | "No pending migrations." (0.40 s) |
| `node dist/main.js` on the restored database | `/v1/health/ready` → `{"status":"ready"}`, `/v1/discovery/feed` → 200; stopped cleanly with SIGTERM |

Not covered yet: point-in-time recovery and snapshot restore on the managed provider (needs OPS-1); restore time at production volume; restoring to a different major version.
