# MealHrs handover

**Snapshot:** 21 December 2026. Development is paused at the user's request. This document records the current working tree; it does not mark the application production-ready. No application code was changed for this handover.

## Start here

- [Original product brief](mealHrs_Production.md), [product workflows](product.md), and [approved mockup](../mockup/README.md) explain the intended experience. Keep the existing Manrope typography, design tokens, calm visual style, and immediate-order versus pre-order distinction.
- [Implementation status](implementation-status.md) is the most current written feature inventory. Some statements in [architecture](architecture.md), [data and contracts](data-and-contracts.md), and [roadmap](roadmap.md) still describe the older frontend-only phase. Verify current behavior in routes, adapters, and tests before relying on those sections.
- [Engineering rules](../AGENTS.md), [design system](design-system.md), and [engineering standards](engineering.md) govern changes. Do not edit `mockup/` without explicit approval.

## Repository and runtime

| Location | Responsibility |
| --- | --- |
| `apps/web` | Next.js 16 App Router. Customer, vendor, and admin route groups; feature UI; same-origin API proxy routes under `src/app/api`. |
| `apps/api` | Fastify API, authentication, business rules, Drizzle schema, migrations, and tests. |
| `packages/domain` | Domain entities, branded IDs, money and ordering modes. |
| `packages/contracts` | Repository interfaces, results, input schemas and transport contracts. |
| `packages/mocks` | Preview fixtures and repository adapter. |
| `packages/ui` | Shared design tokens. |

`apps/web/src/lib/repositories.ts` chooses the HTTP adapter when `USE_HTTP_API=true` or `NEXT_PUBLIC_USE_HTTP_API=true`; otherwise it uses the mock adapter. Server routes load through that composition point. Interactive live mutations generally use same-origin web proxy routes, which forward the session cookie to the API. Check the actual route before treating a control as saved.

For local development, copy `apps/api/.env.example` to **`apps/api/.env`** and `apps/web/.env.example` to **`apps/web/.env.local`**. Keep `DATABASE_URL` unset for the embedded local PGlite database in `apps/api/.pgdata`; use a managed PostgreSQL URL in production. The API starts on port 4000 by default and runs migrations on startup. Set API `CORS_ORIGIN` to the actual web origin. Start the API with `pnpm --filter @mealhrs/api dev`, then the web app with `pnpm --filter @mealhrs/web dev`. The root `pnpm dev` targets the web app only. See the [README](../README.md) for all commands. **Neither server was listening on ports 3000–3003 or 4000 when this handover was written.**

Do not run `pnpm --filter @mealhrs/api seed` against a database containing wanted records: demo seeding deletes existing records and requires `SEED_DEMO_DATA=1`. Vendor and admin identities are operator-provisioned with `pnpm --filter @mealhrs/api provision:user`; customer registration is available at `/auth`. Do not put credentials in documentation or commit environment files.

## Implemented live paths

- Customer registration, login, logout, database-backed sessions, and server-side role checks for vendor and admin routes.
- Public vendor, dish, immediate-offer, pre-order batch, delivery-eligibility, discovery feed, and search reads.
- Authenticated kitchen follows and saved posts. Discovery likes, comments, and per-comment like/love reactions now use database-backed API routes. Public feed and vendor post records derive their engagement counts from saved rows.
- Immediate-order checkout validates current server prices and eligibility and creates idempotent **pending, unpaid** records. Payment endpoints intentionally return unavailable; unpaid records do not become vendor fulfillment work.
- Approved-vendor immediate dishes, scheduled pre-order batches, photo/carousel post records, and fulfillment configuration have authenticated save paths. Vendor content can reference existing dish photos. Creating a dish does not automatically publish a discovery post.

The principal API handlers are `apps/api/src/auth.ts`, `checkout.ts`, `social.ts`, `vendor-catalog.ts`, `vendor-drops.ts`, `vendor-posts.ts`, `vendor-delivery.ts`, and `server.ts`. Database tables are in `apps/api/src/db/schema.ts`; migrations are in `apps/api/src/db/migrate.ts`. Web API proxies live under `apps/web/src/app/api/`.

## Incomplete or preview-only paths

- **Vendor storefront:** the editor in `apps/web/src/features/vendor/insights/vendor-storefront-view.tsx` updates `storefront-preview-context` locally and says it is a preview. The API dashboard currently assembles several storefront fields from constants. The customer kitchen profile reads public vendor fields and local preview context. A durable storefront mutation and public read path are still needed before the editor can be presented as live. This was the next area being inspected when work paused; no storefront implementation was started in that turn.
- **Vendor operations:** earnings, analytics, team, notifications, and parts of settings remain fixtures or local previews. Do not treat displayed amounts, alerts, or actions as operational records.
- **Super Admin:** role protection exists; most vendor review, moderation, coverage, finance, and audit actions still lack durable authorized mutations. Treat dashboard figures and controls as previews unless a corresponding API path is verified.
- **Customer account and social:** `/v1/account/addresses` currently returns an empty list. Reviews, messaging, notifications, reposting, and in-app sharing remain preview or incomplete. Social comments need moderation and abuse controls before a public release.
- **Media:** there is no binary photo/video upload, transcoding, or video publishing pipeline. Current vendor posts use approved existing image URLs.
- **Pre-orders:** vendor batch management is saved and validated, but customer reservations are disabled in live mode. Atomic capacity holds, order creation, and fulfillment transitions remain to be built.
- **Payment:** explicitly deferred by the user. Do not imply an unpaid order has been paid, accepted, or dispatched. Inventory for unpaid immediate orders is checked but not reserved.
- **Deployment:** production database, secrets, backup/migration procedure, observability, and end-to-end operational verification are outstanding.

## Next work, when authorized

1. Make vendor storefront edits durable and expose saved public fields to the customer kitchen profile; preserve the current design and distinguish draft preview from published data.
2. Replace preview vendor and admin actions with role-scoped API mutations, server-derived records, and audit trails. Prioritize operational safety over adding decorative dashboard data.
3. Complete non-payment customer flows: addresses, reviews with verified-order eligibility, moderation, notifications/messaging decisions, and media upload/publishing.
4. Finish the authoritative pre-order reservation and fulfillment model. Keep payment excluded until separately authorized; do not make unpaid orders actionable as paid orders.
5. Before any release claim, run full `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and relevant `pnpm test:e2e`, then verify real role flows against a disposable database and the approved mockups. Focused passing tests do not establish production readiness.

## Working-tree and verification notes

The worktree contains many modified and untracked files from the ongoing implementation. Preserve them; do not reset, clean, or reseed casually. `api-dev.log` and `web-dev.log` are local untracked logs. No commit, deployment, or release is implied by this handover.

The last recorded focused checks before this document were **25 API tests**, **15 web social/proxy tests**, workspace `pnpm typecheck`, and workspace `pnpm lint`, all passing. They do not cover the full application. No tests were rerun for this documentation-only handover, and no server was started.
