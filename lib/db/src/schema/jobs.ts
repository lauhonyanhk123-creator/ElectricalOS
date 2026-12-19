import {
  sqliteTable,
  text,
  integer,
  real,
  index,
  primaryKey,
} from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { userTable } from "./auth";

export const jobsTable = sqliteTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    jobNumber: text("job_number").notNull().unique(),
    title: text("title").notNull(),
    clientId: text("client_id"),
    type: text("type"),
    siteAddress: text("site_address"),
    value: real("value"),
    startDate: text("start_date"),
    endDate: text("end_date"),
    status: text("status").notNull().default("enquiry"),
    progressPercent: integer("progress_percent").notNull().default(0),
    description: text("description"),
    leadElectrician: text("lead_electrician"),
    engineerCount: integer("engineer_count"),
    partPNotifiable: integer("part_p_notifiable", { mode: "boolean" })
      .notNull()
      .default(false),
    dnoNotificationRef: text("dno_notification_ref"),
    supplyType: text("supply_type"),
    certificateRequired: text("certificate_required"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("jobs_client_id_idx").on(table.clientId),
    index("jobs_status_idx").on(table.status),
  ],
);

export const insertJobSchema = createInsertSchema(jobsTable).omit({
  createdAt: true,
});
export type InsertJob = z.infer<typeof insertJobSchema>;
export type Job = typeof jobsTable.$inferSelect;

export const jobAssignmentsTable = sqliteTable(
  "job_assignments",
  {
    jobId: text("job_id")
      .notNull()
      .references(() => jobsTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    assignedAt: integer("assigned_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.jobId, table.userId] }),
    index("job_assignments_user_id_idx").on(table.userId),
  ],
);
export type JobAssignment = typeof jobAssignmentsTable.$inferSelect;
