import { pgTable, primaryKey, text, varchar, integer, bigint, timestamp, jsonb } from "drizzle-orm/pg-core";
import type { MediaAsset, WeeklyMealPlan } from "@mealhrs/domain";
import type { WeeklyPlanDayInput } from "@mealhrs/contracts";
import { usersTable } from "./users";
import { vendorsTable } from "./vendors";

/* Stored vendor posts and their social rows, and weekly meal plans (0030). */

export type PostStatus = "draft" | "scheduled" | "published" | "hidden";

export const postsTable = pgTable("posts", {
  id: varchar("id", { length: 160 }).primaryKey(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  caption: text("caption").notNull(),
  media: jsonb("media").$type<MediaAsset>().notNull(),
  linkedOfferId: varchar("linked_offer_id", { length: 160 }),
  status: text("status").$type<PostStatus>().notNull().default("draft"),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  hiddenAt: timestamp("hidden_at", { withTimezone: true }),
  hiddenReason: text("hidden_reason"),
  hiddenBy: varchar("hidden_by", { length: 128 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const postLikesTable = pgTable(
  "post_likes",
  {
    userId: varchar("user_id", { length: 128 }).references(() => usersTable.id).notNull(),
    postId: varchar("post_id", { length: 160 }).references(() => postsTable.id).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.postId] })],
);

export const postCommentsTable = pgTable("post_comments", {
  id: varchar("id", { length: 128 }).primaryKey(),
  postId: varchar("post_id", { length: 160 }).references(() => postsTable.id).notNull(),
  userId: varchar("user_id", { length: 128 }).references(() => usersTable.id).notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const commentReactionsTable = pgTable(
  "comment_reactions",
  {
    userId: varchar("user_id", { length: 128 }).references(() => usersTable.id).notNull(),
    commentId: varchar("comment_id", { length: 128 }).references(() => postCommentsTable.id).notNull(),
    reaction: text("reaction").$type<"like" | "love">().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.commentId] })],
);

export const weeklyPlansTable = pgTable("weekly_plans", {
  id: varchar("id", { length: 128 }).primaryKey(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  imageUrl: text("image_url").notNull(),
  weeklyPriceKobo: bigint("weekly_price_kobo", { mode: "number" }).notNull(),
  currency: text("currency").$type<"NGN">().notNull().default("NGN"),
  capacity: integer("capacity").notNull(),
  enrollmentCutoffHours: integer("enrollment_cutoff_hours").notNull(),
  days: jsonb("days").$type<WeeklyPlanDayInput[]>().notNull(),
  fulfillmentModes: jsonb("fulfillment_modes").$type<("delivery" | "pickup")[]>().notNull(),
  status: text("status").$type<"draft" | "published" | "paused">().notNull().default("draft"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type WeeklyPlanRequestStatus = "requested" | "accepted" | "declined" | "cancelled";

export const weeklyPlanRequestsTable = pgTable("weekly_plan_requests", {
  id: varchar("id", { length: 128 }).primaryKey(),
  planId: varchar("plan_id", { length: 128 }).references(() => weeklyPlansTable.id).notNull(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  customerId: varchar("customer_id", { length: 128 }).references(() => usersTable.id).notNull(),
  startWeek: varchar("start_week", { length: 10 }).notNull(),
  status: text("status").$type<WeeklyPlanRequestStatus>().notNull().default("requested"),
  fulfillmentMode: text("fulfillment_mode").$type<"delivery" | "pickup">().notNull(),
  areaId: varchar("area_id", { length: 128 }),
  deliveryAddress: text("delivery_address"),
  weeklyPriceKobo: bigint("weekly_price_kobo", { mode: "number" }).notNull(),
  currency: text("currency").$type<"NGN">().notNull().default("NGN"),
  planSnapshot: jsonb("plan_snapshot").$type<WeeklyMealPlan>().notNull(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
