# MealHrs

MealHrs is a food discovery and ordering application for customers, kitchens, and platform operators. It has a Next.js web app and a Fastify API. The approved visual reference is in [`mockup/`](mockup/README.md).

The API provides customer accounts, database-backed sessions, protected routes, server-priced pending orders, authenticated vendor immediate-menu editing, saved pre-order batches, and published photo posts. Many vendor and admin actions still use preview data. Payment and customer pre-order reservations are disabled, so unpaid orders do not enter the vendor fulfillment queue. This is not yet a complete production release.

## Run locally

Requirements: Node.js compatible with Next.js 16 and `pnpm 12.3.4`.

```powershell
pnpm install
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env.local
pnpm --filter @mealhrs/api dev
```

In a second terminal:

```powershell
pnpm --filter @mealhrs/web dev
```

For embedded local database development, leave `DATABASE_URL` unset in `apps/api/.env`. Set `CORS_ORIGIN` to the web origin printed by Next.js. The web app reads `API_URL` and `NEXT_PUBLIC_USE_HTTP_API` from `apps/web/.env.local`. `DATABASE_URL` is mandatory in production. Demo seeding deletes existing database records; run it only against a disposable local database with `SEED_DEMO_DATA=1`.

Open the local URL printed by Next.js. Customer registration is available at `/auth`. Vendor and admin accounts must be provisioned by an operator with `pnpm --filter @mealhrs/api provision:user`; the command requires explicit database and account environment variables documented in `apps/api/src/db/provision-user.ts`.

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:e2e
```

The Playwright runtime configuration uses port `3100`; see `apps/web/playwright.runtime.config.ts` before running E2E checks alongside another local service.

## Documentation

- [Product and workflows](docs/product.md)
- [Architecture and project structure](docs/architecture.md)
- [Design system](docs/design-system.md)
- [Data, contracts, and business rules](docs/data-and-contracts.md)
- [Engineering standards](docs/engineering.md)
- [Implementation status and limitations](docs/implementation-status.md)
- [Development roadmap](docs/roadmap.md)

See [implementation status](docs/implementation-status.md) for the live and preview boundaries. Some other design and architecture documents still describe the earlier frontend preview; check the current API routes and tests for exact behavior.
