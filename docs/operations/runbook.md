# Operations runbook

Commands assume the API image (`apps/api/Dockerfile`), whose working directory is `apps/api` and which runs plain Node on the emitted `dist/`. Locally, use the matching `pnpm --filter @mealhrs/api …` scripts. Admin actions go through the API with an admin session (phones in `ADMIN_PHONES`); every one is audit-logged with the actor.

## Processes

| Process | Command (image) | Local | Notes |
| --- | --- | --- | --- |
| API | `node dist/main.js` (default CMD) | `pnpm --filter @mealhrs/api dev` | Also applies pending migrations at boot (idempotent, advisory-locked). Drains requests on SIGTERM. |
| Worker | `node dist/worker.js` | `pnpm --filter @mealhrs/api worker` | Outbox (refund execution, notifications), pending-checkout expiry, daily reconciliation. Run exactly one per environment. |
| Migrator | `node dist/migrate-cli.js` | `pnpm --filter @mealhrs/api migrate` | Release step; exits non-zero on failure. |
| Web | `node_modules/.bin/next start` | `pnpm dev` | Needs `API_URL` at runtime; `NEXT_PUBLIC_USE_HTTP_API=true` at build. |

Health: `GET /v1/health/live` (process up) and `GET /v1/health/ready` (database reachable). Point the load balancer at `ready`.

## Deploy

1. CI is green on the commit.
2. GitHub → Actions → **Deploy** → choose `staging` or `production` (`.github/workflows/deploy.yml`).
3. The workflow builds and pushes `ghcr.io/<repo>-api:<sha>` and `-web:<sha>`, runs `node dist/migrate-cli.js` from the new API image against the environment's database, then calls the environment's `DEPLOY_HOOK_URL` and polls `API_BASE_URL/v1/health/ready`.
4. Watch Sentry and logs for 15 minutes. Place a test order on staging (simulator or Paystack test keys; the simulator's buttons on a production web build need `PAYMENT_SIMULATOR_UI=1` on the web server).

Environment secrets (GitHub environment, then the host): `DATABASE_URL`, `DATA_ENCRYPTION_KEY`, `PAYSTACK_SECRET_KEY`, `TERMII_API_KEY`, `SENTRY_DSN`, `DEPLOY_HOOK_URL`. Variables: `CORS_ORIGINS`, `DATABASE_SSL`, `API_BASE_URL`. See `apps/api/src/env.ts` for the full list and production rules; the API refuses to boot on an invalid production config.

Rollback: redeploy the previous image tag. Migrations are forward-only, so a rollback must be compatible with the newer schema; write migrations additively (add, backfill, then remove in a later release). If a migration itself is wrong, restore (below) rather than hand-editing.

## Migrations

- Files: `apps/api/src/db/migrations/NNNN_name.sql`, applied in order, each in a transaction, recorded in `schema_migrations`. Never edit an applied file; add a new one.
- Take a backup before any migration that rewrites or drops data.
- Check what is applied: `SELECT name, applied_at FROM schema_migrations ORDER BY name;`

## Worker

- Exactly one worker per environment. It is safe to restart at any time; jobs are idempotent and resume from the database.
- Backlog check: `SELECT kind, status, count(*), min(available_at) FROM outbox WHERE status <> 'done' GROUP BY 1, 2;` Rows stuck in `failed` or with high `attempts` need a look at `last_error`.
- Job failures are reported to Sentry (when `SENTRY_DSN` is set) and logged.

## Errors and logs

- Sentry: set `SENTRY_DSN` on the API and worker. 5xx responses and worker job failures are reported; request bodies, headers, cookies, users and breadcrumbs are stripped and phone numbers, emails and bearer tokens in messages are masked before sending (`apps/api/src/observability.ts`). The web app has no Sentry dependency yet; its server errors appear in the host's logs.
- Logs are JSON (pino). Authorization, cookies, the Paystack signature, phones, emails, addresses and OTP codes are redacted (`REDACT_PATHS` in `apps/api/src/server.ts`, tested in `observability.test.ts`). Log retention: OPS-8.

## Kill switch (freeze checkout)

- Freeze: `POST /v1/admin/killswitch {"enabled": true, "reason": "…"}`. New checkouts get `503 platform_frozen`; browsing, order tracking, webhooks and refunds keep working.
- Unfreeze: same call with `"enabled": false`. State: `GET /v1/platform/status`.
- Use it for payment-provider incidents, pricing bugs, or anything that could take money wrongly.

## Refunds

- Admin: `POST /v1/admin/orders/:id/refund {"amountKobo"?: int, "reason": "…", "idempotencyKey": "<uuid>"}` → 202. Omit `amountKobo` for a full refund. Re-sending the same key is safe.
- The worker submits it to Paystack (before resubmitting, it adopts an existing Paystack refund for the transaction instead of creating a duplicate) and Paystack's `refund.processed`/`refund.failed` webhook finishes it.
- Stuck refund: check `refunds` and the `refund.execute` outbox row's `last_error`; compare with the Paystack dashboard before retrying anything by hand.

## Reconciliation

- The worker reconciles the previous day daily and stores the result in `reconciliation_runs`; mismatches are logged and reported.
- On a mismatch: compare the listed references with the Paystack dashboard. A payment Paystack shows as successful but the order shows pending can be repaired by `GET /v1/payments/:reference/status` (server-side verify and the normal idempotent `markPaid`). Never edit `ledger_entries` (append-only); corrections are new entries.

## Backup and restore

- Primary: the managed Postgres provider's automated backups and point-in-time recovery (OPS-1/OPS-2; confirm retention ≥ 7 days).
- Portable copy: `DATABASE_URL=… scripts/db/backup.sh` (custom format). Store it encrypted, off the database host.
- Restore: create a new database, `TARGET_DATABASE_URL=… scripts/db/restore.sh <dump>`, verify (see `restore-drill.md`), freeze checkout, repoint `DATABASE_URL`, restart API and worker, unfreeze. Do not restore over the live database in place.
- Drill record and procedure: `docs/operations/restore-drill.md`.

## Rotate keys

| Secret | How | Impact |
| --- | --- | --- |
| `PAYSTACK_SECRET_KEY` | Regenerate in Paystack, update the secret, restart API and worker. | Webhooks signed with the old key fail between Paystack's switch and the restart; Paystack retries, and the status endpoint verifies server-side meanwhile. Run `scripts/smoke/paystack.ts` on staging with the test key. |
| `TERMII_API_KEY` | Regenerate in Termii, update, restart API. | OTP sends fail until restart. Check with `scripts/smoke/termii.ts`. |
| `DATABASE_URL` password | Create the new password/user, update, restart API and worker, then revoke the old. | None if done in that order. |
| `DATA_ENCRYPTION_KEY` | **Not rotatable yet**: stored bank details have no key version, so changing the key makes them unreadable. Needs a re-encryption job before first rotation. | — |
| Sessions | `DELETE FROM sessions WHERE user_id = '…'` (one user) or `TRUNCATE sessions` (everyone signs in again). | Users are signed out. |

## Provider smoke tests

`PAYSTACK_SECRET_KEY=sk_test_… node scripts/smoke/paystack.ts` (refuses live keys; initializes and verifies a ₦100 test transaction) and `TERMII_API_KEY=… node scripts/smoke/termii.ts` (balance only, sends nothing). Both print `SKIP` and exit 0 without keys.
