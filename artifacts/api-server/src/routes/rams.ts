import { Hono } from "hono";
import { ramsTable, jobsTable } from "@workspace/db";
import { eq, desc, inArray } from "drizzle-orm";
import { getUserRole, requireRole } from "../lib/auth.js";
import { getAssignedJobIds, isAssignedToJob } from "../lib/jobAccess.js";
import {
  CreateRamsRecordInput,
  UpdateRamsRecordInput,
  AcknowledgeRamsInput,
} from "@workspace/api-zod";
import { logAudit } from "./audit.js";
import { generateId } from "../lib/generateId.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

type Attendee = {
  name: string;
  userId?: string;
  role?: string;
  subcontractorId?: string;
  acknowledged: boolean;
  acknowledgedAt?: string;
};

function safeParseArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function serializeRams(
  row: typeof ramsTable.$inferSelect,
  jobTitle?: string | null,
) {
  return {
    ...row,
    jobTitle: jobTitle ?? null,
    hazards: safeParseArray(row.hazards),
    ppe: safeParseArray<string>(row.ppe),
    attendees: safeParseArray<Attendee>(row.attendees),
  };
}

router.get("/rams", requireRole("electrician"), async (c) => {
  const db = c.get("db");
  const isFieldOnly = getUserRole(c) === "electrician";
  let rows: { rams: typeof ramsTable.$inferSelect; jobTitle: string | null }[];
  if (isFieldOnly) {
    const assigned = await getAssignedJobIds(db, c.get("userId"));
    if (assigned.size === 0) return c.json([]);
    rows = await db
      .select({ rams: ramsTable, jobTitle: jobsTable.title })
      .from(ramsTable)
      .leftJoin(jobsTable, eq(ramsTable.jobId, jobsTable.id))
      .where(inArray(ramsTable.jobId, [...assigned]))
      .orderBy(desc(ramsTable.createdAt));
  } else {
    rows = await db
      .select({ rams: ramsTable, jobTitle: jobsTable.title })
      .from(ramsTable)
      .leftJoin(jobsTable, eq(ramsTable.jobId, jobsTable.id))
      .orderBy(desc(ramsTable.createdAt));
  }
  return c.json(
    rows.map(({ rams, jobTitle }) => serializeRams(rams, jobTitle)),
  );
});

router.get("/rams/:id", requireRole("electrician"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [row] = await db
    .select({ rams: ramsTable, jobTitle: jobsTable.title })
    .from(ramsTable)
    .leftJoin(jobsTable, eq(ramsTable.jobId, jobsTable.id))
    .where(eq(ramsTable.id, id));
  if (!row) return c.json({ error: "Not found" }, 404);
  if (
    getUserRole(c) === "electrician" &&
    !(await isAssignedToJob(db, c.get("userId"), row.rams.jobId))
  ) {
    return c.json({ error: "Forbidden: not assigned to this job" }, 403);
  }
  return c.json(serializeRams(row.rams, row.jobTitle));
});

router.post("/rams", requireRole("manager"), async (c) => {
  const parsed = CreateRamsRecordInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const { hazards, ppe, attendees, ...rest } = parsed.data;
  const id = generateId();
  const [row] = await db
    .insert(ramsTable)
    .values({
      id,
      ...rest,
      hazards: JSON.stringify(hazards ?? []),
      ppe: JSON.stringify(ppe ?? []),
      attendees: JSON.stringify(
        (attendees ?? []).map((a) => ({ ...a, acknowledged: false })),
      ),
    })
    .returning();
  await logAudit(c, "rams", id, "create", {
    title: rest.title,
    activity: rest.activity,
  });
  return c.json(serializeRams(row), 201);
});

router.patch("/rams/:id", requireRole("manager"), async (c) => {
  const parsed = UpdateRamsRecordInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const id = c.req.param("id");
  const { hazards, ppe, attendees, ...rest } = parsed.data;
  const updates: Record<string, unknown> = { ...rest };
  if (hazards !== undefined) updates.hazards = JSON.stringify(hazards);
  if (ppe !== undefined) updates.ppe = JSON.stringify(ppe);
  if (attendees !== undefined) {
    const [existing] = await db
      .select({ attendees: ramsTable.attendees })
      .from(ramsTable)
      .where(eq(ramsTable.id, id));
    const prior = existing ? safeParseArray<Attendee>(existing.attendees) : [];
    const priorByName = new Map(prior.map((a) => [a.name, a]));
    updates.attendees = JSON.stringify(
      attendees.map((a) => {
        const prev = priorByName.get(a.name);
        return prev?.acknowledged
          ? { ...a, acknowledged: true, acknowledgedAt: prev.acknowledgedAt }
          : { ...a, acknowledged: false };
      }),
    );
  }
  const [row] = await db
    .update(ramsTable)
    .set(updates)
    .where(eq(ramsTable.id, id))
    .returning();
  if (!row) return c.json({ error: "Not found" }, 404);
  await logAudit(c, "rams", id, "update", updates);
  return c.json(serializeRams(row));
});

/**
 * Toolbox-talk sign-off: a site operative (or lead electrician entering it for
 * them on a shared device) confirming they were briefed on this RAMS.
 * Deliberately its own endpoint rather than a PATCH field - see
 * AcknowledgeRamsInput in @workspace/api-zod - so acknowledging a briefing can
 * never also rewrite the method statement, and so the server stamps the time
 * rather than trusting a client-supplied one.
 */
router.post("/rams/:id/acknowledge", requireRole("electrician"), async (c) => {
  const parsed = AcknowledgeRamsInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select()
    .from(ramsTable)
    .where(eq(ramsTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const callerId = c.get("userId");
  if (
    getUserRole(c) === "electrician" &&
    !(await isAssignedToJob(db, callerId, existing.jobId))
  ) {
    return c.json({ error: "Forbidden: not assigned to this job" }, 403);
  }

  const attendees = safeParseArray<Attendee>(existing.attendees);
  const now = new Date().toISOString();
  const { name, role, subcontractorId } = parsed.data;
  const normalizedName = name.trim().toLowerCase();
  const idx = attendees.findIndex((a) =>
    subcontractorId
      ? a.subcontractorId === subcontractorId
      : a.name.trim().toLowerCase() === normalizedName,
  );
  if (idx >= 0) {
    attendees[idx] = {
      ...attendees[idx],
      userId: callerId,
      acknowledged: true,
      acknowledgedAt: now,
    };
  } else {
    attendees.push({
      name: name.trim(),
      userId: callerId,
      role,
      subcontractorId,
      acknowledged: true,
      acknowledgedAt: now,
    });
  }

  const briefedUpdate: Record<string, unknown> = {
    attendees: JSON.stringify(attendees),
  };
  if (!existing.briefedAt) {
    briefedUpdate.briefedAt = new Date();
  }
  if (!existing.briefedBy) {
    briefedUpdate.briefedBy = name;
  }

  const [row] = await db
    .update(ramsTable)
    .set(briefedUpdate)
    .where(eq(ramsTable.id, id))
    .returning();
  await logAudit(c, "rams", id, "acknowledge", { name });
  return c.json(serializeRams(row));
});

router.delete("/rams/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select({ id: ramsTable.id })
    .from(ramsTable)
    .where(eq(ramsTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  await db.delete(ramsTable).where(eq(ramsTable.id, id));
  await logAudit(c, "rams", id, "delete", null);
  return c.body(null, 204);
});

export default router;
