import { pgTable, text, varchar, integer, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { vendorsTable } from "./vendors";

export const ordersTable = pgTable("orders", {
  id: varchar("id", { length: 128 }).primaryKey(),
  reference: text("reference").notNull().unique(),
  customerId: varchar("customer_id", { length: 128 }).references(() => usersTable.id).notNull(),
  vendorId: varchar("vendor_id", { length: 128 }).references(() => vendorsTable.id).notNull(),
  vendorName: text("vendor_name").notNull(),
  totalNgn: integer("total_ngn").notNull(),
  subtotalNgn: integer("subtotal_ngn").notNull(),
  deliveryFeeNgn: integer("delivery_fee_ngn").notNull().default(0),
  packagingFeeNgn: integer("packaging_fee_ngn").notNull().default(300),
  fulfillmentMode: text("fulfillment_mode").notNull(), // 'delivery' | 'pickup'
  fulfillmentStatus: text("fulfillment_status").notNull().default("received"), // 'received' | 'preparing' | 'ready' | 'dispatched' | 'delivered'
  paymentStatus: text("payment_status").notNull().default("paid"), // 'pending' | 'paid' | 'failed' | 'refunded'
  deliveryAddress: text("delivery_address").notNull(),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone"),
  paystackReference: text("paystack_reference"),
  items: text("items").notNull().default("[]"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
