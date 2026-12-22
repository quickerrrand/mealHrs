import { pgTable, index, text, varchar, integer, boolean, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const coverageHubsTable = pgTable("coverage_hubs", {
  areaId: varchar("area_id", { length: 128 }).primaryKey(),
  name: text("name").notNull(),
  state: text("state").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  activeVendors: integer("active_vendors").notNull().default(1),
  customerDemand: text("customer_demand").notNull().default("high"), // 'high' | 'steady' | 'low'
  isAutoDiscovered: boolean("is_auto_discovered").notNull().default(false),
});

export const auditLogsTable = pgTable("audit_logs", {
  id: varchar("id", { length: 128 }).primaryKey(),
  adminName: text("admin_name").notNull(),
  action: text("action").notNull(),
  target: text("target").notNull(),
  category: text("category").notNull(),
  // Append-only: a trigger rejects UPDATE/DELETE (0004).
  timestamp: timestamp("timestamp", { withTimezone: true }).defaultNow().notNull(),
  actorUserId: varchar("actor_user_id", { length: 128 }),
});

export const platformFlagsTable = pgTable("platform_flags", {
  key: text("key").primaryKey(), // 'checkout_frozen'
  enabled: boolean("enabled").notNull().default(false),
  reason: text("reason"),
  updatedBy: varchar("updated_by", { length: 128 }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// Auth sessions: only sha256(token) is stored (0001_sessions.sql).
export const sessionsTable = pgTable(
  "sessions",
  {
    id: varchar("id", { length: 128 }).primaryKey(),
    userId: varchar("user_id", { length: 128 }).references(() => usersTable.id).notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);
