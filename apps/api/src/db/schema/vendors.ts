import { pgTable, text, varchar, integer, boolean, bigint, timestamp } from "drizzle-orm/pg-core";

export const vendorsTable = pgTable("vendors", {
  id: varchar("id", { length: 128 }).primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  handle: text("handle").notNull(),
  description: text("description").notNull(),
  publicArea: text("public_area").notNull(),
  state: text("state").notNull().default("Lagos"),
  category: text("category").notNull(),
  verified: boolean("verified").notNull().default(false),
  rating: text("rating"), // null until real reviews exist (0003)
  reviewCount: integer("review_count").notNull().default(0),
  avatarUrl: text("avatar_url").notNull(),
  coverUrl: text("cover_url").notNull(),
  acceptsOrders: boolean("accepts_orders").notNull().default(true),
  fulfillmentModes: text("fulfillment_modes").notNull().default('["delivery","pickup"]'),
  status: text("status").notNull().default("pending_review"), // CHECK: 'approved' | 'pending_review' | 'paused'
  cacNumber: text("cac_number"),
  bankName: text("bank_name"),
  // Legacy plaintext: always NULL once encryptLegacyBankDetails() has run (0021). Never read or write it.
  accountNumber: text("account_number"),
  // LEG-07: AES-256-GCM ciphertext (services/crypto.ts); only the last 4 digits ever leave the API.
  accountNumberCiphertext: text("account_number_ciphertext"),
  accountNumberLast4: text("account_number_last4"),
  accountName: text("account_name"),
  kitchenAddress: text("kitchen_address"),
  hygieneCertNumber: text("hygiene_cert_number"),
  // Set only when an admin has checked the certificate evidence.
  hygieneCertVerifiedAt: timestamp("hygiene_cert_verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  // Storefront settings (0020). whatsappPhone is E.164; pickupAddress is shared only for confirmed pickups.
  whatsappPhone: text("whatsapp_phone"),
  pickupAddress: text("pickup_address"),
  pickupWindowNote: text("pickup_window_note"),
  specialClosureNote: text("special_closure_note"),
});

export const vendorDeliveryZonesTable = pgTable("vendor_delivery_zones", {
  id: varchar("id", { length: 128 }).primaryKey(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  areaId: varchar("area_id", { length: 128 }).notNull(),
  name: text("name").notNull(),
  state: text("state").notNull().default("Lagos"),
  enabled: boolean("enabled").notNull().default(true),
  deliveryFeeKobo: bigint("delivery_fee_kobo", { mode: "number" }).notNull().default(80000),
  estimate: text("estimate").notNull().default("35–50 min"),
  minimumOrderKobo: bigint("minimum_order_kobo", { mode: "number" }).notNull().default(0),
  immediateEnabled: boolean("immediate_enabled").notNull().default(true),
  scheduledEnabled: boolean("scheduled_enabled").notNull().default(true),
});
