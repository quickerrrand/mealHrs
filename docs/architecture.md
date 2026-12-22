# Architecture

> Status reflects the audit-fixes branch; verify against code.

## Monorepo

pnpm workspaces. Root scripts run each package with `pnpm -r`.

```text
apps/web/              Next.js 16 App Router (customer, vendor, admin)
apps/api/              Fastify 5 REST API, Drizzle ORM, SQL migrations
packages/domain/       Branded IDs and business entity types
packages/contracts/    Repository interfaces, API shapes, Zod schemas
packages/mocks/        Fixtures and the mock repository adapter
packages/ui/           Design tokens
mockup/                Approved static design reference (protected)
```

## Data flow

```text
Route / layout (server) → AppRepositories (packages/contracts)
                            ├─ mock adapter  → packages/mocks fixtures      (NEXT_PUBLIC_USE_HTTP_API != "true")
                            └─ HTTP adapter  → API_URL → apps/api → Postgres (NEXT_PUBLIC_USE_HTTP_API == "true")
```

- `apps/web/src/lib/repositories.ts` is the only place that picks the adapter.
- The browser never calls the API. Server components and server actions call it with the session token as `Authorization: Bearer`.
- Production web builds refuse to start in mock mode.

## Web

- Route groups `(customer)`, `(vendor)`, `(admin)` compose feature modules in `src/features/<feature>`.
- Sign-in sets an httpOnly `mh_session` cookie on the web origin; browser JS cannot read the token.
- `src/proxy.ts` redirects signed-out users away from vendor, admin, checkout, orders, and profile routes. This is UX only; the API is the authority.
- Zustand keeps the cart in the browser. Prices shown at checkout come from the server quote.

## API

- Fastify with one module per area in `apps/api/src/routes/`, business logic in `apps/api/src/services/`.
- Env validated with zod at boot (`apps/api/src/env.ts`); production refuses unsafe settings (simulator payments, dev OTP codes, missing secrets).
- Database: PostgreSQL via `DATABASE_URL`; PGlite (embedded, on disk in `.pgdata/`, in memory for tests) when unset outside production.
- Migrations: plain SQL files in `apps/api/src/db/migrations/`, applied in order by `apps/api/src/db/migrate.ts` and recorded in `schema_migrations`.
- Auth: phone OTP → server session (sha256 of the token stored). `requireUser(...roles)` guards routes.
- Money: integer kobo with currency in the DB and API; converted to naira only for display.
- Errors: `{ "error": { "code", "message", "issues"? } }`.

## Decisions

See [decisions.md](decisions.md).
