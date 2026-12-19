import {
  sqliteTable,
  text,
  integer,
  real,
  index,
} from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const quotesTable = sqliteTable(
  "quotes",
  {
    id: text("id").primaryKey(),
    quoteNumber: text("quote_number").notNull().unique(),
    clientId: text("client_id"),
    jobId: text("job_id"),
    title: text("title"),
    status: text("status").notNull().default("draft"),
    subtotal: real("subtotal").notNull().default(0),
    vatRate: real("vat_rate").notNull().default(0.2),
    reverseCharge: integer("reverse_charge", { mode: "boolean" })
      .notNull()
      .default(false),
    vatAmount: real("vat_amount").notNull().default(0),
    totalAmount: real("total_amount").notNull().default(0),
    validUntil: text("valid_until"),
    notes: text("notes"),
    sentAt: integer("sent_at", { mode: "timestamp_ms" }),
    shareToken: text("share_token").unique(),
    shareTokenExpiresAt: integer("share_token_expires_at", {
      mode: "timestamp_ms",
    }),
    approvedByName: text("approved_by_name"),
    approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
    declineReason: text("decline_reason"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("quotes_client_id_idx").on(table.clientId),
    index("quotes_job_id_idx").on(table.jobId),
    index("quotes_status_idx").on(table.status),
  ],
);

export const lineItemsTable = sqliteTable(
  "line_items",
  {
    id: text("id").primaryKey(),
    quoteId: text("quote_id").notNull(),
    description: text("description").notNull(),
    quantity: real("quantity").notNull().default(0),
    unit: text("unit").notNull().default("No"),
    unitPrice: real("unit_price").notNull().default(0),
    total: real("total").notNull().default(0),
  },
  (table) => [index("line_items_quote_id_idx").on(table.quoteId)],
);

export const insertQuoteSchema = createInsertSchema(quotesTable).omit({
  createdAt: true,
});
export const insertLineItemSchema = createInsertSchema(lineItemsTable);
export type InsertQuote = z.infer<typeof insertQuoteSchema>;
export type InsertLineItem = z.infer<typeof insertLineItemSchema>;
export type Quote = typeof quotesTable.$inferSelect;
export type LineItem = typeof lineItemsTable.$inferSelect;
