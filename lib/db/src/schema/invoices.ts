import {
  sqliteTable,
  text,
  integer,
  real,
  index,
} from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const invoicesTable = sqliteTable(
  "invoices",
  {
    id: text("id").primaryKey(),
    invoiceNumber: text("invoice_number").notNull().unique(),
    clientId: text("client_id"),
    jobId: text("job_id"),
    quoteId: text("quote_id"),
    subcontractorId: text("subcontractor_id"),
    subtotal: real("subtotal").notNull().default(0),
    labourAmount: real("labour_amount"),
    materialsAmount: real("materials_amount"),
    vatRate: real("vat_rate").notNull().default(0.2),
    reverseCharge: integer("reverse_charge", { mode: "boolean" })
      .notNull()
      .default(false),
    vatAmount: real("vat_amount").notNull().default(0),
    totalAmount: real("total_amount").notNull().default(0),
    lineItems: text("line_items").notNull().default("[]"),
    status: text("status").notNull().default("draft"),
    issuedDate: text("issued_date").notNull(),
    dueDate: text("due_date"),
    paidAt: integer("paid_at", { mode: "timestamp_ms" }),
    notes: text("notes"),
    cisDeduction: real("cis_deduction"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("invoices_client_id_idx").on(table.clientId),
    index("invoices_job_id_idx").on(table.jobId),
    index("invoices_subcontractor_id_idx").on(table.subcontractorId),
    index("invoices_status_idx").on(table.status),
  ],
);

export const insertInvoiceSchema = createInsertSchema(invoicesTable).omit({
  createdAt: true,
});
export type InsertInvoice = z.infer<typeof insertInvoiceSchema>;
export type Invoice = typeof invoicesTable.$inferSelect;
