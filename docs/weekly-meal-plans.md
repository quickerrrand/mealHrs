# Weekly Meal Plans

Weekly Meal Plans let a kitchen publish a fixed menu for selected weekdays. This is a separate product from immediate ordering and one-time Meal Drops (pre-orders). Vendors do **not** pay to activate the feature. Only customers request a plan.

## What is built

| Piece | Where |
| --- | --- |
| Tables `weekly_plans`, `weekly_plan_requests` | migration `apps/api/src/db/migrations/0030_posts_weekly_plans.sql`, schema `apps/api/src/db/schema/content.ts` |
| API routes | `apps/api/src/routes/weekly-plans.ts` (tests in `weekly-plans.test.ts`) |
| Input schemas | `weeklyPlanInputSchema`, `weeklyPlanPatchSchema`, `weeklyPlanRequestInputSchema`, `weeklyPlanDecisionInputSchema` in `packages/contracts/src/api.ts` |
| Web | `apps/web/src/features/weekly-plans/*` (server actions in `actions.ts`), pages `/weekly-plans/[planId]`, `/profile/weekly-plans`, `/vendor/weekly-plans`; plan cards on the kitchen storefront |

Endpoints:

- Public: `GET /v1/catalog/vendors/:vendorId/weekly-plans`, `GET /v1/catalog/weekly-plans/:id` (published plans of approved kitchens only).
- Vendor (approved kitchen, own plans only): `GET/POST /v1/vendor/weekly-plans`, `PATCH /v1/vendor/weekly-plans/:id`, `GET /v1/vendor/weekly-plan-requests`, `POST /v1/vendor/weekly-plan-requests/:id/decision` `{decision: "accept"|"decline"}`.
- Customer: `POST /v1/weekly-plans/:id/requests`, `GET /v1/account/weekly-plan-requests`, `DELETE /v1/account/weekly-plan-requests/:id`.

## Plan rules

- The kitchen sets name, description, photo (allowed image hosts only), weekly price in **kobo**, planned capacity, enrolment cutoff (hours) and delivery and/or pickup.
- Days use `0` (Sunday) to `6` (Saturday). Each day lists the kitchen's own dishes with portions and one fulfilment window. A published plan needs at least one day.
- A customer picks a future Monday. The cutoff is the configured number of hours before that Monday 00:00 `Africa/Lagos`.
- Delivery needs an area inside one of the kitchen's enabled scheduled-delivery zones and an address. Pickup needs the kitchen to offer pickup.
- A request stores a snapshot of the plan and price, so later edits do not change what the customer asked for. Repeating the same request is idempotent; different details for the same week return 409.

## Request lifecycle and payment

`requested` → `accepted` or `declined` (by the kitchen) · `requested`/`accepted` → `cancelled` (by the customer).

**Payment: Not available yet.** Weekly plans do not go through checkout. A request is not a subscription. Accepting does not take payment, create an order or schedule fulfilment. The only bound is capacity: a kitchen cannot accept more requests for one week than the plan's capacity (checked in a transaction, 409 "This plan is full"). The UI says this on every request.

## Privacy and ownership

Customers read only their own requests. Vendors manage only their own plans (another kitchen's plan is 404) and see requests for those plans with the customer's initial-form name and **no delivery address**. The server checks role and ownership on every call.

## Before selling plans

Define the billing cycle, renewal consent, skip/pause/cancel and refund policy, failed-payment handling, and weekly order generation into vendor fulfilment. Until then no request is proof of payment.
