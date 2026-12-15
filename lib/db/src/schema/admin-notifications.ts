import { index, integer, real, text, timestamp, uniqueIndex, pgTable } from "drizzle-orm/pg-core";

export type AdminNotificationType =
  | "new_order"
  | "payment_successful"
  | "payment_failed"
  | "order_cancelled"
  | "order_status_updated";

export const adminNotificationsTable = pgTable("admin_notifications", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  type: text("type").$type<AdminNotificationType>().notNull(),
  orderId: text("order_id").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  customerName: text("customer_name"),
  orderTotal: real("order_total"),
  orderStatus: text("order_status").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("admin_notifications_order_type_unique").on(table.orderId, table.type),
  index("admin_notifications_created_at_id_idx").on(table.createdAt, table.id),
  index("admin_notifications_unread_idx").on(table.readAt),
]);

export type AdminNotification = typeof adminNotificationsTable.$inferSelect;
