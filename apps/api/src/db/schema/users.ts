import { pgTable, text, varchar, timestamp, integer, boolean, index } from "drizzle-orm/pg-core";
import { vendorsTable } from "./vendors";

export const usersTable = pgTable("users", {
  id: varchar("id", { length: 128 }).primaryKey(),
  name: text("name").notNull(),
  // Phone (E.164) is the sign-in identity; email is optional (0002).
  email: text("email").unique(),
  phone: text("phone"),
  role: text("role").notNull().default("customer"), // CHECK: 'customer' | 'vendor' | 'admin'
  status: text("status").notNull().default("active"), // CHECK: 'active' | 'restricted'
  joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
  // Set for vendor-role users: the kitchen they operate (0001_sessions.sql).
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id),
});

// Phone sign-in codes; only sha256(phone:code) is stored (0002).
export const otpCodesTable = pgTable(
  "otp_codes",
  {
    id: varchar("id", { length: 128 }).primaryKey(),
    phone: text("phone").notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("otp_codes_phone_created_idx").on(t.phone, t.createdAt)],
);

export const addressesTable = pgTable(
  "addresses",
  {
    id: varchar("id", { length: 128 }).primaryKey(),
    userId: varchar("user_id", { length: 128 }).references(() => usersTable.id, { onDelete: "cascade" }).notNull(),
    label: text("label").notNull(),
    line1: text("line1").notNull(),
    areaId: varchar("area_id", { length: 128 }).notNull(),
    areaName: text("area_name").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("addresses_user_id_idx").on(t.userId)],
);
