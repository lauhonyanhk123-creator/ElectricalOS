import { Hono } from "hono";
import { documentsTable } from "@workspace/db";
import { and, eq, ne } from "drizzle-orm";
import { getUserRole, requireRole } from "../lib/auth.js";
import {
  canElectricianViewDocument,
  getAssignedJobIds,
} from "../lib/jobAccess.js";
import { CreateDocumentInput, UpdateDocumentInput } from "@workspace/api-zod";
import { logAudit } from "./audit.js";
import { generateId } from "../lib/generateId.js";
import { ObjectStorageService } from "../lib/objectStorage.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

export function computeDocStatus(expiryDate?: string | null): string {
  if (!expiryDate) return "valid";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(expiryDate.trim());
  const expiry = m
    ? new Date(
        Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999),
      )
    : new Date(expiryDate);
  if (Number.isNaN(expiry.getTime())) return "valid";
  const now = new Date();
  if (expiry < now) return "expired";
  const daysUntil = (expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
  if (daysUntil <= 30) return "expiring_soon";
  return "valid";
}

router.get("/documents", requireRole("electrician"), async (c) => {
  const db = c.get("db");
  const allDocs = await db
    .select()
    .from(documentsTable)
    .orderBy(documentsTable.createdAt);
  const docs =
    getUserRole(c) === "electrician"
      ? await (async () => {
          const assigned = await getAssignedJobIds(db, c.get("userId"));
          return allDocs.filter((doc) =>
            canElectricianViewDocument(doc, assigned),
          );
        })()
      : allDocs;
  return c.json(
    docs.map((doc) => ({
      ...doc,
      status: doc.expiryDate ? computeDocStatus(doc.expiryDate) : doc.status,
    })),
  );
});

router.post("/documents", requireRole("manager"), async (c) => {
  const parsed = CreateDocumentInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const data = parsed.data;
  if (data.filePath) {
    const [inUse] = await db
      .select({ id: documentsTable.id })
      .from(documentsTable)
      .where(eq(documentsTable.filePath, data.filePath))
      .limit(1);
    if (inUse) {
      return c.json(
        { error: "That uploaded file is already attached to another document" },
        409,
      );
    }
  }
  const id = generateId();
  const status = computeDocStatus(data.expiryDate);
  const [doc] = await db
    .insert(documentsTable)
    .values({ id, ...data, status })
    .returning();
  await logAudit(c, "document", id, "create", {
    name: data.name,
    type: data.type,
    visibility: doc.visibility,
  });
  return c.json(doc, 201);
});

router.patch("/documents/:id", requireRole("manager"), async (c) => {
  const parsed = UpdateDocumentInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select({ id: documentsTable.id, filePath: documentsTable.filePath })
    .from(documentsTable)
    .where(eq(documentsTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);

  if (parsed.data.filePath && parsed.data.filePath !== existing.filePath) {
    const [inUse] = await db
      .select({ id: documentsTable.id })
      .from(documentsTable)
      .where(
        and(
          eq(documentsTable.filePath, parsed.data.filePath),
          ne(documentsTable.id, id),
        ),
      )
      .limit(1);
    if (inUse) {
      return c.json(
        { error: "That uploaded file is already attached to another document" },
        409,
      );
    }
  }

  const updates: Record<string, unknown> = { ...parsed.data };
  if (parsed.data.expiryDate !== undefined) {
    updates.status = computeDocStatus(parsed.data.expiryDate);
  }
  const [doc] = await db
    .update(documentsTable)
    .set(updates)
    .where(eq(documentsTable.id, id))
    .returning();
  if (!doc) return c.json({ error: "Not found" }, 404);

  // Best-effort cleanup of replaced R2 object if nothing else references it
  if (
    parsed.data.filePath &&
    existing.filePath &&
    parsed.data.filePath !== existing.filePath &&
    c.env?.DOCS_BUCKET
  ) {
    const oldPath = existing.filePath;
    const cleanup = (async () => {
      const [other] = await db
        .select({ id: documentsTable.id })
        .from(documentsTable)
        .where(eq(documentsTable.filePath, oldPath))
        .limit(1);
      if (!other) {
        await new ObjectStorageService(c.env.DOCS_BUCKET).deletePrivateObject(
          oldPath,
        );
      }
    })().catch((err) => {
      c.get("logger").warn(
        { err, id },
        "Failed to clean up replaced document object from R2",
      );
    });
    if (c.executionCtx) c.executionCtx.waitUntil(cleanup);
    else await cleanup;
  }

  await logAudit(c, "document", id, "update", updates);
  return c.json(doc);
});

router.delete("/documents/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select({ id: documentsTable.id, filePath: documentsTable.filePath })
    .from(documentsTable)
    .where(eq(documentsTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);

  // Delete the D1 row FIRST so a D1 failure never orphans/destroys a live R2 object.
  await db.delete(documentsTable).where(eq(documentsTable.id, id));

  if (existing.filePath && c.env?.DOCS_BUCKET) {
    const [otherRef] = await db
      .select({ id: documentsTable.id })
      .from(documentsTable)
      .where(eq(documentsTable.filePath, existing.filePath))
      .limit(1);
    if (!otherRef) {
      const deleteObj = new ObjectStorageService(c.env.DOCS_BUCKET)
        .deletePrivateObject(existing.filePath)
        .catch((err) => {
          c.get("logger").warn(
            { err, id },
            "Failed to delete document object from R2",
          );
        });
      if (c.executionCtx) c.executionCtx.waitUntil(deleteObj);
      else await deleteObj;
    }
  }
  await logAudit(c, "document", id, "delete", null);
  return c.body(null, 204);
});

export default router;
