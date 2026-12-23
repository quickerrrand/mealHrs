# MealHrs handover

This page points to where things are. It does not mark the application production-ready: the [go-live checklist](operations/go-live-checklist.md) lists what is still open.

## Start here

- [Original product brief](mealHrs_Production.md), [product workflows](product.md) and the [approved mockup](../mockup/README.md) describe the intended experience. Keep Manrope, the design tokens, and the distinction between immediate orders, Meal Drops (pre-orders), delivery eligibility, dishes/offers and posts.
- [Implementation status](implementation-status.md), the [go-live checklist](operations/go-live-checklist.md) and the [runbook](operations/runbook.md) are the current references.
- [Engineering rules](../AGENTS.md), [design system](design-system.md) and [engineering standards](engineering.md) govern changes. Do not edit `mockup/` without explicit approval.

## Repository and runtime

| Location | Responsibility |
| --- | --- |
| `apps/web` | Next.js 16 App Router: customer, vendor and admin route groups, feature UI, server actions (`features/*/actions.ts`). There are no Next `/api` proxy routes. |
| `apps/api` | Fastify API: phone-OTP sessions (`mh_session` cookie), business rules, routes in `src/routes`, Drizzle schema in `src/db/schema`, numbered SQL migrations in `src/db/migrations`. |
| `packages/domain` | Domain entities, branded IDs, money and ordering modes. |
| `packages/contracts` | Repository interfaces, results, zod input/read schemas. |
| `packages/mocks` | Preview fixtures and the mock repository adapter. |
| `packages/ui` | Shared design tokens. |

`apps/web/src/lib/repositories.ts` uses the HTTP adapter when `NEXT_PUBLIC_USE_HTTP_API=true`; otherwise the mock adapter, whose writes fail with "Nothing was saved". Server actions re-check the session role, validate input and call the typed repository; the API is authoritative for prices, permissions and ownership.

Run locally as described in the [README](../README.md). Demo seeding (`pnpm --filter @mealhrs/api seed`) deletes existing records and is for development only. Vendor and admin identities are provisioned by phone with `pnpm --filter @mealhrs/api provision-user` (env `PROVISION_ROLE`, `PROVISION_PHONE`, `PROVISION_NAME`, `PROVISION_VENDOR_ID`; refuses `NODE_ENV=production` without `--allow-production`). Customers sign in with phone OTP at `/auth`. Never commit credentials or environment files.

## Stored posts and weekly plans

- **Posts** (`posts`, `post_likes`, `post_comments`, `comment_reactions`; migration 0030): approved kitchens create, edit and delete their own posts (`/v1/vendor/posts`; photo or carousel from allowed image hosts; no video). Feed, search and saved posts read the table. Likes, comments (1–280 characters, the author can delete) and like/love comment reactions are per signed-in user (`/v1/discovery/posts/:postId/social` and sub-routes). Admins can hide a post with `POST /v1/admin/posts/:id/hide` `{reason}`, which is audited; there is no admin screen for it yet. Comments have no moderation queue or abuse controls beyond length and admin hide.
- **Weekly meal plans**: see [weekly meal plans](weekly-meal-plans.md). Payment is not available yet; requests are accepted or declined by the kitchen and create no order.
