import { and, eq } from "drizzle-orm";
import type { Database } from "@workspace/db";
import { jobAssignmentsTable } from "@workspace/db";

/**
 * Return the set of job IDs assigned to a given user (used to scope
 * field electricians strictly to their assigned jobs).
 */
export async function getAssignedJobIds(
  db: Database,
  userId: string | undefined,
): Promise<Set<string>> {
  if (!userId) return new Set();
  const rows = await db
    .select({ jobId: jobAssignmentsTable.jobId })
    .from(jobAssignmentsTable)
    .where(eq(jobAssignmentsTable.userId, userId));
  return new Set(rows.map((r) => r.jobId));
}

/** Check whether a specific user is assigned to a specific job. */
export async function isAssignedToJob(
  db: Database,
  userId: string | undefined,
  jobId: string | null | undefined,
): Promise<boolean> {
  if (!userId || !jobId) return false;
  const [row] = await db
    .select({ jobId: jobAssignmentsTable.jobId })
    .from(jobAssignmentsTable)
    .where(
      and(
        eq(jobAssignmentsTable.jobId, jobId),
        eq(jobAssignmentsTable.userId, userId),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Returns whether an electrician is allowed to read a document record based on
 * its visibility setting and their assigned jobs.
 */
export function canElectricianViewDocument(
  doc: {
    visibility?: string | null;
    relatedTo?: string | null;
    relatedId?: string | null;
  },
  assignedJobIds: Set<string>,
): boolean {
  if (doc.visibility === "company") return true;
  if (
    doc.visibility === "assigned_job" &&
    doc.relatedTo === "job" &&
    doc.relatedId &&
    assignedJobIds.has(doc.relatedId)
  ) {
    return true;
  }
  return false;
}
