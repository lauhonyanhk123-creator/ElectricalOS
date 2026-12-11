import { Hono } from "hono";
import { rateBookTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireRole } from "../lib/auth.js";
import { CreateRateBookInput, UpdateRateBookInput } from "@workspace/api-zod";
import { logAudit } from "./audit.js";
import { generateId } from "../lib/generateId.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

router.get("/rate-book", requireRole("manager"), async (c) => {
  const entries = await c
    .get("db")
    .select()
    .from(rateBookTable)
    .orderBy(rateBookTable.category, rateBookTable.description);
  return c.json(entries);
});

router.post("/rate-book", requireRole("manager"), async (c) => {
  const parsed = CreateRateBookInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const data = parsed.data;
  const labourRate = Math.max(0, Number(data.labourRate ?? 0));
  const materialRate = Math.max(0, Number(data.materialRate ?? 0));
  const equipmentRate = Math.max(0, Number(data.equipmentRate ?? 0));
  const computedSum =
    Math.round((labourRate + materialRate + equipmentRate) * 100) / 100;
  const totalRate =
    data.totalRate !== undefined && computedSum === 0
      ? Math.max(0, Number(data.totalRate))
      : computedSum > 0
        ? computedSum
        : Math.max(0, Number(data.totalRate ?? 0));
  const id = generateId();
  const [entry] = await db
    .insert(rateBookTable)
    .values({
      id,
      ...data,
      labourRate,
      materialRate,
      equipmentRate,
      totalRate,
    })
    .returning();
  await logAudit(c, "rate_book", entry.id, "create", {
    description: entry.description,
  });
  return c.json(entry, 201);
});

router.patch("/rate-book/:id", requireRole("manager"), async (c) => {
  const parsed = UpdateRateBookInput.safeParse(await c.req.json());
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
    .from(rateBookTable)
    .where(eq(rateBookTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const data: Record<string, unknown> = { ...parsed.data };
  if (
    parsed.data.labourRate !== undefined ||
    parsed.data.materialRate !== undefined ||
    parsed.data.equipmentRate !== undefined
  ) {
    const labourRate = Math.max(
      0,
      Number(parsed.data.labourRate ?? existing.labourRate),
    );
    const materialRate = Math.max(
      0,
      Number(parsed.data.materialRate ?? existing.materialRate),
    );
    const equipmentRate = Math.max(
      0,
      Number(parsed.data.equipmentRate ?? existing.equipmentRate),
    );
    data.labourRate = labourRate;
    data.materialRate = materialRate;
    data.equipmentRate = equipmentRate;
    data.totalRate =
      Math.round((labourRate + materialRate + equipmentRate) * 100) / 100;
  }
  const [entry] = await db
    .update(rateBookTable)
    .set(data)
    .where(eq(rateBookTable.id, id))
    .returning();
  if (!entry) return c.json({ error: "Not found" }, 404);
  await logAudit(c, "rate_book", id, "update", data);
  return c.json(entry);
});

router.delete("/rate-book/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select({ id: rateBookTable.id })
    .from(rateBookTable)
    .where(eq(rateBookTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  await db.delete(rateBookTable).where(eq(rateBookTable.id, id));
  await logAudit(c, "rate_book", id, "delete", null);
  return c.body(null, 204);
});

export default router;
