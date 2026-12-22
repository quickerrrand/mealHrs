# Checkout load test (Q-2)

`scripts/load/checkout.ts` (Node built-ins only; run with `node`, Node ≥ 22.18):

1. Signs in `CUSTOMERS` synthetic customers with dev OTP codes, each from its own `X-Forwarded-For` address.
2. All at once, every customer quotes and checks out the same Meal Drop (`MEAL_DROP_ID`, default `drop-amaka-sunday`), sending each checkout **twice concurrently with the same idempotency key**.
3. Pays every order with two concurrent simulator completions and, when `WEBHOOK_SECRET` is set, two identically signed `charge.success` webhooks.
4. Fails on: any 5xx; more portions placed than were left; `reserved` drifting from what was placed; one idempotency key producing two orders, or the duplicate request being refused while the other succeeds; an order not `paid` afterwards; and, with `DATABASE_URL` + `psql`, any order without exactly one `payment_succeeded` event, one ledger transaction (balanced) and one `order.paid` outbox row.

## How to run

```bash
# API on real Postgres, simulator payments, dev OTP codes, per-customer rate-limit buckets:
DATABASE_URL=postgres://… NODE_ENV=development ALLOW_DESTRUCTIVE_SEED=1 pnpm --filter @mealhrs/api seed
pnpm --filter @mealhrs/api build
cd apps/api && DATABASE_URL=postgres://… NODE_ENV=development PORT=4000 TRUST_PROXY=1 PAYMENTS_MODE=simulator \
  PAYSTACK_SECRET_KEY=sk_test_load SMS_PROVIDER=none AUTH_DEV_CODES=1 LOG_LEVEL=warn node dist/main.js

API_URL=http://127.0.0.1:4000 CUSTOMERS=60 WEBHOOK_SECRET=sk_test_load DATABASE_URL=postgres://… node scripts/load/checkout.ts
```

`TRUST_PROXY=1` is only for the test (the auth routes allow 10 requests/minute per IP). Never run this against production.

## Results

### 2026-12-22 — dry run (ops), not the Q-2 sign-off run

Local PostgreSQL 16.16, API from `dist/` (single process), 60 customers × 1 portion against a drop with 12 portions left. API agents were still changing the code, so the lead re-runs this after they finish and records the sign-off run below.

| Check | Run 1 | Run 2 (drop reopened with 12 more portions) |
| --- | --- | --- |
| Orders placed / refused | 12 / 48 | 12 / 48 |
| Oversell | none (40/40 reserved) | none (52/52 reserved) |
| 5xx responses | 0 | 0 |
| Exactly-once in DB (paid event, ledger txn balanced, outbox row) | 0 violations | 0 violations |
| Duplicate checkout with the same key refused while the other succeeded | not checked yet | **4 of 12 winners** |
| checkout p50 / p95 | 587 / 733 ms | 292 / 367 ms |

**Finding (money agent):** when two requests with the same idempotency key race, the one that loses the reservation returns `409 checkout_issues` ("This Meal Drop just sold out") instead of the order the other request created. A client retrying after a network timeout would be told "sold out" for an order that exists and can be paid. Expected per contract: same key + same user → the same order (200).
