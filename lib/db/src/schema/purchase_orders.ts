import {
  sqliteTable,
  text,
  integer,
  real,
  index,
} from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const purchaseOrdersTable = sqliteTable(
  "purchase_orders",
  {
    id: text("id").primaryKey(),
    poNumber: text("po_number").notNull().unique(),
    jobId: text("job_id"),
    subcontractorId: text("subcontractor_id"),
    supplier: text("supplier").notNull(),
    description: text("description").notNull(),
    amount: real("amount").notNull().default(0),
    vatRate: real("vat_rate").notNull().default(0.2),
    reverseCharge: integer("reverse_charge", { mode: "boolean" })
      .notNull()
      .default(false),
    vatAmount: real("vat_amount").notNull().default(0),
    totalAmount: real("total_amount").notNull().default(0),
    lineItems: text("line_items").notNull().default("[]"),
    status: text("status").notNull().default("draft"),
    orderDate: text("order_date").notNull(),
    expectedDelivery: text("expected_delivery"),
    deliveryDate: text("delivery_date"),
    notes: text("notes"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("purchase_orders_job_id_idx").on(table.jobId),
    index("purchase_orders_status_idx").on(table.status),
  ],
);

export const insertPurchaseOrderSchema = createInsertSchema(
  purchaseOrdersTable,
).omit({ createdAt: true });
export type InsertPurchaseOrder = z.infer<typeof insertPurchaseOrderSchema>;
export type PurchaseOrderRow = typeof purchaseOrdersTable.$inferSelect;
