import { Hono } from "hono";
import type { Database } from "@workspace/db";
import { scheduleEntriesTable, jobsTable, clientsTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { getUserRole, requireRole } from "../lib/auth.js";
import { getAssignedJobIds } from "../lib/jobAccess.js";
import { CreateScheduleInput, UpdateScheduleInput } from "@workspace/api-zod";
import { logAudit } from "./audit.js";
import { generateId } from "../lib/generateId.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

async function enrichEntry(
  db: Database,
  entry: typeof scheduleEntriesTable.$inferSelect,
) {
  const [job] = entry.jobId
    ? await db
        .select({
          jobNumber: jobsTable.jobNumber,
          title: jobsTable.title,
          clientId: jobsTable.clientId,
        })
        .from(jobsTable)
        .where(eq(jobsTable.id, entry.jobId))
    : [null];
  const [client] = job?.clientId
    ? await db
        .select({ companyName: clientsTable.companyName })
        .from(clientsTable)
        .where(eq(clientsTable.id, job.clientId))
    : [null];
  return {
    ...entry,
    startDatetime:
      entry.startDatetime instanceof Date
        ? entry.startDatetime.toISOString()
        : entry.startDatetime,
    endDatetime:
      entry.endDatetime instanceof Date
        ? entry.endDatetime.toISOString()
        : entry.endDatetime,
    jobNumber: job?.jobNumber ?? null,
    jobTitle: job?.title ?? null,
    clientName: client?.companyName ?? null,
  };
}

router.get("/schedule", requireRole("electrician"), async (c) => {
  const db = c.get("db");
  const isFieldOnly = getUserRole(c) === "electrician";
  let entries: (typeof scheduleEntriesTable.$inferSelect)[];
  if (isFieldOnly) {
    const assigned = await getAssignedJobIds(db, c.get("userId"));
    if (assigned.size === 0) return c.json([]);
    entries = await db
      .select()
      .from(scheduleEntriesTable)
      .where(inArray(scheduleEntriesTable.jobId, [...assigned]))
      .orderBy(scheduleEntriesTable.startDatetime);
  } else {
    entries = await db
      .select()
      .from(scheduleEntriesTable)
      .orderBy(scheduleEntriesTable.startDatetime);
  }
  const [jobs, clients] = await Promise.all([
    db
      .select({
        id: jobsTable.id,
        jobNumber: jobsTable.jobNumber,
        title: jobsTable.title,
        clientId: jobsTable.clientId,
      })
      .from(jobsTable),
    db
      .select({ id: clientsTable.id, companyName: clientsTable.companyName })
      .from(clientsTable),
  ]);
  const jobMap = new Map(jobs.map((j) => [j.id, j]));
  const clientMap = new Map(clients.map((cl) => [cl.id, cl.companyName]));

  return c.json(
    entries.map((entry) => {
      const job = entry.jobId ? jobMap.get(entry.jobId) : undefined;
      return {
        ...entry,
        startDatetime:
          entry.startDatetime instanceof Date
            ? entry.startDatetime.toISOString()
            : entry.startDatetime,
        endDatetime:
          entry.endDatetime instanceof Date
            ? entry.endDatetime.toISOString()
            : entry.endDatetime,
        jobNumber: job?.jobNumber ?? null,
        jobTitle: job?.title ?? null,
        clientName: job?.clientId
          ? (clientMap.get(job.clientId) ?? null)
          : null,
      };
    }),
  );
});

router.post("/schedule", requireRole("manager"), async (c) => {
  const parsed = CreateScheduleInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const data = parsed.data;
  const startDt = new Date(data.startDatetime);
  const endDt = new Date(data.endDatetime);
  if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime())) {
    return c.json({ error: "Invalid schedule start/end datetime" }, 400);
  }
  if (endDt < startDt) {
    return c.json({ error: "End datetime must be after start datetime" }, 400);
  }
  const id = generateId();
  const [entry] = await db
    .insert(scheduleEntriesTable)
    .values({
      id,
      ...data,
      startDatetime: startDt,
      endDatetime: endDt,
    })
    .returning();
  await logAudit(c, "schedule_entry", id, "create", {
    jobId: data.jobId,
    title: data.title,
  });
  return c.json(await enrichEntry(db, entry), 201);
});

router.patch("/schedule/:id", requireRole("manager"), async (c) => {
  const parsed = UpdateScheduleInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const id = c.req.param("id");
  const { startDatetime, endDatetime, ...data } = parsed.data;
  const [existing] = await db
    .select()
    .from(scheduleEntriesTable)
    .where(eq(scheduleEntriesTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const nextStart =
    startDatetime !== undefined
      ? new Date(startDatetime)
      : existing.startDatetime;
  const nextEnd =
    endDatetime !== undefined ? new Date(endDatetime) : existing.endDatetime;
  if (Number.isNaN(nextStart.getTime()) || Number.isNaN(nextEnd.getTime())) {
    return c.json({ error: "Invalid schedule start/end datetime" }, 400);
  }
  if (nextEnd < nextStart) {
    return c.json({ error: "End datetime must be after start datetime" }, 400);
  }
  const [entry] = await db
    .update(scheduleEntriesTable)
    .set({
      ...data,
      ...(startDatetime !== undefined && { startDatetime: nextStart }),
      ...(endDatetime !== undefined && { endDatetime: nextEnd }),
    })
    .where(eq(scheduleEntriesTable.id, id))
    .returning();
  if (!entry) return c.json({ error: "Not found" }, 404);
  await logAudit(c, "schedule_entry", id, "update", parsed.data);
  return c.json(await enrichEntry(db, entry));
});

router.delete("/schedule/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select({ id: scheduleEntriesTable.id })
    .from(scheduleEntriesTable)
    .where(eq(scheduleEntriesTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  await db.delete(scheduleEntriesTable).where(eq(scheduleEntriesTable.id, id));
  await logAudit(c, "schedule_entry", id, "delete", null);
  return c.body(null, 204);
});

export default router;
