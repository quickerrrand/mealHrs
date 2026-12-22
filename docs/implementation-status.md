# Implementation status and limitations

MealHrs has a Next.js web app and a Fastify API backed by PostgreSQL (or the embedded local database for development). A screen's presence does not mean its actions are durable. Check the API route and repository adapter before treating a control as live.

| Area | Current behavior |
| --- | --- |
| Accounts and access | Customer registration and sign-in use database-backed sessions. Vendor and admin accounts are provisioned by an operator. Vendor and admin routes check the server session and role. |
| Customer discovery | Feed and search read saved vendor photo/carousel posts, including due scheduled posts. Dish, kitchen, and pre-order reads have API endpoints. Signed-in users can follow kitchens, save posts, like posts, comment, and react to comments. The Following feed and Saved page read saved relationships. Sharing and reposting are still local preview interactions. |
| Customer checkout | The server validates and prices immediate orders and creates idempotent **pending, unpaid** orders. Payment is intentionally disabled; these orders do not enter the vendor fulfillment queue. |
| Vendor immediate menu | Approved vendors can create, edit, pause, archive, and update daily stock for immediate dishes through authenticated API routes. Public catalog reads reflect these records. Creating a dish does not publish a Discovery post. |
| Vendor pre-orders | Approved vendors can create, edit, duplicate, pause, resume, and cancel batches through authenticated API routes. The server validates cutoff, fulfillment window, capacity, dish ownership, and saved status. Public batch and offer reads use the saved schedule. Customer reservations are disabled in live mode until an authoritative order flow exists. |
| Weekly Meal Plans | Vendors can configure a fixed weekly menu without paying to activate the feature. Published plans are public. Customers can request a future week; requests are saved as **pending payment**, can be cancelled, and do not reserve capacity, renew, or create fulfillment orders. See [Weekly Meal Plans](weekly-meal-plans.md). |
| Vendor content | Approved vendors can save drafts, schedule, publish, edit, hide, and unlink photo/carousel posts using existing dish photos. Published posts appear in Discovery. Binary photo/video upload and engagement actions are still unavailable or preview-only. |
| Vendor fulfillment | Approved vendors can save delivery zones, fees, pickup settings, ordering hours, and order acceptance rules. Public delivery eligibility and immediate checkout use those saved rules. |
| Other vendor operations | Storefront, earnings, and analytics controls remain preview or fixture-backed unless a corresponding API mutation is present. |
| Super Admin | The role is protected, but most moderation, vendor review, finance, coverage, and audit actions are fixture or local preview state. |

## Release blockers

- Payment integration is explicitly deferred. Pending unpaid orders cannot be fulfilled.
- Pre-order batch schedules and capacity are server-validated, but accepting customer reservations still needs an atomic capacity hold, payment outcome handling, and fulfillment order flow.
- Weekly-plan requests are an expression of interest, not active subscriptions. Recurring billing, customer consent, paid capacity activation, weekly order creation, and skip/pause/cancel rules for active subscriptions remain to be built.
- There is no binary media upload or video publishing. Vendor posts can use existing dish photos; menu and post image URLs must be MealHrs assets or HTTPS URLs on the configured `MEDIA_ALLOWED_HOST`.
- Inventory is checked at checkout but is not reserved for unpaid orders. Implement an atomic reservation and expiry policy when payment and fulfillment are introduced.
- Customer facing availability still needs a complete read path for every saved ordering rule, including pre-order pauses and scheduled delivery zones.
- Notifications, messaging, reviews, sharing, and most admin actions need authenticated, durable APIs. Public comments also need moderation and abuse controls before release.
- Production deployment still needs a managed database, secrets, observability, migration and backup procedures, and end-to-end operational testing.

The approved UI reference remains `mockup/`. Preserve explicit preview labels on local-only actions until a real server mutation and customer read path exist.
