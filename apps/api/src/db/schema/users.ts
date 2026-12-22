import { pgTable, text, varchar, timestamp } from "drizzle-orm/pg-core";
import { vendorsTable } from "./vendors";

export const usersTable = pgTable("users", {
  id: varchar("id", { length: 128 }).primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone"),
  role: text("role").notNull().default("customer"), // 'customer' | 'vendor' | 'admin'
  status: text("status").notNull().default("active"), // 'active' | 'restricted'
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
  // Set for vendor-role users: the kitchen they operate (0001_sessions.sql).
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id),
});
