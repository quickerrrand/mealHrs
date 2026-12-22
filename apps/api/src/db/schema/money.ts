import { randomUUID } from "node:crypto";
import { pgTable, text, varchar, integer, bigint, timestamp, uuid, char, jsonb, date, unique } from "drizzle-orm/pg-core";
import { ordersTable } from "./orders";
import { usersTable } from "./users";
import { vendorsTable } from "./vendors";

/* Payments, refunds, append-only ledger and the outbox (0011_orders_money.sql). All money is integer kobo. */

export const paymentsTable = pgTable("payments", {
  id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
  orderId: varchar("order_id", { length: 128 }).references(() => ordersTable.id).notNull(),
  provider: text("provider").$type<"paystack" | "simulator">().notNull(),
  reference: text("reference").notNull().unique(),
  amountKobo: bigint("amount_kobo", { mode: "number" }).notNull(),
  currency: char("currency", { length: 3 }).notNull().default("NGN"),
  status: text("status").$type<"initializing" | "pending" | "succeeded" | "failed">().notNull().default("initializing"),
  authorizationUrl: text("authorization_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** One row per provider event; UNIQUE(provider, provider_event_id) makes webhook replays no-ops. */
export const paymentEventsTable = pgTable("payment_events", {
  id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
  provider: text("provider").notNull(),
  providerEventId: text("provider_event_id").notNull(),
  eventType: text("event_type").notNull(),
  reference: text("reference"),
  amountKobo: bigint("amount_kobo", { mode: "number" }),
  currency: char("currency", { length: 3 }),
  outcome: text("outcome").notNull().default("received"),
  receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
});

export type RefundStatus = "pending" | "processing" | "processed" | "failed";

export const refundsTable = pgTable("refunds", {
  id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
  orderId: varchar("order_id", { length: 128 }).references(() => ordersTable.id).notNull(),
  amountKobo: bigint("amount_kobo", { mode: "number" }).notNull(),
  currency: char("currency", { length: 3 }).notNull().default("NGN"),
  status: text("status").$type<RefundStatus>().notNull().default("pending"),
  reason: text("reason").notNull(),
  requestedBy: varchar("requested_by", { length: 128 }).notNull(),
  idempotencyKey: uuid("idempotency_key").notNull().unique(),
  providerRefundId: text("provider_refund_id").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Append-only double-entry ledger (DB trigger rejects UPDATE/DELETE). */
export const ledgerEntriesTable = pgTable("ledger_entries", {
  id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
  transactionId: varchar("transaction_id", { length: 128 }).notNull(),
  orderId: varchar("order_id", { length: 128 }).references(() => ordersTable.id),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id),
  refundId: varchar("refund_id", { length: 128 }).references(() => refundsTable.id),
  account: text("account").notNull(),
  direction: text("direction").$type<"debit" | "credit">().notNull(),
  amountKobo: bigint("amount_kobo", { mode: "number" }).notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  memo: text("memo").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** refund.execute calls the provider; the rest fan out in-app notifications (services/notifications.ts). */
export type OutboxKind = "refund.execute" | "order.paid" | "order.transition" | "order.timed_out" | "refund.processed";

export const outboxTable = pgTable("outbox", {
  id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
  kind: text("kind").$type<OutboxKind>().notNull(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  payload: jsonb("payload").$type<Record<string, string>>().notNull(),
  status: text("status").$type<"pending" | "processing" | "done" | "failed">().notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: timestamp("available_at", { withTimezone: true }).defaultNow().notNull(),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/* Notifications, reconciliation runs and draft payouts (0013_worker_notifications_payouts.sql). */

export const notificationsTable = pgTable(
  "notifications",
  {
    id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
    userId: varchar("user_id", { length: 128 }).references(() => usersTable.id).notNull(),
    kind: text("kind").$type<"order_paid" | "order_update" | "refund_processed">().notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    orderId: varchar("order_id", { length: 128 }).references(() => ordersTable.id),
    sourceKey: text("source_key").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique("notifications_source_key_user_id_key").on(t.sourceKey, t.userId)],
);

export const reconciliationRunsTable = pgTable("reconciliation_runs", {
  id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
  runDate: date("run_date").notNull().unique(),
  mode: text("mode").notNull(),
  status: text("status").$type<"running" | "ok" | "mismatches" | "error">().notNull(),
  mismatchCount: integer("mismatch_count").notNull().default(0),
  mismatches: jsonb("mismatches").$type<unknown[]>().notNull().default([]),
  error: text("error"),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const payoutBatchesTable = pgTable("payout_batches", {
  id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
  idempotencyKey: uuid("idempotency_key").notNull().unique(),
  status: text("status").$type<"draft">().notNull().default("draft"),
  totalKobo: bigint("total_kobo", { mode: "number" }).notNull(),
  currency: char("currency", { length: 3 }).notNull().default("NGN"),
  createdBy: varchar("created_by", { length: 128 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const payoutLinesTable = pgTable("payout_lines", {
  id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
  batchId: varchar("batch_id", { length: 128 }).references(() => payoutBatchesTable.id).notNull(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  amountKobo: bigint("amount_kobo", { mode: "number" }).notNull(),
  currency: char("currency", { length: 3 }).notNull().default("NGN"),
  status: text("status").$type<"draft">().notNull().default("draft"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
