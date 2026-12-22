import { pgTable, text, varchar, integer, boolean, timestamp } from "drizzle-orm/pg-core";

export const vendorsTable = pgTable("vendors", {
  id: varchar("id", { length: 128 }).primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  handle: text("handle").notNull(),
  description: text("description").notNull(),
  publicArea: text("public_area").notNull(),
  state: text("state").notNull().default("Lagos"),
  category: text("category").notNull(),
  verified: boolean("verified").notNull().default(true),
  rating: text("rating").notNull().default("4.8"),
  reviewCount: integer("review_count").notNull().default(0),
  avatarUrl: text("avatar_url").notNull(),
  coverUrl: text("cover_url").notNull(),
  acceptsOrders: boolean("accepts_orders").notNull().default(true),
  fulfillmentModes: text("fulfillment_modes").notNull().default('["delivery","pickup"]'),
  status: text("status").notNull().default("approved"), // 'approved' | 'pending_review' | 'paused'
  cacNumber: text("cac_number"),
  bankName: text("bank_name"),
  accountNumber: text("account_number"),
  accountName: text("account_name"),
  kitchenAddress: text("kitchen_address"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const vendorDeliveryZonesTable = pgTable("vendor_delivery_zones", {
  id: varchar("id", { length: 128 }).primaryKey(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  areaId: varchar("area_id", { length: 128 }).notNull(),
  name: text("name").notNull(),
  state: text("state").notNull().default("Lagos"),
  enabled: boolean("enabled").notNull().default(true),
  deliveryFeeNgn: integer("delivery_fee_ngn").notNull().default(800),
  estimate: text("estimate").notNull().default("35–50 min"),
  minimumOrderNgn: integer("minimum_order_ngn").notNull().default(0),
  immediateEnabled: boolean("immediate_enabled").notNull().default(true),
  scheduledEnabled: boolean("scheduled_enabled").notNull().default(true),
});
