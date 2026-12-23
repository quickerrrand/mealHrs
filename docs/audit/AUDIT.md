# MealHrs audit — Phase 1 (read-only)

Date: 2026-12-22 · Base commit `52670b0` · Jurisdiction assumed: **Nigeria (Lagos-first)**, because of Paystack and NGN.
Legal items are flagged for counsel review. They are not legal advice.

## Summary

| Severity | Count |
| --- | --- |
| Critical | 12 |
| High | 28 |
| Medium | 22 |
| Low | 6 |
| **Total** | **68** (merged from 101 raw sub-agent findings) |

**Bottom line:** the repo is a polished frontend preview with a thin Fastify API bolted on. Nothing is authenticated. The server charges whatever price the client sends. An order can be marked "paid" without any payment (no key, a client flag, or a GET request). Every Critical below blocks go-live on its own.

## Baseline (observed 2026-12-22)

| Check | Result |
| --- | --- |
| `pnpm typecheck` / `lint` / `test` / `build` (turbo) | **All fail before running.** Turbo cannot spawn the pnpm 12 binary in this container (`Exec format error`). This is likely specific to the environment, but CI would need to prove otherwise. |
| `pnpm -r run typecheck` | Pass (6 packages) |
| `pnpm -r run lint` | Pass. Only `apps/web` runs ESLint; every other package's `lint` is `tsc --noEmit`. |
| `pnpm -r run test` | **133/134 pass.** domain 3, contracts 5, mocks 11, api 31, web 76/77. The failing test is `vendor-storefront-profile.test.tsx`: it looks for a "Posts" `button`, but the component now renders `role="tab"`. The test is stale. |
| `pnpm -r run build` | Pass. The API "build" is only `tsc --noEmit` and emits nothing runnable. |
| Playwright e2e | Not run in Phase 1. The admin spec asserts strings that no longer exist in `src` (see M-16), so it is expected to fail. |
| CI | None. There is no `.github/`. |

## Repo map

- `apps/web`: Next.js 16 / React 19, 52 pages across customer/vendor/admin route groups. Feature UI lives in `src/features/*`. Repositories switch between mock and HTTP via `NEXT_PUBLIC_USE_HTTP_API` (`src/lib/repositories.ts`).
- `apps/api`: Fastify 5 + Drizzle. PGlite is used when `DATABASE_URL` is missing, otherwise `pg`. Almost everything is in `server.ts` (1.5k lines, 28 routes). Migrations are hand-written SQL (`db/migrate.ts`). `seed.ts` wipes and reseeds the database.
- `packages/domain` (entities), `contracts` (zod/transport), `mocks` (fixtures), `ui` (tokens).
- Data model: 8 tables (users, vendors, vendor_delivery_zones, dishes, meal_drops, orders, coverage_hubs, audit_logs). There are no payments, refunds, ledger, sessions, order items or outbox tables.

## Approaches in use — pros / cons

| Approach | Pros | Cons |
| --- | --- | --- |
| Dual mock/HTTP repositories behind typed interfaces | Clean seam, fast UI work, testable | Defaults to mock, so production can silently show fixtures (H-18). Several features bypass the seam (H-19, H-17). |
| Single-file Fastify API | Small and quick to read | No auth or validation layers, logic duplicated across handlers, hard to test by area |
| PGlite fallback | Zero-setup development | Silently used in production when misconfigured (H-11) |
| Hand-written `CREATE TABLE IF NOT EXISTS` migrations | Simple | No versioning or ALTER path, already drifted from `schema.ts` (H-12) |
| Paystack redirect checkout | Keeps card data and PCI scope off MealHrs | Only safe with server pricing, a verified webhook, and amount checks (C-3/4/5) |
| Money as whole-naira `number` | Readable | Breaks the minor-units rule, and kobo conversion happens ad hoc (M-4) |
| "Frontend preview" labelling | Honest when present | Has regressed in admin and checkout, where fake success copy has crept back in (C-9, H-16) |

## Top 10

1. **C-3** The server charges whatever total the client sends (`server.ts:741-746, 773`).
2. **C-4** Orders become "paid" without payment: the DB default, a client `paymentStatus`, and the sandbox GET verify (`server.ts:735, 922-932`; `schema.ts:90`).
3. **C-5** The webhook HMAC falls back to a secret committed in the repo, and the amount/currency is never checked (`server.ts:965, 997-1014`).
4. **C-1** No authentication or authorisation exists anywhere: API, web middleware, or the admin "2FA".
5. **C-2** Unauthenticated endpoints leak all customers' PII and vendors' bank and CAC details. The vendor dashboard is serialised into every page.
6. **C-6** Anyone can freeze or unfreeze all checkouts. The killswitch state lives in memory, and the admin UI toggle never reaches the server.
7. **C-7** Meal Drops have no server-side capacity reservation or cutoff check, so they oversell.
8. **C-8** Checkout is broken for every kitchen except the fixture vendor `vendor-amaka`.
9. **C-9** The admin refund/payout buttons fake success. "Escrow" and "instant settlement" claims are made without the CBN gating they need.
10. **C-11/C-12** A fake "Verified customer purchase" review appears on every kitchen, and every vendor shows as verified, approved, rated 4.8 and food-safety certified by default.

---

## Critical

| ID | Area | Title | Evidence | Impact | Fix options (pros / cons) | Recommended |
| --- | --- | --- | --- | --- | --- | --- |
| C-1 | Auth | No identity or authorisation layer | No auth hook on any of the 28 routes in `apps/api/src/server.ts`. No `middleware.ts`/`proxy.ts` in `apps/web/src`. `customer-context.tsx:44` has `isSignedIn` default `true`. `auth-screen.tsx:36-49` is a timeout. `/admin/access` shows a fake "2FA Verified" badge and IP (`admin-access-view.tsx:82-85,171`). `http-repositories.ts:21-29` sends no credentials. | Anyone can open /admin and /vendor and call every endpoint | (a) Phone OTP with httpOnly server sessions: fits NG users, but needs an SMS provider. (b) Managed auth (Clerk/Auth0): fast, but adds lock-in and cost. Either way, add a `requireUser(role)` preHandler, guards in the web layouts, and cookie forwarding. | Owner decision between (a) and (b). Remove the fake 2FA/IP UI now. |
| C-2 | Privacy / AuthZ | PII and bank data exposed unauthenticated; IDs enumerable | `GET /v1/admin/dashboard` returns customer email/phone and vendor account number, CAC and kitchen address (`server.ts:1395-1411`). `GET /v1/orders` returns every order with name, phone and address (`:649-676`). IDs are `Math.random` 5-digit (`:725-727`). The root layout passes the vendor dashboard (customers, payout account) to every page (`app/layout.tsx:25-39`). | Mass data leak, notifiable to NDPC within 72 h (NDPA s.40) | Scope every query by session; mask account numbers; use UUID IDs; load the vendor dashboard only in the authenticated `/vendor` layout | All of these |
| C-3 | Money | Server trusts client prices, fees and items | `server.ts:741-755` (`totalNgn: Number(body.totalNgn ?? 9500)`), Paystack amount at `:773`. The contract makes totals client inputs (`contracts/src/mutations.ts:3-29`). `checkout-view.tsx:180-183`. | Anyone can pay ₦1 for any basket | (a) The client sends only `{offerId, optionIds, qty}`, area and mode, and the server reprices from the DB and returns a quote. This is correct but needs option prices in the DB. (b) Compare the client total and reject on mismatch. Still trusts the item list. | (a), plus a `POST /v1/checkout/quote` endpoint |
| C-4 | Money | Orders become "paid" without payment | DB default is `'paid'` (`schema.ts:90`, `migrate.ts:95`). `server.ts:735` honours `body.paymentStatus`, and with no key the order is `paid`. The GET verify sandbox sets success and writes the order (`:922-932`), and an unknown reference returns `success:true`. `payment-result-view.tsx:33-48` calls it from the browser. | Kitchens cook unpaid food; a missing key in production means free orders | Default to `pending` with a CHECK constraint. Ignore the body field. Make verify read-only, and let only the webhook or a server-side verify transition state. The simulator exists only when not in production. | All |
| C-5 | Money / Security | Webhook secret fallback; no amount/currency check | `server.ts:965` `\|\| "mealhrs_paystack_secret_key_prod"` (the same literal is in `server.test.ts:9`). There is no `data.amount`/`currency` check (`:997-1014`). A `JSON.stringify` fallback is used when `rawBody` is missing (`:973`). The raw-body HMAC with `timingSafeEqual` is otherwise correct. | If the env var is unset, anyone can mark orders paid. A genuine underpayment is also accepted as full payment. | Fail closed at boot. Check amount (kobo) equals the stored total, currency `NGN` and status success. Remove the stringify fallback. | All |
| C-6 | Ops / AuthZ | Killswitch is unauthenticated, held in memory, and the UI toggle is client-only | `server.ts:27-32, 1494-1517` take the actor from `body.adminId`. The web toggle never calls the API (`admin-activity-context.tsx:478-492`). | Any anonymous caller can stop all commerce and forge audit entries. The admin "freeze" stops nothing, and state is lost on restart. | Store it in a `platform_flags` DB row behind a super_admin guard, take the actor from the session, and add a web mutation through the repository | That |
| C-7 | Domain | Meal Drops have no reservation or server-side cutoff | `portions_reserved` is never written. Checkout hard-codes `orderingMode:"immediate"` (`server.ts:805`). There is no `meal_drop_id` on orders. `cutoffTime` is free text (`schema.ts:72`). The client sends no drop ID (`checkout-view.tsx:171-185`). | Overselling is guaranteed. This collapses the immediate vs pre-order distinction that AGENTS.md requires. | (a) A conditional `UPDATE … SET portions_reserved = portions_reserved + q WHERE … AND portions_reserved + q <= portions_max AND cutoff_at > now() RETURNING`, in the same transaction as the order. This is race-free. (b) `SELECT … FOR UPDATE`, which causes lock contention. | (a), plus a CHECK constraint and `cutoff_at timestamptz` |
| C-8 | Customer flow | Checkout is broken for every non-fixture kitchen | The menu preview is built only from `vendor-amaka`'s dashboard (`menu-preview-context.tsx:50-59`). Checkout's `previewIssue` rejects any offer not in that list (`checkout-view.tsx:87-90`). It falls back to `vendors[0]` (`:47`). | Carts from other kitchens pass the cart page, then fail at checkout or are filed under the wrong vendor | Make the server quote (C-3) the single source of availability, delete `previewIssue`, and replace the fallback with an error state | That |
| C-9 | Money / Legal | Fake refunds and payouts; escrow and settlement claims not flagged off | "Force cancel & refund" (`admin-operations.tsx:655-665`); "Disburse payout batch" marks payouts `settled` after a timeout (`admin-activity-context.tsx:425-434`). API: `instantSettlement:true`, `pendingEscrowNgn` (`server.ts:1483-1488`). Vendor copy contradicts itself (weekly / daily 9 AM / T+1). The spec says settlement needs a provider/legal decision (`mealHrs_Production.md:1199,1956`). | Fake success. Holding customer funds or running payouts may require a CBN PSP licence. | Put payouts behind `FEATURE_PAYOUTS=false` with "Not available yet". Remove the escrow and instant-settlement fields and copy. Disable refunds until a backend exists. Later, consider Paystack Split/Subaccounts so MealHrs never holds funds. | Flag off now. Choosing a model needs owner and counsel review. |
| C-10 | Legal (NDPA s.27, FCCPA s.114-115) | No privacy notice, terms or refund policy, yet users "agree" to them | There is no `/privacy`, `/terms` or `/refunds` route. `auth-screen.tsx:98` has "you agree to…" with no link. | Consent and notice are invalid, and data collection has no lawful notice | Add static legal pages (counsel's text), linked from auth, checkout and the footer | Needs counsel |
| C-11 | Legal (FCCPA s.123, s.130) | A fabricated "Verified customer purchase" review appears on every kitchen | `vendor-storefront-profile.tsx:24` appends `{id:"sample",authorName:"Teni",…}` | Misleading testimonial | Remove it and show `EmptyState` | Remove (one line) |
| C-12 | Legal / Food safety | Vendors are verified, approved, rated 4.8 and food-safety certified by default | `schema.ts:22,23,29` defaults. `server.ts:1125,1397-1398` hard-code `foodSafetyCertified:true` and `"LSMOH-EHO-1020"` | False trust and safety claims, and liability if a kitchen was never checked | Defaults `verified=false`, `pending_review`, rating null; certificate stored per vendor with evidence | That |

## High

| ID | Area | Title | Evidence | Impact | Fix options (pros / cons) | Recommended |
| --- | --- | --- | --- | --- | --- | --- |
| H-1 | Money | A failed Paystack init returns a fabricated checkout URL | Empty catch at `server.ts:790-792, 873-875`; fake `https://checkout.paystack.com/${ref}` | The customer is sent to a dead page while a "confirmed" order exists | Mark the order failed and return 502 (retryable) / create the order only after init succeeds, which risks orphaning the payment | First option |
| H-2 | Money | `/payments/paystack/initialize` trusts `amountNgn` and never stores its reference | `server.ts:828-883` | Charges for any amount; the customer is charged while the order stays unpaid | Delete the endpoint (checkout already initialises) / reprice it from the order | Delete |
| H-3 | Money / Integrity | Payment transitions are check-then-act with no transaction; audit ID collisions; reference not unique | `server.ts:929-940, 1000-1023`; `audit-${Date.now()}`; `schema.ts:94` | Double processing, 500s after commit, a `refunded` order overwritten to `paid` | Conditional `UPDATE … WHERE payment_status='pending' RETURNING` plus a `payment_events` table with a unique provider event ID, plus an outbox, all in one `db.transaction` / advisory locks (heavier) | First option |
| H-4 | Money | No payments, refunds, ledger, payouts or reconciliation | Not in `schema.ts`. `refund_pending`/`refunded` are never written. The webhook ignores `refund.*` and `transfer.*`. | Money flows cannot be accounted for, and history is mutable | Append-only `ledger_entries` (integer kobo plus currency), `payments`, `refunds` and `outbox`; a daily reconciliation job against Paystack; payouts behind a flag | That |
| H-5 | Money / Honesty | Hard-coded finance and KYC figures shown as real | Admin GMV, settlement, LTV and dispute counts (`server.ts:1371,1412-1415,1462-1488`). Vendor sales, fees, payout and a fake NIN/BVN match (`:1121-1279`). Fallback "Access Bank 0123456789", "RC-1849201". Vendor bank account is "Verified" instantly on save (`vendor-settings-view.tsx:136-144`). | Operators and vendors act on invented numbers | Compute from orders and the ledger, otherwise return `null` and show "Not available yet"; bank status "Pending verification" | That |
| H-6 | Security | Open redirect through client `callbackUrl` | `server.ts:760,775,793-795`; the web follows any http URL (`checkout-view.tsx:194-195`) | Phishing after payment | Build the callback on the server from `WEB_ORIGIN`; the client follows only `https://checkout.paystack.com/` | Both |
| H-7 | Security | CORS reflects any origin | `server.ts:69-72` `origin:true` | Once cookies exist, any site can call the API as the user | `CORS_ORIGINS` allow-list | That |
| H-8 | Security | No rate limiting, schemas, or helmet; `as any` bodies | `apps/api/package.json`; `server.ts:89,162,571,715,829,1499` | Spam, DoS (search loads whole tables at `:164`), NaN or negative money values | `@fastify/rate-limit`, zod `safeParse` with the existing contracts (no new dependency) / fastify-type-provider-zod (adds a dependency) | Rate limit plus `safeParse` |
| H-9 | Observability | Logging off, no error handler, silent Paystack failures | `server.ts:51` `logger:false`; no `setErrorHandler` | DB errors leak to clients; payment failures can't be seen | Pino logger with PII/secret redaction, a generic 5xx handler, Sentry | All |
| H-10 | Data safety | Seed wipes every table (including audit logs) with no guard | `seed.ts:23-30`; tests seed whatever `DATABASE_URL` points at | One command can wipe production | Refuse unless the target is non-production and local, or `ALLOW_DESTRUCTIVE_SEED=1` is set; tests always use PGlite | That |
| H-11 | Infra | Production silently falls back to on-disk PGlite | `db/index.ts:18-30` | Data loss on redeploy; replicas diverge | Require `DATABASE_URL` in production; SSL and pool settings | That |
| H-12 | Data | Migrations unversioned, drifted from `schema.ts`, with cascades | `migrate.ts:7-126` (`IF NOT EXISTS` only); `ON DELETE CASCADE` at `:45,59,73-74`, absent in `schema.ts`; drizzle-kit installed but unused | The first schema change after launch never applies; deleting a vendor erases history | (a) drizzle-kit generate + migrate, already installed / (b) node-pg-migrate, which duplicates the schema source | (a); soft-delete vendors |
| H-13 | Domain | Delivery eligibility hard-coded, defaults to eligible, not enforced at checkout | `server.ts:594,604,613-620`; checkout fee and address come from the body (`:745,750`); `minimumOrderNgn` and `immediateEnabled` are unused | Out-of-zone orders, minimum order ignored, delivery orders sent to pickup-only kitchens | A shared DB-only `resolveEligibility()` used by GET and by checkout; fail closed | That |
| H-14 | Domain | No order state machine; status vocabularies drift | DB `received…delivered` vs domain `scheduled…delivery_failed`; `orderStatus:"confirmed"` hard-coded (`server.ts:664,700,808`); `as any` casts | "Confirmed" shown for unpaid orders; no basis for vendor accept/reject, cancellation or refunds | `order_status` column, unified enums, table-driven `transition()` with tests, append-only `order_events` | That |
| H-15 | Tests | Payment tests pass without exercising the paid transition | The webhook test's order is already `paid` (`server.test.ts:366-438`); the verify test relies on the sandbox | 31/31 green gives false confidence | Rewrite: pending → webhook with wrong amount is a no-op, correct amount pays exactly once under concurrency, missing secret gives 500 | That |
| H-16 | Admin | Admin actions claim effects that never leave the tab | Vendor "approved and published" (`admin-operations.tsx:95`), config "Saved & updated", invitations, moderation "hidden", banner "broadcasting live" (`admin-overview-view.tsx:133-135`), commission slider | Operators believe actions took effect | Restore "updated locally (preview)" labels (the e2e spec already expects them) / add mutation contracts | Labels now |
| H-17 | Architecture | Admin UI imports fixtures directly, even in HTTP mode | `admin-activity-context.tsx:17,105-138` | Admins never see API data; breaks AGENTS.md | Seed the provider from the server snapshot / drop the global context | First option |
| H-18 | Config | Production silently serves fixtures; client and server flags disagree | `repositories.ts:10-15` defaults to mock; `USE_HTTP_API` vs `NEXT_PUBLIC_USE_HTTP_API` (`checkout-view.tsx:152,209`) | Fixtures shown as real; checkout simulated while pages are live | One flag; throw in production when HTTP mode is off | That |
| H-19 | Architecture | Checkout and verify call the API from the browser, bypassing repositories | `checkout-view.tsx:161-168`, `payment-result-view.tsx:34-35`; unused `commerce.checkout` at `http-repositories.ts:135-144` | Breaks AGENTS.md; no server-side session forwarding | Server Action or route handler through `repositories.commerce` | That |
| H-20 | Honesty | Fixture values shown as real order facts | Pickup PIN "4821" for every order (`order-detail-view.tsx:87`, `confirmation-view.tsx:158`); rider fixture; ₦4,950 fallback (`payment-result-view.tsx:62-64`); "Total paid" taken from the local preview | Wrong totals and statuses; a shared PIN enables fulfilment fraud | Render only server fields, otherwise show "Not available yet"; PIN per order from the server | That |
| H-21 | Cart | Fixture cart reseeds after payment; carts silently replaced; drop limits ignored | `cart-store.ts:50-66`, `payment-result-view.tsx:42`, `dish-controls.tsx:57`, `cart-view.tsx:47` | Phantom carts and lost selections | No server seed until a cart API exists; replace-cart confirmation; enforce limits | That |
| H-22 | Money | Checkout not idempotent; IDs collide | No idempotency key (`checkout-view.tsx:168-186`); `Math.random` IDs | Duplicate orders and charges on retry | Client idempotency key with a unique DB constraint; UUIDs | That |
| H-23 | Privacy | Hard-coded identity sent on every live order | `checkout-view.tsx:176-178` ("Teni Adebayo", `customer@mealhrs.com`, `+234 803 123 4567`); server defaults; seeds use dialable numbers | Inaccurate records (NDPA s.24); receipts go to a fake inbox | Identity from the session; reserved test numbers in seeds | That |
| H-24 | Legal (NDPA s.34-43, GAID 2025) | No data-subject rights, retention schedule, DPO, breach runbook or transfer basis | `settings-screen.tsx:52-65,80` stubs; no docs | Non-compliance at launch | Label "Not available yet" now; export/delete endpoints and a retention schedule before launch | Needs counsel |
| H-25 | Legal (NAFDAC / Lagos EH) | Food-hygiene permit called "optional" in onboarding | `onboarding-view.tsx:47,248` | Unlicensed home kitchens selling | Requirements driven per category and state; upload required before approval | Needs counsel |
| H-26 | Legal (FCCPA) | No refund or cancellation terms before payment; tip and cutlery folded into the total, not stored | `checkout-view.tsx:118-119,448-477`; no tip column | Material terms not disclosed; tip recipient untraceable | Policy summary and link above "Pay now"; separate integer fields | That |
| H-27 | Docs | Docs say "frontend-only, no payment" and list endpoints and security controls that don't exist | `README.md:3-5`, `implementation-status.md:19-20`, `architecture.md:24,49`; `validation-plan.md:29-55,85-88` (OTP/JWT, reviews, ledger, "zero embedded passwords") | Reviewers misjudge the risk; real charges are possible on the HTTP path | Rewrite to show what is real and fake per path; mark each row Built / Not built | That |
| H-28 | Infra | No CI, no deploy artefact, health check never touches the DB | No `.github/`; API `build` = `tsc --noEmit`; `/v1/health` (`server.ts:75-82`) | Nothing gates merges; nothing to deploy | GitHub Actions (typecheck, lint, test, build, e2e); API Dockerfile with a real build; `/health/live` and `/health/ready` (`SELECT 1`) | That |

## Medium

| ID | Area | Title | Evidence | Fix (recommended) |
| --- | --- | --- | --- | --- |
| M-1 | Schema | No CHECK or enum constraints, JSON stored as text, missing indexes and uniques (`orders.vendor_id/customer_id/paystack_reference`, zone `(vendor_id,area_id)`), `timestamp` without time zone, no currency column, audit log not append-only | `schema.ts` throughout | First versioned migration: pgEnum/CHECK, jsonb, indexes, `timestamptz`, `currency`, REVOKE UPDATE/DELETE on audit |
| M-2 | Web security | No CSP, HSTS, frame or referrer headers | `next.config.ts:3-15` | `headers()` allowing Paystack and the image host |
| M-3 | Config | Env templates inconsistent and fail open; `placeholder` key heuristic | `.env.example:22,46` vs `apps/web/.env.example:2`; `server.ts:732,848,892` | Zod env schema with production rules; `PAYMENTS_MODE=paystack\|disabled` |
| M-4 | Money | Whole-naira `number`; kobo only at the Paystack edge; no currency on orders | `domain/src/money.ts:1-6`; `*_ngn` columns; `server.ts:773,861` | `{amountMinor, currency}` everywhere, converted only when formatting |
| M-5 | Contracts | API responses don't match domain types and are not validated (`fetchApi` uses `as T`) | `http-repositories.ts:45`; finance, analytics, settings and audit shapes (`server.ts:1462-1489` vs `domain/admin-dashboard.ts:104-149`); addresses (`server.ts:1049-1068`) | Zod parse in `fetchApi`; fix the shapes; add contract tests |
| M-6 | Domain | API never imports `@mealhrs/contracts` | `apps/api/package.json` dependency only | Use the shared schemas (with H-8) |
| M-7 | Fake success | Support, dispute and review "submit" sends nothing; preview toggles visible to customers | `dispute-view.tsx:220-221`, `support-view.tsx:228`, `review-view.tsx:201-202`, `orders-view.tsx:18`, `notifications-list.tsx:10-11` | Disable and label "Not available yet"; hide the toggles in production |
| M-8 | Honesty | "No charge was made" shown after any verify error | `payment-result-view.tsx:53-55,74` | "We couldn't confirm your payment yet; don't pay again" |
| M-9 | Checkout | "Recheck order" only flips a flag; delivery note never sent; "Preview address state" label visible; address not tied to the area | `checkout-view.tsx:225,282,313-322,367-371,422-425,487` | Fold into the server quote (C-3) |
| M-10 | Errors | Outages show as 404 or empty; no `error.tsx`/`loading.tsx` in vendor/admin; the dashboard is fetched 3× per vendor navigation | `orders/page.tsx:3`, `checkout/page.tsx:36,42`, vendor `orders/page.tsx:7`, `http-repositories.ts:28` | Error state with retry; React `cache()` |
| M-11 | Routing | Unknown dish or drop IDs fall back to fixture vendor data | `dishes/[dishId]/page.tsx:14-18`, `drops/[dropId]` | Use `notFound()` / an error state |
| M-12 | Discovery | Hard-coded "Verified", "Accepting orders", "Serving Ikotun now"; dead filters and Clear buttons | `search/results/page.tsx`, `search/page.tsx`, `categories/[slug]/page.tsx` | Render from data; remove the dead controls |
| M-13 | Vendor copy | "Pausing stops checkout immediately", "Funds are disbursed directly…" | `vendor-settings-view.tsx:~376`, `vendor-earnings-view.tsx:241,433,452` | Reword as future or preview |
| M-14 | A11y | Admin custom modal has no Escape, focus trap or return focus; unassociated labels | `admin-operations.tsx:1143-1190,691,853,883`; `admin-governance.tsx:~466,954` | Reuse the Radix Dialog and `Field` |
| M-15 | A11y | Reels autoplay ignores reduced motion; "Reduce motion" setting does nothing; no announcement on add-to-cart; order tabs lack tabpanels | `reels-feed.tsx:74`, `settings-screen.tsx:63`, `dish-controls.tsx:57`, `orders-view.tsx:18` | `prefers-reduced-motion` gate, `aria-live`, proper tabs |
| M-16 | Tests | Admin e2e asserts strings removed from `src`; e2e runs only `next dev` in mock mode; failing storefront unit test | `e2e/admin-routes.spec.ts:31-45`; `playwright.config.ts`; `vendor-storefront-profile.test.tsx:115` | Restore the honest labels (don't edit the spec); update the stale unit test to `role="tab"`; add an HTTP-mode e2e on a production build |
| M-17 | Legal (VAT) | No VAT on commission or service charge; no tax receipt or statement | grep: no VAT or tax anywhere | VAT fields and a receipt with TIN — needs tax counsel |
| M-18 | Legal (allergens) | Allergens optional; empty list hidden; Meal Drop pages show none | `dish-controls.tsx:54`, `drop-controls.tsx` | Explicit "contains / none declared" choice; show "Not declared" when empty |
| M-19 | Legal (age) | No restricted-category rule or age gate | `domain/src/catalog.ts` | Block restricted categories behind `FEATURE_RESTRICTED_GOODS=false` |
| M-20 | Privacy | Home-kitchen pickup address shown publicly | `vendor-storefront-profile.tsx:24`; spec `:418` says reveal after the order | Serve it only on a confirmed pickup order |
| M-21 | Money | Commission (15%) and service charge hard-coded; `packagingFeeNgn` column holds the service charge | `vendor-earnings-view.tsx:203`, `schema.ts:87` | Admin-configured commission with an effective date — owner decision |
| M-22 | Tooling | `turbo` cannot run any task in this container; non-web packages "lint" with `tsc` | Baseline logs | Confirm in CI; add ESLint to the API and packages or rename the scripts |

## Low

| ID | Area | Title | Evidence | Fix |
| --- | --- | --- | --- | --- |
| L-1 | API | `JSON.parse` on DB text in every response; unchecked `cursor` | `server.ts:101,138,149-150,190-191` | jsonb with query schemas |
| L-2 | Data | Line items are an opaque JSON string with no price snapshot | `schema.ts:95`, `server.ts:754` | `order_items` table (with C-3) |
| L-3 | Admin | Notifications links to the customer page; hard-coded address in the order modal; audit log held in client state | `admin-shell.tsx:79`, `admin-operations.tsx:650`, `admin-activity-context.tsx:129-165` | Fix the link; use real data; label the log as preview |
| L-4 | Privacy | No cookie or marketing consent mechanism (only functional cookies today) | `customer-context.tsx:50,55` | Mention cookies in the notice now; consent banner before any analytics |
| L-5 | Docs | Stale counts and versions (Next 15, 21/30 API tests, 62 e2e) | `validation-plan.md:11,12,102,111`, `team-status.md:10` | Regenerate from real runs |
| L-6 | Docs | Spec recommends NestJS; repo uses Fastify with no decision record | `mealHrs_Production.md:1469` | One-line ADR |

## Docs vs reality — key mismatches

- README and the status docs say "frontend-only / no payment gateway". In fact `apps/api` runs Postgres or PGlite and calls Paystack live (H-27).
- `validation-plan.md` claims OTP/JWT, reviews, cart, vendor-order and bank-resolve endpoints, a settlement ledger and "zero embedded passwords". None of these exist, and there is an embedded webhook secret (H-27, C-5).
- The spec rules out wallet and escrow in V1, but the API and UI expose escrow and instant settlement (C-9).
- AGENTS.md forbids feature UI from calling mocks or transport directly. Checkout, verify and the admin context all do (H-17, H-19).
- `team-status.md` claims 62 Playwright checks passed. The admin spec no longer matches the UI (M-16).

## Owner decisions surfaced so far

1. Auth approach: phone OTP built in-house vs a managed provider (C-1).
2. Settlement model: Paystack Split/Subaccounts vs platform payouts (needs counsel; C-9).
3. Commission, service charge and VAT treatment (M-17, M-21).
4. Refund and cancellation policy text, especially for Meal Drops (H-26, C-10).
5. Food-hygiene requirements for home kitchens (counsel; H-25).
6. Retention schedule, DPO and NDPC registration (counsel; H-24).
