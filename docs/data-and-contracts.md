# Data, contracts, and business rules

> Status reflects the audit-fixes branch; verify against code.

## Domain model

`packages/domain` holds branded IDs and entity types: Vendor, Dish, MenuOffer, SocialPost, MealDrop, Cart, Order, CustomerProfile/Address, and dashboard snapshots. Domain `Money` is whole naira for display; the API and database store integer **kobo** plus a currency and convert only at the response edge.

Orders keep three separate states (`packages/domain/src/commerce.ts`):

```text
payment:     pending | paid | failed | refund_pending | refunded
order:       pending_vendor | confirmed | preparing | ready | cancelled | timed_out
fulfillment: scheduled | preparing | ready_for_dispatch | out_for_delivery | delivered | delivery_failed
```

New orders start `pending` / `pending_vendor` / `scheduled`.

## Contracts

`AppRepositories` (`packages/contracts`) groups discovery, catalog, delivery, commerce, auth, account, vendor, and admin interfaces. Reads return `Promise<Result<T>>`. Two adapters implement it: the mock adapter (`packages/mocks`) and the HTTP adapter (`apps/web/src/lib/http-repositories.ts`). Feature UI never imports either directly.

## Key API rules

| Rule | Where enforced |
| --- | --- |
| Prices, fees, totals | Server quote (`POST /v1/checkout/quote`), recomputed at checkout. Client values ignored. |
| Delivery eligibility, Meal Drop cutoff/capacity, vendor paused, sold out | Quote `issues`; checkout allowed only when `issues` is empty (`409 checkout_issues` otherwise). |
| One vendor and one ordering mode per cart | Client cart and server quote (`wrong_vendor`). |
| Identity and email for payment | From the session, never the request body. |
| Payment success | Paystack webhook (HMAC-SHA512, amount and currency must match) or server-side verify; duplicates are no-ops. |
| Order transitions | Server state machine; illegal transitions return `409 conflict`. |
| Refunds | Idempotency key; ledger row in the same transaction. |
| Platform freeze | `platform_flags`; checkout returns `503 platform_frozen`. |
| Payouts, restricted goods | Feature flags, off by default (`403 feature_disabled`). |

Error codes and HTTP status are listed in `packages/contracts`.

## Mock data

`packages/mocks` implements every repository with fixtures for previews and tests. It is not a backend: actions do not persist and nothing is authorised. The API seed (`pnpm --filter @mealhrs/api seed`) loads comparable demo data into the database for development only.
