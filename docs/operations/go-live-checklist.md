# Go-live checklist

Everything still needed before MealHrs takes real orders and money. Status values: **Open: owner**, **Open: counsel**, **Open: ops**, **Open: eng**, **Built**, **Built, switched off (flag)**.
Finding IDs (C-/H-/M-/L-) refer to [the audit](../audit/AUDIT.md). The general regulatory areas are listed in [the product spec §27](../mealHrs_Production.md); the rows below are the concrete gates.
Sizes: S ≈ under a day, M ≈ 2–5 days, L ≈ more than a week.

## 1. Owner decisions that block engineering

| ID | Decision | Why it blocks launch | Where it lives | Size | Status |
| --- | --- | --- | --- | --- | --- |
| OD-1 | Settlement model: Paystack Split/Subaccounts (MealHrs never holds funds) vs platform payouts | Payouts stay off until decided; may need a CBN-licensed partner (C-9) | `FEATURE_PAYOUTS`, `apps/api/src/services/payouts.ts` | M after decision | Open: owner + counsel |
| OD-2 | Commission rate and service fee, with VAT treatment | The quote uses `SERVICE_FEE_KOBO` (₦300 default); commission isn't charged anywhere (M-21, M-17) | `apps/api/src/env.ts`, `services/pricing.ts` | S | Open: owner + tax counsel |
| OD-3 | Refund and cancellation policy, including Meal Drop cutoffs and who bears refund cost | Legal pages are stubs; refund cost is booked to a clearing account (H-26) | `app/(customer)/legal/*`, `services/refunds.ts` | S | Open: owner + counsel |
| OD-4 | Vendor food-hygiene evidence required per category/state | Onboarding can't enforce it without a rule (H-25) | vendor verification, `vendors.hygiene_cert_*` | M | Open: owner + counsel |
| OD-5 | SMS provider and sender ID (Termii adapter built) | Sign-in returns "not available yet" without it | `SMS_PROVIDER`, `TERMII_*` | S | Open: owner |
| OD-6 | Support staffing, hours and contact channel | Legal pages and support need a real contact; disputes need an owner | `/legal/*`, support pages | S | Open: owner |
| OD-7 | Vendor order acceptance timeout and what happens on timeout | No automatic timeout/refund yet | `services/order-state.ts` | S | Open: owner |
| OD-8 | Caps: max order value and daily per-customer limits for the pilot | Limits fraud exposure in the pilot | `services/pricing.ts` | S | Open: owner |

## 2. Legal and compliance gates (counsel)

| ID | Gate | Rule | Status |
| --- | --- | --- | --- |
| LG-1 | Privacy notice, terms, refund policy text | NDPA 2023 s.27; FCCPA 2018 s.114–115 (C-10) | Open: counsel |
| LG-2 | DPO, NDPC registration if required, retention schedule, breach runbook, transfer basis for any non-Nigerian hosting | NDPA s.34–43, GAID 2025 (H-24) | Open: counsel |
| LG-3 | Settlement and payouts arrangement | CBN PSP and escrow rules (C-9) | Open: counsel |
| LG-4 | Home-kitchen food hygiene requirements | NAFDAC Food Hygiene Regs 2025, Lagos State environmental health (H-25) | Open: counsel |
| LG-5 | VAT on fees/commission; receipts and vendor statements | VAT Act as amended (M-17) | Open: tax counsel |
| LG-6 | Restricted goods (alcohol etc.) — stays off | `FEATURE_RESTRICTED_GOODS=false` (M-19) | Built, switched off (flag) |
| LG-7 | Vendor KYC provider for BVN/NIN checks | Licensed channels only | Open: counsel |

## 3. Engineering still to build

| ID | Item | Why it blocks launch | Where | Size | Status |
| --- | --- | --- | --- | --- | --- |
| EG-1 | Background worker: outbox processing, scheduled reconciliation, expiry of abandoned pending checkouts (release Meal Drop portions) | Paystack refunds that fail inline never retry; abandoned checkouts hold capacity | `services/refunds.ts`, `services/reconcile.ts`, new worker entry | M | Open: eng |
| EG-2 | Delivery-zone money in kobo | Rule: integer minor units everywhere | `db/schema/vendors.ts`, `services/eligibility.ts` | S | Done: migration 0012 (`*_kobo` bigint, CHECK >= 0) |
| EG-3 | Domain types allow null where data is unknown (rating, metrics, profile email, order area) and carry order extras (pickupCode, tip, note) | API returned `""`/`0` placeholders | `packages/domain` | M | Done: nullable domain fields, API returns null, web shows "Not available yet" / "New" |
| EG-4 | Vendor catalog management API: dishes, offers, Meal Drops, zones, storefront, operating hours | Vendors cannot publish anything without it; UI says "updated locally" | `routes/vendor*.ts`, vendor features | L | Open: eng |
| EG-5 | Vendor onboarding application + admin approval/compliance review | Only seeded vendors exist; admin approval is a preview | `routes/admin*.ts`, onboarding | M | Open: eng |
| EG-6 | Customer reviews (verified purchase), disputes, support cases | Submits are disabled | reviews/support features | M | Open: eng |
| EG-7 | Account profile edit, address book UI on the API, saves/follows | Address API exists but UI is local; social state is in memory | account/discovery | M | Open: eng |
| EG-8 | Payout/settlement ledger computation and payout batches behind `FEATURE_PAYOUTS` (no transfers until OD-1) | Required before vendors can be paid | `services/payouts.ts` | M | Open: eng |
| EG-9 | Paystack refund double-submit guard (check existing refunds before retry) | A crash mid-refund could refund twice | `services/refunds.ts` | S | Open: eng |
| EG-10 | Typed DB handle instead of `any` | Strict-TS rule; hides query mistakes | `db/index.ts` | M | Open: eng |
| EG-11 | Schema-validate legacy read endpoints in the web adapter | Silent shape drift (M-5) | `lib/http-repositories.ts` | S | Open: eng |
| EG-12 | Media upload for dish/post images | Vendors can't add photos | needs storage provider (OPS-6) | M | Open: eng + ops |
| EG-13 | API emit build (no tsx at runtime) | Production image runs a dev tool | `apps/api/package.json`, Dockerfile | S | Open: eng |
| EG-14 | ESLint for the API and packages | `lint` there is only `tsc` (M-22) | package scripts | S | Open: eng |
| EG-15 | CSP nonce instead of `'unsafe-inline'` | Weaker XSS defence (M-2) | `next.config.ts`, `proxy.ts` | S | Open: eng |
| EG-16 | Notifications (in-app now; SMS/WhatsApp later with consent) | Vendors must learn about new orders | new | M | Open: eng |

## 4. Infrastructure and operations

| ID | Item | Why | Size | Status |
| --- | --- | --- | --- | --- |
| OPS-1 | Hosting choice and region (data-residency answer for LG-2), staging + production environments | Nothing is deployed | M | Open: ops |
| OPS-2 | Managed Postgres with automated backups, PITR, and a recorded restore drill | Data loss risk | M | Open: ops |
| OPS-3 | Redis for rate-limit buckets once more than one API instance runs | In-memory buckets are per instance | S | Open: ops |
| OPS-4 | Error tracking (Sentry) and alerting on 5xx, webhook failures, outbox backlog, reconciliation mismatches | Failures are invisible | S | Open: ops |
| OPS-5 | Secrets management for `PAYSTACK_SECRET_KEY`, `TERMII_API_KEY`, `DATABASE_URL` | Keep secrets out of images and repo | S | Open: ops |
| OPS-6 | Provider setup: Paystack live account + webhook URL, Termii sender ID, object storage for images | Required for real payments, sign-in and photos | M | Open: ops |
| OPS-7 | Deploy workflow (build images, migrate as a release step, deploy) | Only CI exists | M | Open: ops |
| OPS-8 | Log retention and PII review of logs | NDPA | S | Open: ops |

## 5. Quality

| ID | Item | Why | Size | Status |
| --- | --- | --- | --- | --- |
| Q-1 | Browser end-to-end money flow against a production build + API (sign-in → order → payment → vendor fulfilment → completion → admin refund) | Only mock-mode flows are covered | M | Open: eng |
| Q-2 | Load test of checkout, Meal Drop reservation and webhooks on real Postgres | Concurrency bugs only show under load | M | Open: eng |
| Q-3 | External security review / pen test of auth, payments, admin | Money and PII | M | Open: owner |
| Q-4 | Accessibility pass with a screen reader on the main flows | Quality bar | S | Open: eng |
| Q-5 | Closed pilot: a few vendors, one area, capped orders, daily reconciliation | Validate before scaling | L | Open: owner |

## 6. Suggested order

1. Owner decisions OD-1, OD-2, OD-3, OD-5 and counsel gates LG-1, LG-2 in parallel with engineering.
2. EG-1, EG-2, EG-3, EG-9 (money safety), then EG-4, EG-5 (vendors can sell), then EG-6, EG-7, EG-16.
3. Q-1 and Q-2 on a production build; fix what they find.
4. OPS-1, OPS-2, OPS-4–OPS-7: staging first, restore drill, provider sandbox tests.
5. Q-3 and Q-4, then EG-8 and turning on payouts only after OD-1/LG-3 sign-off.
6. Q-5 pilot.
