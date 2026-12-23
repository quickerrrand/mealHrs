# Validation plan

> Status reflects the audit-fixes branch; verify against code. Test counts are not recorded here; read them from the latest CI run.

## How to validate

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm test:e2e
```

CI (`.github/workflows/ci.yml`) runs the same checks and an E2E job against a production web build talking to the API (PGlite, `PAYMENTS_MODE=simulator`, `AUTH_DEV_CODES=1`).

## Packages

| Package | Role | Tests |
| --- | --- | --- |
| `apps/web` | Next.js 16 UI | Vitest + Playwright (Pixel 7, Desktop Chrome) |
| `apps/api` | Fastify API, Postgres/PGlite | Vitest against in-memory PGlite |
| `packages/domain`, `contracts`, `mocks`, `ui` | Shared types, contracts, fixtures, tokens | Vitest |

## Route-to-endpoint map (HTTP mode)

Routes not listed, and any action marked "Not built" in [implementation status](docs/implementation-status.md), have no backing endpoint.

| Web route | API |
| --- | --- |
| `/`, `/discover`, search | `GET /v1/discovery/feed`, `GET /v1/discovery/search` |
| `/k/[vendorSlug]`, `/dishes/[dishId]`, `/drops/[dropId]` | `GET /v1/catalog/...` |
| `/auth` | `POST /v1/auth/otp/request`, `POST /v1/auth/otp/verify`, `POST /v1/auth/logout`, `GET /v1/auth/me` |
| `/cart`, `/checkout` | `POST /v1/checkout/quote`, `POST /v1/orders/checkout` |
| `/checkout/payment-result` | `GET /v1/payments/:reference/status` (simulator: `POST /v1/payments/simulator/:reference/complete`) |
| `/orders`, `/orders/[id]` | `GET /v1/orders`, `GET /v1/orders/:id` |
| `/profile/addresses` | `GET /v1/account/addresses` (read only) |
| `/vendor/orders` | `GET /v1/vendor/orders`, `POST /v1/vendor/orders/:id/transition` |
| `/admin` | `GET /v1/admin/dashboard` |
| `/admin/orders` | `POST /v1/admin/orders/:id/refund` |
| `/admin/settings` | `GET /v1/platform/status`, `POST /v1/admin/killswitch` |
| — (Paystack) | `POST /v1/payments/paystack/webhook` |

## Security checks to keep green

- Webhook: HMAC-SHA512 over the raw body with `PAYSTACK_SECRET_KEY`, timing-safe compare, no fallback secret; amount and currency must equal the order; duplicate event IDs are no-ops.
- Unknown payment references return 404, never success.
- Every vendor/admin route returns 401 without a session and 403 for the wrong role.
- Production boot refuses `PAYMENTS_MODE=simulator`, `AUTH_DEV_CODES=1`, and a missing `DATABASE_URL` or Paystack secret.
- Payouts and restricted goods return `feature_disabled` while their flags are off.
- No secrets in the repo: `.env*` files are ignored; templates hold placeholders only. Rotate any key that was ever committed (see `docs/audit/AUDIT.md`).
