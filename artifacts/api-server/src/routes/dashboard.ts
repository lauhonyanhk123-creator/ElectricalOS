import { Hono } from "hono";
import {
  jobsTable,
  invoicesTable,
  documentsTable,
  subcontractorsTable,
  equipmentTable,
  certificatesTable,
} from "@workspace/db";
import { inArray, sql } from "drizzle-orm";
import { getUserRole } from "../lib/auth.js";
import {
  canElectricianViewDocument,
  getAssignedJobIds,
} from "../lib/jobAccess.js";
import { computeDocStatus } from "./documents.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

router.get("/dashboard", async (c) => {
  const db = c.get("db");
  const isFieldOnly = getUserRole(c) === "electrician";
  const assignedIds = isFieldOnly
    ? [...(await getAssignedJobIds(db, c.get("userId")))]
    : [];
  const assignedSet = new Set(assignedIds);

  const [jobStats] =
    isFieldOnly && assignedIds.length === 0
      ? [{ activeJobs: 0, totalJobValue: 0, pendingQuotes: 0 }]
      : await db
          .select({
            activeJobs: sql<number>`count(*) filter (where ${jobsTable.status} = 'active')`,
            totalJobValue: sql<number>`coalesce(sum(${jobsTable.value}) filter (where ${jobsTable.status} = 'active'), 0)`,
            pendingQuotes: sql<number>`count(*) filter (where ${jobsTable.status} = 'quoted')`,
          })
          .from(jobsTable)
          .where(isFieldOnly ? inArray(jobsTable.id, assignedIds) : undefined);

  const [invoiceStats] = isFieldOnly
    ? [{ outstandingAmount: 0, overdueInvoices: 0, revenuePaid: 0 }]
    : await db
        .select({
          outstandingAmount: sql<number>`coalesce(sum(${invoicesTable.totalAmount}) filter (where ${invoicesTable.status} in ('sent', 'overdue')), 0)`,
          overdueInvoices: sql<number>`count(*) filter (where ${invoicesTable.status} = 'overdue')`,
          revenuePaid: sql<number>`coalesce(sum(${invoicesTable.totalAmount}) filter (where ${invoicesTable.status} = 'paid'), 0)`,
        })
        .from(invoicesTable);

  const allDocs = await db
    .select({
      status: documentsTable.status,
      expiryDate: documentsTable.expiryDate,
      visibility: documentsTable.visibility,
      relatedTo: documentsTable.relatedTo,
      relatedId: documentsTable.relatedId,
    })
    .from(documentsTable);
  const visibleDocs = isFieldOnly
    ? allDocs.filter((d) => canElectricianViewDocument(d, assignedSet))
    : allDocs;
  let docAlerts = 0;
  for (const d of visibleDocs) {
    const liveStatus = d.expiryDate ? computeDocStatus(d.expiryDate) : d.status;
    if (liveStatus === "expired" || liveStatus === "expiring_soon") {
      docAlerts += 1;
    }
  }

  const [subStats] = isFieldOnly
    ? [{ activeSubcons: 0 }]
    : await db
        .select({
          activeSubcons: sql<number>`count(*) filter (where ${subcontractorsTable.active})`,
        })
        .from(subcontractorsTable);

  const [equipStats] = await db
    .select({ equipmentCount: sql<number>`count(*)` })
    .from(equipmentTable);

  const equipDates = await db
    .select({
      calibrationDue: equipmentTable.calibrationDue,
      patDue: equipmentTable.patDue,
      serviceDue: equipmentTable.serviceDue,
      motDue: equipmentTable.motDue,
      thoroughExamDue: equipmentTable.thoroughExamDue,
    })
    .from(equipmentTable);

  const horizon = new Date();
  horizon.setDate(horizon.getDate() + 30);
  const horizonIso = horizon.toISOString().split("T")[0];
  let calibrationAlerts = 0;
  for (const row of equipDates) {
    const dueDates = [
      row.calibrationDue,
      row.patDue,
      row.serviceDue,
      row.motDue,
      row.thoroughExamDue,
    ].filter((d): d is string => Boolean(d));
    if (dueDates.some((d) => d <= horizonIso)) {
      calibrationAlerts += 1;
    }
  }

  const [certStats] =
    isFieldOnly && assignedIds.length === 0
      ? [{ certificatesIssued: 0, unsatisfactoryCerts: 0, partPPending: 0 }]
      : await db
          .select({
            certificatesIssued: sql<number>`count(*) filter (where ${certificatesTable.status} = 'issued')`,
            unsatisfactoryCerts: sql<number>`count(*) filter (where ${certificatesTable.outcome} = 'unsatisfactory')`,
            partPPending: sql<number>`count(*) filter (where ${certificatesTable.partPNotifiable} = 1 and ${certificatesTable.partPNotified} = 0)`,
          })
          .from(certificatesTable)
          .where(
            isFieldOnly
              ? inArray(certificatesTable.jobId, assignedIds)
              : undefined,
          );

  return c.json({
    activeJobs: jobStats?.activeJobs ?? 0,
    outstandingAmount: isFieldOnly ? 0 : (invoiceStats?.outstandingAmount ?? 0),
    pendingQuotes: isFieldOnly ? 0 : (jobStats?.pendingQuotes ?? 0),
    docAlerts,
    overdueInvoices: isFieldOnly ? 0 : (invoiceStats?.overdueInvoices ?? 0),
    totalJobValue: isFieldOnly ? 0 : (jobStats?.totalJobValue ?? 0),
    revenuePaid: isFieldOnly ? 0 : (invoiceStats?.revenuePaid ?? 0),
    activeSubcons: isFieldOnly ? 0 : (subStats?.activeSubcons ?? 0),
    equipmentCount: equipStats?.equipmentCount ?? 0,
    certificatesIssued: certStats?.certificatesIssued ?? 0,
    unsatisfactoryCerts: certStats?.unsatisfactoryCerts ?? 0,
    calibrationAlerts,
    partPPending: certStats?.partPPending ?? 0,
  });
});

export default router;
