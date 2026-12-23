import { pgTable, text, varchar, integer, boolean, bigint, timestamp } from "drizzle-orm/pg-core";
import { vendorsTable } from "./vendors";

export const dishesTable = pgTable("dishes", {
  id: varchar("id", { length: 128 }).primaryKey(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(),
  priceKobo: bigint("price_kobo", { mode: "number" }).notNull(),
  imageUrl: text("image_url").notNull(),
  allergens: text("allergens"), // JSON array; NULL = not declared (0020)
  optionGroups: text("option_groups").notNull().default("[]"),
  isAvailable: boolean("is_available").notNull().default(true),
  // M-19: blocked at quote time while FEATURE_RESTRICTED_GOODS is off (0010_catalog_kobo.sql).
  restricted: boolean("restricted").notNull().default(false),
  archivedAt: timestamp("archived_at", { withTimezone: true }), // soft delete (0020); archived dishes are never public
});

export const mealDropsTable = pgTable("meal_drops", {
  id: varchar("id", { length: 128 }).primaryKey(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  dishId: varchar("dish_id", { length: 128 }).references(() => dishesTable.id).notNull(),
  title: text("title").notNull(),
  batchDate: text("batch_date").notNull(),
  cutoffTime: text("cutoff_time").notNull(), // display label only
  cutoffAt: timestamp("cutoff_at", { withTimezone: true }), // enforced cutoff; NULL = closed
  portionsMax: integer("portions_max").notNull(),
  portionsReserved: integer("portions_reserved").notNull().default(0), // CHECK <= portions_max
  maxPerOrder: integer("max_per_order").notNull().default(4),
  status: text("status").notNull().default("open"), // CHECK: 'scheduled' | 'open' | 'locked' | 'completed' | 'cancelled'
});
