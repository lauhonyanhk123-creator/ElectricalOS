import { Hono } from "hono";
import {
  jobsTable,
  jobAssignmentsTable,
  clientsTable,
  userTable,
} from "@workspace/db";
import { and, eq, inArray } from "drizzle-orm";
import { CreateJobInput, UpdateJobInput } from "@workspace/api-zod";
import { logAudit } from "./audit.js";
import { getUserRole, requireRole } from "../lib/auth.js";
import { getAssignedJobIds, isAssignedToJob } from "../lib/jobAccess.js";
import { generateId, nextSeqNumber } from "../lib/generateId.js";
import type { AppEnv } from "../types";
import type { Database } from "@workspace/db";

const router = new Hono<AppEnv>();

async function syncJobAssignments(
  db: Database,
  jobId: string,
  assignedUserIds: string[],
): Promise<string[]> {
  const uniqueIds = [
    ...new Set(assignedUserIds.map((id) => id.trim()).filter(Boolean)),
  ];
  const validIds = uniqueIds.length
    ? (
        await db
          .select({ id: userTable.id })
          .from(userTable)
          .where(inArray(userTable.id, uniqueIds))
      ).map((u) => u.id)
    : [];
  const deleteStmt = db
    .delete(jobAssignmentsTable)
    .where(eq(jobAssignmentsTable.jobId, jobId));
  if (validIds.length > 0) {
    const now = new Date();
    await db.batch([
      deleteStmt,
      db
        .insert(jobAssignmentsTable)
        .values(validIds.map((userId) => ({ jobId, userId, assignedAt: now }))),
    ]);
  } else {
    await deleteStmt;
  }
  return validIds;
}

async function getJobAssignedUserIds(
  db: Database,
  jobId: string,
): Promise<string[]> {
  const rows = await db
    .select({ userId: jobAssignmentsTable.userId })
    .from(jobAssignmentsTable)
    .where(eq(jobAssignmentsTable.jobId, jobId));
  return rows.map((r) => r.userId);
}

async function withClient(
  db: Database,
  job: typeof jobsTable.$inferSelect,
  redactFinancials = false,
  precomputedAssignedUserIds?: string[],
) {
  const [[client], assignedUserIds] = await Promise.all([
    job.clientId
      ? db
          .select({ companyName: clientsTable.companyName })
          .from(clientsTable)
          .where(eq(clientsTable.id, job.clientId))
      : Promise.resolve([null]),
    precomputedAssignedUserIds !== undefined
      ? Promise.resolve(precomputedAssignedUserIds)
      : getJobAssignedUserIds(db, job.id),
  ]);
  return {
    ...job,
    value: redactFinancials ? null : job.value,
    clientName: client?.companyName ?? null,
    assignedUserIds,
  };
}

/** Lightweight user list for managers assigning electricians to jobs (no emails). */
router.get("/jobs/assignable-users", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const rows = await db
    .select({
      id: userTable.id,
      name: userTable.name,
      role: userTable.role,
    })
    .from(userTable)
    .where(eq(userTable.active, true));
  return c.json(rows);
});

router.get("/jobs", requireRole("electrician"), async (c) => {
  const db = c.get("db");
  const isFieldOnly = getUserRole(c) === "electrician";
  const callerId = c.get("userId");

  let jobs: (typeof jobsTable.$inferSelect)[];
  if (isFieldOnly) {
    const assignedIds = await getAssignedJobIds(db, callerId);
    if (assignedIds.size === 0) return c.json([]);
    jobs = await db
      .select()
      .from(jobsTable)
      .where(inArray(jobsTable.id, [...assignedIds]))
      .orderBy(jobsTable.createdAt);
  } else {
    jobs = await db.select().from(jobsTable).orderBy(jobsTable.createdAt);
  }

  const clientIds = [
    ...new Set(jobs.map((j) => j.clientId).filter(Boolean)),
  ] as string[];
  const jobIds = jobs.map((j) => j.id);
  const [clients, assignmentRows] = await Promise.all([
    clientIds.length
      ? db
          .select({
            id: clientsTable.id,
            companyName: clientsTable.companyName,
          })
          .from(clientsTable)
          .where(inArray(clientsTable.id, clientIds))
      : Promise.resolve([]),
    jobIds.length
      ? db
          .select({
            jobId: jobAssignmentsTable.jobId,
            userId: jobAssignmentsTable.userId,
          })
          .from(jobAssignmentsTable)
          .where(inArray(jobAssignmentsTable.jobId, jobIds))
      : Promise.resolve([]),
  ]);
  const clientMap = new Map(clients.map((cl) => [cl.id, cl.companyName]));
  const assignmentMap = new Map<string, string[]>();
  for (const row of assignmentRows) {
    const list = assignmentMap.get(row.jobId) ?? [];
    list.push(row.userId);
    assignmentMap.set(row.jobId, list);
  }
  return c.json(
    jobs.map((j) => ({
      ...j,
      value: isFieldOnly ? null : j.value,
      clientName: clientMap.get(j.clientId ?? "") ?? null,
      assignedUserIds: assignmentMap.get(j.id) ?? [],
    })),
  );
});

router.post("/jobs", requireRole("manager"), async (c) => {
  const parsed = CreateJobInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const { assignedUserIds, ...data } = parsed.data;
  const id = generateId();
  const jobNumber = await nextSeqNumber(db, "jobs", "EL");
  const [job] = await db
    .insert(jobsTable)
    .values({ id, jobNumber, ...data })
    .returning();
  const savedAssignees = assignedUserIds
    ? await syncJobAssignments(db, id, assignedUserIds)
    : [];
  await logAudit(c, "job", id, "create", {
    title: data.title,
    status: data.status,
    assignedUserIds: savedAssignees,
  });
  return c.json(await withClient(db, job, false, savedAssignees), 201);
});

router.get("/jobs/:id", requireRole("electrician"), async (c) => {
  const db = c.get("db");
  const isFieldOnly = getUserRole(c) === "electrician";
  const id = c.req.param("id");
  const [job] = await db.select().from(jobsTable).where(eq(jobsTable.id, id));
  if (!job) return c.json({ error: "Not found" }, 404);
  if (isFieldOnly && !(await isAssignedToJob(db, c.get("userId"), id))) {
    return c.json({ error: "Forbidden: not assigned to this job" }, 403);
  }
  return c.json(await withClient(db, job, isFieldOnly));
});

router.patch("/jobs/:id", requireRole("electrician"), async (c) => {
  const parsed = UpdateJobInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const id = c.req.param("id");
  const isFieldOnly = getUserRole(c) === "electrician";
  const { assignedUserIds, ...data } = parsed.data;
  if (isFieldOnly) {
    if (assignedUserIds !== undefined) {
      return c.json(
        { error: "Forbidden: manager role required to modify assignedUserIds" },
        403,
      );
    }
    const allowedFieldUpdates = [
      "progressPercent",
      "description",
      "dnoNotificationRef",
      "supplyType",
    ] as const;
    const forbiddenKeys = Object.keys(data).filter(
      (k) => !(allowedFieldUpdates as readonly string[]).includes(k),
    );
    if (forbiddenKeys.length > 0) {
      return c.json(
        {
          error: `Forbidden: manager role required to modify ${forbiddenKeys.join(", ")}`,
        },
        403,
      );
    }
    if (!(await isAssignedToJob(db, c.get("userId"), id))) {
      return c.json({ error: "Forbidden: not assigned to this job" }, 403);
    }
  }
  const [existing] = await db
    .select({ id: jobsTable.id })
    .from(jobsTable)
    .where(and(eq(jobsTable.id, id)));
  if (!existing) return c.json({ error: "Not found" }, 404);

  const [job] =
    Object.keys(data).length > 0
      ? await db
          .update(jobsTable)
          .set(data)
          .where(eq(jobsTable.id, id))
          .returning()
      : await db.select().from(jobsTable).where(eq(jobsTable.id, id));
  if (!job) return c.json({ error: "Not found" }, 404);

  const savedAssignees =
    assignedUserIds !== undefined
      ? await syncJobAssignments(db, id, assignedUserIds)
      : undefined;
  await logAudit(c, "job", id, "update", {
    ...data,
    ...(savedAssignees !== undefined
      ? { assignedUserIds: savedAssignees }
      : {}),
  });
  return c.json(await withClient(db, job, isFieldOnly, savedAssignees));
});

router.delete("/jobs/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select({ id: jobsTable.id })
    .from(jobsTable)
    .where(eq(jobsTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  await db.delete(jobsTable).where(eq(jobsTable.id, id));
  await logAudit(c, "job", id, "delete", null);
  return c.body(null, 204);
});

export default router;
