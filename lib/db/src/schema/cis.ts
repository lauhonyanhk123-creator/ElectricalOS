import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const cisSubmissionsTable = sqliteTable("cis_submissions", {
  id: text("id").primaryKey(),
  taxMonth: text("tax_month").notNull().unique(),
  periodStart: text("period_start").notNull(),
  periodEnd: text("period_end").notNull(),
  submitted: integer("submitted", { mode: "boolean" }).notNull().default(true),
  submittedAt: integer("submitted_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  submittedBy: text("submitted_by"),
  hmrcReceiptRef: text("hmrc_receipt_ref"),
  nilReturn: integer("nil_return", { mode: "boolean" })
    .notNull()
    .default(false),
  notes: text("notes"),
});

export const insertCisSubmissionSchema =
  createInsertSchema(cisSubmissionsTable);
export type InsertCisSubmission = z.infer<typeof insertCisSubmissionSchema>;
export type CisSubmission = typeof cisSubmissionsTable.$inferSelect;
