# Implementation status

> Status reflects the audit-fixes branch; verify against code.
>
> Everything still needed before launch is tracked in the [go-live checklist](operations/go-live-checklist.md).

- **Built**: server-side code exists and is enforced by `apps/api` in HTTP mode.
- **Built, switched off (flag)**: code exists but the flag ships off; do not turn it on without the stated sign-off.
- **Not built**: no server implementation. The UI shows it as a preview or "Not available yet".

In **mock mode** (`NEXT_PUBLIC_USE_HTTP_API` not `true`) every row is a fixture preview: nothing is saved, charged, or authorised. Production builds refuse mock mode.

## Capabilities

| Capability | Status | Notes |
| --- | --- | --- |
| Catalogue, discovery, search, delivery areas (reads) | Built | Served from Postgres/PGlite. |
| Delivery eligibility | Built | Computed server-side and re-checked at quote and checkout. |
| Phone-OTP sign-in and sessions | Built | 6-digit OTP, hashed, 10 min, 5 attempts, rate limited. Server sessions (hashed token, 30 days) via `mh_session` httpOnly cookie or Bearer. SMS via Termii; with no SMS provider, production sign-in returns `sign_in_unavailable`. |
| Roles (customer / vendor / admin) | Built | Enforced per route on the API. Web redirects in `src/proxy.ts` are UX only; pages verify with `/v1/auth/me`. |
| Checkout quote and pricing | Built | `POST /v1/checkout/quote`; server computes prices, fees, and availability issues. Client prices are ignored. |
| Order creation | Built | `POST /v1/orders/checkout`, idempotency key per user, blocked while the platform is frozen. |
| Payments: Paystack | Built | Redirect checkout; webhook HMAC-SHA512 checked, amount and currency checked, duplicate events ignored. `PAYMENTS_MODE=paystack`. |
| Payments: simulator | Built (dev/test only) | `PAYMENTS_MODE=simulator`; refused at boot in production. Moves no money. |
| Payments: disabled | Built | `PAYMENTS_MODE=disabled`; checkout returns `payments_unavailable`. |
| Vendor order transitions | Built | Accept / reject / prepare / ready / dispatch / complete; only paid orders can be accepted; reject creates a refund. |
| Refunds | Built | Admin-initiated, idempotent, run by the outbox worker against Paystack (simulator marks processed). |
| Ledger | Built | Append-only rows written in the same transaction as payment and refund state changes. |
| Platform freeze (kill switch) | Built | Admin-only, actor from session, stored in `platform_flags`. |
| Admin dashboard | Built (partial) | Account numbers masked; finance/analytics figures come from orders/ledger or show "Not available yet". |
| Vendor payouts / settlements | Built, switched off (flag) | `FEATURE_PAYOUTS=false`; endpoints return `feature_disabled`. Needs legal and finance sign-off. |
| Restricted goods | Built, switched off (flag) | `FEATURE_RESTRICTED_GOODS=false`; such items are refused at quote. Needs legal sign-off. |
| Vendor menu, Meal Drop, storefront, zone edits | Not built | Vendor screens are previews; changes are not published. |
| Social actions (like, save, follow, comment, share) | Not built | Local UI state only. |
| Reviews, support, disputes | Not built | Preview screens. |
| Address book writes | Not built | Addresses are read-only from the API. |
| Media upload, messaging, notifications, delivery dispatch | Not built | |
| Moderation, KYC approval, admin roles editor, audit log UI | Not built | Preview screens; no server mutation. |

## Review guidance

If a change claims a real effect (money, identity, permission, persistence), find the API route that enforces it and its test. If there is none, the UI must say "Not available yet" rather than simulate success.
