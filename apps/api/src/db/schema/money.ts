import { randomUUID } from "node:crypto";
import { pgTable, text, varchar, integer, bigint, timestamp, uuid, char, jsonb } from "drizzle-orm/pg-core";
import { ordersTable } from "./orders";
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

export const outboxTable = pgTable("outbox", {
  id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
  kind: text("kind").$type<"refund.execute" | "order.paid">().notNull(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  payload: jsonb("payload").$type<Record<string, string>>().notNull(),
  status: text("status").$type<"pending" | "processing" | "done" | "failed">().notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: timestamp("available_at", { withTimezone: true }).defaultNow().notNull(),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
