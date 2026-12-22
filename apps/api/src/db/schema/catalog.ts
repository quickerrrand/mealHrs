import { pgTable, text, varchar, integer, boolean } from "drizzle-orm/pg-core";
import { vendorsTable } from "./vendors";

export const dishesTable = pgTable("dishes", {
  id: varchar("id", { length: 128 }).primaryKey(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(),
  priceNgn: integer("price_ngn").notNull(),
  imageUrl: text("image_url").notNull(),
  allergens: text("allergens").notNull().default("[]"),
  optionGroups: text("option_groups").notNull().default("[]"),
  isAvailable: boolean("is_available").notNull().default(true),
});

export const mealDropsTable = pgTable("meal_drops", {
  id: varchar("id", { length: 128 }).primaryKey(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  dishId: varchar("dish_id", { length: 128 }).references(() => dishesTable.id).notNull(),
  title: text("title").notNull(),
  batchDate: text("batch_date").notNull(),
  cutoffTime: text("cutoff_time").notNull(),
  portionsMax: integer("portions_max").notNull(),
  portionsReserved: integer("portions_reserved").notNull().default(0),
  status: text("status").notNull().default("open"), // 'scheduled' | 'open' | 'locked' | 'completed'
});
