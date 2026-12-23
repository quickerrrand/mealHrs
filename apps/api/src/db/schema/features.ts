import { pgTable, primaryKey, text, varchar, smallint, boolean, timestamp, uuid, jsonb } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { vendorsTable } from "./vendors";
import { ordersTable } from "./orders";
import { refundsTable } from "./money";
import { postsTable } from "./content";

/* Phase 4 features (0020–0022): hours, onboarding, reviews, support, social. */

/** Weekly hours in Africa/Lagos time; day 0 = Sunday. close <= open runs past midnight. */
export const vendorOperatingHoursTable = pgTable(
  "vendor_operating_hours",
  {
    vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
    day: smallint("day").notNull(),
    openTime: text("open_time").notNull(),
    closeTime: text("close_time").notNull(),
    closed: boolean("closed").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.vendorId, t.day] })],
);

export type VendorApplicationStatus = "submitted" | "approved" | "rejected" | "changes_requested";

export const vendorApplicationsTable = pgTable("vendor_applications", {
  id: varchar("id", { length: 128 }).primaryKey(),
  userId: varchar("user_id", { length: 128 }).references(() => usersTable.id).notNull(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull().unique(),
  status: text("status").$type<VendorApplicationStatus>().notNull().default("submitted"),
  areaIds: jsonb("area_ids").$type<string[]>().notNull().default([]),
  reviewNote: text("review_note"),
  reviewedBy: varchar("reviewed_by", { length: 128 }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** One verified-purchase review per order. Hidden reviews are excluded from listings and the vendor rating. */
export const reviewsTable = pgTable("reviews", {
  id: varchar("id", { length: 128 }).primaryKey(),
  orderId: varchar("order_id", { length: 128 }).references(() => ordersTable.id).notNull().unique(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  customerId: varchar("customer_id", { length: 128 }).references(() => usersTable.id).notNull(),
  rating: smallint("rating").notNull(),
  comment: text("comment").notNull().default(""),
  hiddenAt: timestamp("hidden_at", { withTimezone: true }),
  hiddenReason: text("hidden_reason"),
  hiddenBy: varchar("hidden_by", { length: 128 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type SupportCategory = "payment" | "order_issue" | "delivery" | "account" | "other";
export type SupportResolution = "refund_full" | "refund_partial" | "no_refund";

export const supportCasesTable = pgTable("support_cases", {
  id: varchar("id", { length: 128 }).primaryKey(),
  userId: varchar("user_id", { length: 128 }).references(() => usersTable.id).notNull(),
  orderId: varchar("order_id", { length: 128 }).references(() => ordersTable.id),
  category: text("category").$type<SupportCategory>().notNull(),
  message: text("message").notNull(),
  status: text("status").$type<"open" | "resolved">().notNull().default("open"),
  resolution: text("resolution").$type<SupportResolution>(),
  resolutionNote: text("resolution_note"),
  refundId: varchar("refund_id", { length: 128 }).references(() => refundsTable.id),
  idempotencyKey: uuid("idempotency_key").unique(),
  resolvedBy: varchar("resolved_by", { length: 128 }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const savedPostsTable = pgTable(
  "saved_posts",
  {
    userId: varchar("user_id", { length: 128 }).references(() => usersTable.id).notNull(),
    postId: varchar("post_id", { length: 160 }).references(() => postsTable.id).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.postId] })],
);

export const vendorFollowsTable = pgTable(
  "vendor_follows",
  {
    userId: varchar("user_id", { length: 128 }).references(() => usersTable.id).notNull(),
    vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.vendorId] })],
);
