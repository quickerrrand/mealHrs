# Decision log

Short records of choices that differ from the target spec or are not obvious from the code. Add new entries at the bottom.

| # | Decision | Why | Revisit when |
| --- | --- | --- | --- |
| 1 | **Fastify** for the API instead of NestJS (spec recommends NestJS). | Already built and tested; small, fast, typed plugins; no DI framework needed at this size. | The team grows and wants Nest's module/DI conventions. |
| 2 | **Custom SQL migration runner** (`apps/api/src/db/migrate.ts`, numbered `.sql` files, `schema_migrations` table) instead of drizzle-kit migrate. | Same runner works on Postgres and PGlite; plain SQL is reviewable; each file runs in a transaction. Applied files are never edited. | We need down-migrations or multi-instance migration locking. |
| 3 | **Phone OTP with server-side sessions** (hashed random token in `sessions`, 30 days) instead of JWTs. | Revocable on logout; nothing sensitive in the token; Nigerian users sign in by phone. | We need stateless auth across many services. |
| 4 | **Paystack redirect checkout with server pricing.** The API computes the total, creates the order, initialises the transaction, and confirms payment only from a signed webhook or server-side verify. | The client cannot set prices or mark orders paid. | We add inline/card-on-file payments. |
| 5 | **Money stored as integer kobo** with an explicit currency; domain `Money` stays whole naira for display. | No float rounding in totals, fees, refunds, or ledger. | Non-whole-naira prices appear (then move domain `Money` to minor units). |
| 6 | **Payouts and restricted goods ship behind flags that default off** (`FEATURE_PAYOUTS`, `FEATURE_RESTRICTED_GOODS`). | Both need legal/licensing sign-off before use. | Legal and finance approve; flip per environment, never in code. |
| 7 | **Root scripts use `pnpm -r` instead of Turborepo.** | Turbo could not spawn tasks where pnpm 12's shebang-less bin shim was first on `PATH` (`Exec format error`); `pnpm -r` runs the same tasks in dependency order. | Build times need task caching. |
