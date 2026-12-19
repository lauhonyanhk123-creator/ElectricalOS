import { Hono } from "hono";
import type { Database } from "@workspace/db";
import { equipmentTable, jobsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireRole } from "../lib/auth.js";
import { CreateEquipmentInput, UpdateEquipmentInput } from "@workspace/api-zod";
import { logAudit } from "./audit.js";
import { generateId } from "../lib/generateId.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

async function enrichEquipment(
  db: Database,
  item: typeof equipmentTable.$inferSelect,
) {
  const [job] = item.currentJobId
    ? await db
        .select({ title: jobsTable.title })
        .from(jobsTable)
        .where(eq(jobsTable.id, item.currentJobId))
    : [null];
  return { ...item, currentJobTitle: job?.title ?? null };
}

router.get("/equipment", requireRole("electrician"), async (c) => {
  const db = c.get("db");
  const items = await db
    .select()
    .from(equipmentTable)
    .orderBy(equipmentTable.name);
  const enriched = await Promise.all(
    items.map((item) => enrichEquipment(db, item)),
  );
  return c.json(enriched);
});

router.post("/equipment", requireRole("manager"), async (c) => {
  const parsed = CreateEquipmentInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const data = parsed.data;
  const id = generateId();
  const [item] = await db
    .insert(equipmentTable)
    .values({ id, ...data })
    .returning();
  await logAudit(c, "equipment", id, "create", { name: data.name });
  return c.json(await enrichEquipment(db, item), 201);
});

router.patch("/equipment/:id", requireRole("manager"), async (c) => {
  const parsed = UpdateEquipmentInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const id = c.req.param("id");
  const data = parsed.data;
  const [item] = await db
    .update(equipmentTable)
    .set(data)
    .where(eq(equipmentTable.id, id))
    .returning();
  if (!item) return c.json({ error: "Not found" }, 404);
  await logAudit(c, "equipment", id, "update", data);
  return c.json(await enrichEquipment(db, item));
});

router.delete("/equipment/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select({ id: equipmentTable.id })
    .from(equipmentTable)
    .where(eq(equipmentTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  await db.delete(equipmentTable).where(eq(equipmentTable.id, id));
  await logAudit(c, "equipment", id, "delete", null);
  return c.body(null, 204);
});

export default router;
