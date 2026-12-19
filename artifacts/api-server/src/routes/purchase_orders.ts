import { Hono } from "hono";
import type { Database } from "@workspace/db";
import {
  purchaseOrdersTable,
  jobsTable,
  companySettingsTable,
} from "@workspace/db";
import { eq, desc, inArray } from "drizzle-orm";
import { requireRole } from "../lib/auth.js";
import {
  CreatePurchaseOrderInput,
  UpdatePurchaseOrderInput,
} from "@workspace/api-zod";
import { logAudit } from "./audit.js";
import { generateId, nextSeqNumber } from "../lib/generateId.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

const DEFAULT_VAT_RATE = 0.2;

type PoLineItem = {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  total: number;
};

function parsePoLines(raw: string | null | undefined): PoLineItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function withJob(
  db: Database,
  row: typeof purchaseOrdersTable.$inferSelect,
) {
  const base = { ...row, lineItems: parsePoLines(row.lineItems) };
  if (!row.jobId) return { ...base, jobNumber: null, jobTitle: null };
  const [job] = await db
    .select({ jobNumber: jobsTable.jobNumber, title: jobsTable.title })
    .from(jobsTable)
    .where(eq(jobsTable.id, row.jobId));
  return {
    ...base,
    jobNumber: job?.jobNumber ?? null,
    jobTitle: job?.title ?? null,
  };
}

function computePoFinancials(opts: {
  amount?: number;
  vatRate?: number;
  reverseCharge?: boolean;
  lineItems?: Array<{
    description: string;
    quantity?: number;
    unit?: string;
    unitPrice?: number;
  }>;
}) {
  const reverseCharge = Boolean(opts.reverseCharge);
  const vatRate = reverseCharge
    ? 0
    : opts.vatRate !== undefined && Number.isFinite(Number(opts.vatRate))
      ? Number(opts.vatRate)
      : DEFAULT_VAT_RATE;

  let normalizedLines: PoLineItem[] | undefined;
  let amount: number;
  if (Array.isArray(opts.lineItems) && opts.lineItems.length > 0) {
    normalizedLines = opts.lineItems.map((li) => {
      const quantity = Math.max(0, Number(li.quantity ?? 1));
      const unitPrice = Math.max(0, Number(li.unitPrice ?? 0));
      const total = Math.round(quantity * unitPrice * 100) / 100;
      return {
        id: generateId(),
        description: li.description,
        quantity,
        unit: li.unit ?? "No",
        unitPrice,
        total,
      };
    });
    amount =
      Math.round(normalizedLines.reduce((s, li) => s + li.total, 0) * 100) /
      100;
  } else if (Array.isArray(opts.lineItems)) {
    normalizedLines = [];
    amount = 0;
  } else {
    amount = Math.max(0, Math.round(Number(opts.amount ?? 0) * 100) / 100);
  }

  // Always derive VAT & total strictly server-side (never trust client amounts)
  const vatAmount = reverseCharge
    ? 0
    : Math.round(amount * vatRate * 100) / 100;
  const totalAmount = Math.round((amount + vatAmount) * 100) / 100;
  return {
    amount,
    vatRate,
    reverseCharge,
    vatAmount,
    totalAmount,
    ...(normalizedLines !== undefined && {
      lineItems: JSON.stringify(normalizedLines),
    }),
  };
}

router.get("/purchase-orders", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const rows = await db
    .select()
    .from(purchaseOrdersTable)
    .orderBy(
      desc(purchaseOrdersTable.orderDate),
      desc(purchaseOrdersTable.createdAt),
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
      lineItems: parsePoLines(r.lineItems),
      jobNumber: r.jobId ? (jobMap.get(r.jobId)?.jobNumber ?? null) : null,
      jobTitle: r.jobId ? (jobMap.get(r.jobId)?.title ?? null) : null,
    })),
  );
});

router.post("/purchase-orders", requireRole("manager"), async (c) => {
  const parsed = CreatePurchaseOrderInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const {
    amount: rawAmount,
    vatRate,
    reverseCharge,
    lineItems,
    ...rest
  } = parsed.data;
  const financials = computePoFinancials({
    amount: rawAmount,
    vatRate,
    reverseCharge,
    lineItems,
  });
  const id = generateId();
  const [settingsRow] = await db
    .select({ data: companySettingsTable.data })
    .from(companySettingsTable)
    .where(eq(companySettingsTable.id, 1));
  const rawPoPrefix = (settingsRow?.data as Record<string, unknown> | undefined)
    ?.poPrefix;
  const poPrefix =
    typeof rawPoPrefix === "string" &&
    /^[A-Z0-9]{1,8}$/i.test(rawPoPrefix.trim())
      ? rawPoPrefix.trim().toUpperCase()
      : "PO";
  const poNumber = await nextSeqNumber(db, "purchase_orders", poPrefix);
  const [row] = await db
    .insert(purchaseOrdersTable)
    .values({ id, poNumber, ...rest, ...financials })
    .returning();
  await logAudit(c, "purchase_order", id, "create", {
    poNumber,
    supplier: rest.supplier,
  });
  return c.json(await withJob(db, row), 201);
});

router.patch("/purchase-orders/:id", requireRole("manager"), async (c) => {
  const parsed = UpdatePurchaseOrderInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const id = c.req.param("id");
  const {
    amount: rawAmount,
    vatRate,
    reverseCharge,
    lineItems,
    ...rest
  } = parsed.data;

  const [existing] = await db
    .select()
    .from(purchaseOrdersTable)
    .where(eq(purchaseOrdersTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);

  const touchesFinancials =
    rawAmount !== undefined ||
    vatRate !== undefined ||
    reverseCharge !== undefined ||
    lineItems !== undefined;

  const nextReverseCharge = reverseCharge ?? existing.reverseCharge;
  const restoredVatRate =
    existing.reverseCharge && !nextReverseCharge && vatRate === undefined
      ? DEFAULT_VAT_RATE
      : (vatRate ?? existing.vatRate ?? DEFAULT_VAT_RATE);

  const data: Record<string, unknown> = {
    ...rest,
    ...(touchesFinancials
      ? computePoFinancials({
          amount: rawAmount ?? existing.amount,
          vatRate: restoredVatRate,
          reverseCharge: nextReverseCharge,
          lineItems,
        })
      : {}),
  };

  const [row] = await db
    .update(purchaseOrdersTable)
    .set(data)
    .where(eq(purchaseOrdersTable.id, id))
    .returning();
  if (!row) return c.json({ error: "Not found" }, 404);
  await logAudit(c, "purchase_order", id, "update", data);
  return c.json(await withJob(db, row));
});

router.delete("/purchase-orders/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select({ id: purchaseOrdersTable.id })
    .from(purchaseOrdersTable)
    .where(eq(purchaseOrdersTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  await db.delete(purchaseOrdersTable).where(eq(purchaseOrdersTable.id, id));
  await logAudit(c, "purchase_order", id, "delete", null);
  return c.body(null, 204);
});

export default router;
