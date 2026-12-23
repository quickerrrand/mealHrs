import { randomUUID } from "node:crypto";
import { pgTable, text, varchar, integer, bigint, boolean, timestamp, uuid, char, jsonb } from "drizzle-orm/pg-core";
import type { FulfillmentStatus, OrderStatus, PaymentStatus } from "@mealhrs/domain";
import { usersTable } from "./users";
import { vendorsTable } from "./vendors";
import { mealDropsTable } from "./catalog";

/** Money columns are integer kobo; statuses use the domain vocab and are CHECK-constrained (0011_orders_money.sql). */
export const ordersTable = pgTable("orders", {
  id: varchar("id", { length: 128 }).primaryKey(),
  reference: text("reference").notNull().unique(),
  customerId: varchar("customer_id", { length: 128 }).references(() => usersTable.id).notNull(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  vendorName: text("vendor_name").notNull(),
  areaId: varchar("area_id", { length: 128 }),
  orderingMode: text("ordering_mode").$type<"immediate" | "meal_drop">().notNull().default("immediate"),
  mealDropId: varchar("meal_drop_id", { length: 128 }).references(() => mealDropsTable.id),
  fulfillmentMode: text("fulfillment_mode").$type<"delivery" | "pickup">().notNull(),
  orderStatus: text("order_status").$type<OrderStatus>().notNull().default("pending_vendor"),
  paymentStatus: text("payment_status").$type<PaymentStatus>().notNull().default("pending"),
  fulfillmentStatus: text("fulfillment_status").$type<FulfillmentStatus>().notNull().default("scheduled"),
  currency: char("currency", { length: 3 }).notNull().default("NGN"),
  subtotalKobo: bigint("subtotal_kobo", { mode: "number" }).notNull(),
  deliveryFeeKobo: bigint("delivery_fee_kobo", { mode: "number" }).notNull(),
  serviceFeeKobo: bigint("service_fee_kobo", { mode: "number" }).notNull(),
  tipKobo: bigint("tip_kobo", { mode: "number" }).notNull().default(0),
  totalKobo: bigint("total_kobo", { mode: "number" }).notNull(),
  cutlery: boolean("cutlery").notNull().default(false),
  deliveryAddress: text("delivery_address"),
  deliveryNote: text("delivery_note"),
  fulfillmentWindow: text("fulfillment_window").notNull().default(""),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone"),
  paymentProvider: text("payment_provider").$type<"paystack" | "simulator">(),
  paymentReference: text("payment_reference").unique(),
  idempotencyKey: uuid("idempotency_key"),
  pickupCode: text("pickup_code"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type SelectedOptionSnapshot = { name: string; value: string; priceDeltaKobo: number };

export const orderItemsTable = pgTable("order_items", {
  id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
  orderId: varchar("order_id", { length: 128 }).references(() => ordersTable.id).notNull(),
  offerId: text("offer_id"),
  dishId: varchar("dish_id", { length: 128 }),
  name: text("name").notNull(),
  imageUrl: text("image_url").notNull().default(""),
  quantity: integer("quantity").notNull(),
  unitKobo: bigint("unit_kobo", { mode: "number" }).notNull(),
  lineKobo: bigint("line_kobo", { mode: "number" }).notNull(),
  options: jsonb("options").$type<SelectedOptionSnapshot[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Append-only (DB trigger rejects UPDATE/DELETE). */
export const orderEventsTable = pgTable("order_events", {
  id: varchar("id", { length: 128 }).primaryKey().$defaultFn(randomUUID),
  orderId: varchar("order_id", { length: 128 }).references(() => ordersTable.id).notNull(),
  type: text("type").notNull(),
  detail: text("detail").notNull().default(""),
  actorId: varchar("actor_id", { length: 128 }),
  actorRole: text("actor_role").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
