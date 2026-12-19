import {
  sqliteTable,
  text,
  integer,
  real,
  index,
} from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const timesheetsTable = sqliteTable(
  "timesheets",
  {
    id: text("id").primaryKey(),
    jobId: text("job_id"),
    userId: text("user_id"),
    workerName: text("worker_name").notNull(),
    workDate: text("work_date").notNull(),
    hoursWorked: real("hours_worked").notNull().default(8),
    overtimeHours: real("overtime_hours").notNull().default(0),
    dayRate: real("day_rate"),
    cost: real("cost"),
    description: text("description"),
    status: text("status").notNull().default("pending"),
    approvedBy: text("approved_by"),
    approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
    queryReason: text("query_reason"),
    createdBy: text("created_by"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("timesheets_job_id_idx").on(table.jobId),
    index("timesheets_user_id_idx").on(table.userId),
    index("timesheets_work_date_idx").on(table.workDate),
    index("timesheets_status_idx").on(table.status),
  ],
);

export const insertTimesheetSchema = createInsertSchema(timesheetsTable).omit({
  createdAt: true,
});
export type InsertTimesheet = z.infer<typeof insertTimesheetSchema>;
export type TimesheetRow = typeof timesheetsTable.$inferSelect;
