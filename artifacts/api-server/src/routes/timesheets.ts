import { Hono } from "hono";
import type { Database } from "@workspace/db";
import { timesheetsTable, jobsTable } from "@workspace/db";
import { and, eq, desc, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { CreateTimesheetInput, UpdateTimesheetInput } from "@workspace/api-zod";
import { getUserRole, requireRole } from "../lib/auth.js";
import { logAudit } from "./audit.js";
import { generateId } from "../lib/generateId.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

const BulkApproveInput = z.object({
  ids: z.array(z.string().min(1)).min(1).max(200),
});

function computeCost(
  hoursWorked: number,
  overtimeHours: number,
  dayRate: number | null,
): number | null {
  if (dayRate == null) return null;
  const hourly = dayRate / 8;
  return (
    Math.round((hoursWorked * hourly + overtimeHours * hourly * 1.5) * 100) /
    100
  );
}

async function enrichTimesheet(
  db: Database,
  row: typeof timesheetsTable.$inferSelect,
) {
  if (!row.jobId) return { ...row, jobNumber: null, jobTitle: null };
  const [job] = await db
    .select({ jobNumber: jobsTable.jobNumber, title: jobsTable.title })
    .from(jobsTable)
    .where(eq(jobsTable.id, row.jobId));
  return {
    ...row,
    jobNumber: job?.jobNumber ?? null,
    jobTitle: job?.title ?? null,
  };
}

router.get("/timesheets", requireRole("electrician"), async (c) => {
  const db = c.get("db");
  const role = getUserRole(c);
  const callerId = c.get("userId");

  const rows =
    role === "electrician" && callerId
      ? await db
          .select()
          .from(timesheetsTable)
          .where(eq(timesheetsTable.userId, callerId))
          .orderBy(
            desc(timesheetsTable.workDate),
            desc(timesheetsTable.createdAt),
          )
      : await db
          .select()
          .from(timesheetsTable)
          .orderBy(
            desc(timesheetsTable.workDate),
            desc(timesheetsTable.createdAt),
          );

  const jobIds = [
    ...new Set(rows.map((r) => r.jobId).filter(Boolean)),
  ] as string[];
  const jobs = jobIds.length
    ? await db
        .select({
          id: jobsTable.id,
          jobNumber: jobsTable.jobNumber,
          title: jobsTable.title,
        })
        .from(jobsTable)
        .where(inArray(jobsTable.id, jobIds))
    : [];
  const jobMap = new Map(jobs.map((j) => [j.id, j]));
  return c.json(
    rows.map((r) => ({
      ...r,
      jobNumber: r.jobId ? (jobMap.get(r.jobId)?.jobNumber ?? null) : null,
      jobTitle: r.jobId ? (jobMap.get(r.jobId)?.title ?? null) : null,
    })),
  );
});

router.post("/timesheets", requireRole("electrician"), async (c) => {
  const parsed = CreateTimesheetInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const role = getUserRole(c);
  const callerId = c.get("userId") ?? null;
  const data = parsed.data;

  const id = generateId();
  const hoursWorked = Number(data.hoursWorked ?? 8);
  const overtimeHours = Number(data.overtimeHours ?? 0);
  // Only managers/admins may specify/override dayRate directly
  const dayRate =
    role !== "electrician" && data.dayRate != null
      ? Number(data.dayRate)
      : null;
  const cost = computeCost(hoursWorked, overtimeHours, dayRate);

  const [row] = await db
    .insert(timesheetsTable)
    .values({
      id,
      ...data,
      userId: callerId,
      createdBy: callerId,
      hoursWorked,
      overtimeHours,
      dayRate,
      cost,
      status: "pending",
    })
    .returning();
  await logAudit(c, "timesheet", id, "create", {
    jobId: data.jobId,
    workDate: data.workDate,
  });
  return c.json(await enrichTimesheet(db, row), 201);
});

router.post("/timesheets/approve", requireRole("manager"), async (c) => {
  const parsed = BulkApproveInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const approver = c.get("userId") ?? "manager";
  const now = new Date();
  const updated = await db
    .update(timesheetsTable)
    .set({
      status: "approved",
      approvedBy: approver,
      approvedAt: now,
      queryReason: null,
    })
    .where(
      and(
        inArray(timesheetsTable.id, parsed.data.ids),
        ne(timesheetsTable.status, "approved"),
        ne(timesheetsTable.userId, approver),
      ),
    )
    .returning();
  await logAudit(c, "timesheet", "bulk", "approve", {
    count: updated.length,
    ids: parsed.data.ids,
  });
  return c.json({ ok: true, approvedCount: updated.length });
});

router.patch("/timesheets/:id", requireRole("electrician"), async (c) => {
  const parsed = UpdateTimesheetInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const id = c.req.param("id");
  const role = getUserRole(c);
  const callerId = c.get("userId");

  const [existing] = await db
    .select()
    .from(timesheetsTable)
    .where(eq(timesheetsTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);

  if (role === "electrician") {
    if (existing.userId !== callerId) {
      return c.json(
        { error: "Forbidden: can only edit your own timesheets" },
        403,
      );
    }
    if (existing.status === "approved") {
      return c.json(
        { error: "Approved timesheets cannot be edited by electricians" },
        409,
      );
    }
    if (
      parsed.data.status !== undefined ||
      parsed.data.dayRate !== undefined ||
      parsed.data.queryReason !== undefined
    ) {
      return c.json(
        {
          error:
            "Forbidden: manager role required to approve or change day rates",
        },
        403,
      );
    }
  }

  const data = parsed.data;
  const hoursWorked =
    data.hoursWorked != null ? Number(data.hoursWorked) : undefined;
  const overtimeHours =
    data.overtimeHours != null ? Number(data.overtimeHours) : undefined;
  const dayRate = data.dayRate != null ? Number(data.dayRate) : undefined;
  const updates: Record<string, unknown> = { ...data };
  if (hoursWorked !== undefined) updates.hoursWorked = hoursWorked;
  if (overtimeHours !== undefined) updates.overtimeHours = overtimeHours;
  if (dayRate !== undefined) updates.dayRate = dayRate;

  if (data.status === "approved") {
    if (existing.userId && callerId && existing.userId === callerId) {
      return c.json(
        { error: "Forbidden: you cannot approve your own timesheet" },
        403,
      );
    }
    updates.approvedBy = callerId ?? "manager";
    updates.approvedAt = new Date();
    updates.queryReason = null;
  } else if (data.status === "pending" || data.status === "queried") {
    updates.approvedBy = null;
    updates.approvedAt = null;
  }

  const mergedHours =
    (updates.hoursWorked as number | undefined) ?? existing.hoursWorked;
  const mergedOvertime =
    (updates.overtimeHours as number | undefined) ??
    existing.overtimeHours ??
    0;
  if (mergedHours + mergedOvertime > 24) {
    return c.json(
      {
        error: "Total hours worked + overtime cannot exceed 24 hours per day",
      },
      400,
    );
  }

  if (
    updates.hoursWorked !== undefined ||
    updates.overtimeHours !== undefined ||
    updates.dayRate !== undefined
  ) {
    const d =
      (updates.dayRate as number | null | undefined) ?? existing.dayRate;
    updates.cost = computeCost(mergedHours, mergedOvertime, d);
  }
  const [row] = await db
    .update(timesheetsTable)
    .set(updates)
    .where(eq(timesheetsTable.id, id))
    .returning();
  if (!row) return c.json({ error: "Not found" }, 404);
  await logAudit(c, "timesheet", id, "update", updates);
  return c.json(await enrichTimesheet(db, row));
});

router.delete("/timesheets/:id", requireRole("electrician"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const role = getUserRole(c);
  const callerId = c.get("userId");

  const [existing] = await db
    .select()
    .from(timesheetsTable)
    .where(eq(timesheetsTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);

  if (role === "electrician") {
    if (existing.userId !== callerId || existing.status === "approved") {
      return c.json(
        { error: "Forbidden: manager role required to delete this timesheet" },
        403,
      );
    }
  } else if (existing.status === "approved") {
    return c.json(
      {
        error:
          "Approved timesheets cannot be deleted. Return to queried/pending first if a correction is needed.",
      },
      409,
    );
  }
  await db.delete(timesheetsTable).where(eq(timesheetsTable.id, id));
  await logAudit(c, "timesheet", id, "delete", null);
  return c.body(null, 204);
});

export default router;
