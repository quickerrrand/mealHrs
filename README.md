# MealHrs

MealHrs is a food discovery and ordering marketplace for independent kitchens in Nigeria. Customers find food through Reels, browse dishes and Meal Drops (pre-orders), and check out. Vendors and admins have separate dashboards.

> Status reflects the audit-fixes branch; verify against code. See [implementation status](docs/implementation-status.md) for what is built, switched off, or not built.

## What is in the repo

| Path | What it is |
| --- | --- |
| `apps/web` | Next.js 16 app (customer, vendor, admin). Runs in **mock mode** (fixtures) or **HTTP mode** (server-side calls to `apps/api`). |
| `apps/api` | Fastify 5 REST API. PostgreSQL in production; embedded PGlite (`apps/api/.pgdata/`) when no `DATABASE_URL` is set in development. |
| `packages/domain` | Business entity types. |
| `packages/contracts` | Repository interfaces, request/response shapes, Zod schemas. |
| `packages/mocks` | Fixtures and the mock repository adapter. |
| `packages/ui` | Design tokens. |
| `mockup/` | Approved static design reference. Protected: do not edit. |

**Mock mode is a preview.** Nothing it shows is saved, charged, or authorised. Only HTTP mode against the API does real work, and payments only move money when `PAYMENTS_MODE=paystack`.

## Run locally

Requires Node 22 and pnpm 12.3.4 (`corepack enable`).

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local

pnpm dev:api                         # API on :4000 (PGlite if DATABASE_URL is unset)
pnpm --filter @mealhrs/api seed      # demo data (development only)
pnpm dev                             # web on :3000
```

Set `NEXT_PUBLIC_USE_HTTP_API=true` in `apps/web/.env.local` to use the API; leave it `false` for fixtures only. In development use `PAYMENTS_MODE=simulator` and `AUTH_DEV_CODES=1` so you can sign in and pay without SMS or Paystack.

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:e2e     # Playwright on port 3100
```

Root scripts run each package with `pnpm -r` (Turborepo could not spawn tasks in some environments; see [decisions](docs/decisions.md)). CI runs the same commands plus an E2E job against a production build: `.github/workflows/ci.yml`.

## Deploy

`apps/api/Dockerfile` and `apps/web/Dockerfile` build from the repo root:

```bash
docker build -f apps/api/Dockerfile -t mealhrs-api .
docker build -f apps/web/Dockerfile -t mealhrs-web .
```

Production needs `DATABASE_URL`, `WEB_ORIGIN`, `PAYMENTS_MODE=paystack` with `PAYSTACK_SECRET_KEY`, and a real `SMS_PROVIDER` for the API, and `NEXT_PUBLIC_USE_HTTP_API=true` plus `API_URL` for the web app. The API refuses to boot with unsafe settings.

## Documentation

- [Implementation status](docs/implementation-status.md): what is real and what is not
- [Architecture](docs/architecture.md)
- [Data, contracts, and business rules](docs/data-and-contracts.md)
- [Decisions](docs/decisions.md)
- [Product and workflows](docs/product.md)
- [Design system](docs/design-system.md)
- [Engineering standards](docs/engineering.md)
- [Roadmap](docs/roadmap.md)
- [Validation plan](validation-plan.md)
- [Target product spec](docs/mealHrs_Production.md) (not current state)
