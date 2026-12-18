import {
  sqliteTable,
  text,
  integer,
  real,
  index,
} from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const certificatesTable = sqliteTable(
  "certificates",
  {
    id: text("id").primaryKey(),
    certNumber: text("cert_number").notNull().unique(),
    type: text("type").notNull(),
    jobId: text("job_id"),
    clientId: text("client_id"),
    siteAddress: text("site_address"),
    status: text("status").notNull().default("draft"),
    outcome: text("outcome").notNull().default("satisfactory"),
    inspectorName: text("inspector_name"),
    designerName: text("designer_name"),
    constructorName: text("constructor_name"),
    qsName: text("qs_name"),
    testEquipmentId: text("test_equipment_id"),
    testEquipmentSerial: text("test_equipment_serial"),
    inspectionDate: text("inspection_date"),
    nextInspectionDate: text("next_inspection_date"),
    partPNotifiable: integer("part_p_notifiable", { mode: "boolean" })
      .notNull()
      .default(false),
    partPNotified: integer("part_p_notified", { mode: "boolean" })
      .notNull()
      .default(false),
    partPNotifiedDate: text("part_p_notified_date"),
    partPRef: text("part_p_ref"),
    supplyType: text("supply_type"),
    earthingArrangement: text("earthing_arrangement"),
    zeValue: real("ze_value"),
    pfcValue: real("pfc_value"),
    circuitCount: integer("circuit_count"),
    c1Count: integer("c1_count").notNull().default(0),
    c2Count: integer("c2_count").notNull().default(0),
    c3Count: integer("c3_count").notNull().default(0),
    fiCount: integer("fi_count").notNull().default(0),
    observations: text("observations").notNull().default("[]"),
    distributionBoards: text("distribution_boards").notNull().default("[]"),
    circuits: text("circuits").notNull().default("[]"),
    schedules: text("schedules").notNull().default("[]"),
    extentAndLimitations: text("extent_and_limitations"),
    notes: text("notes"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("certificates_job_id_idx").on(table.jobId),
    index("certificates_client_id_idx").on(table.clientId),
    index("certificates_test_equipment_id_idx").on(table.testEquipmentId),
    index("certificates_status_idx").on(table.status),
  ],
);

export const insertCertificateSchema = createInsertSchema(
  certificatesTable,
).omit({
  createdAt: true,
});
export type InsertCertificate = z.infer<typeof insertCertificateSchema>;
export type Certificate = typeof certificatesTable.$inferSelect;
