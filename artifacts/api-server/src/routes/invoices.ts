import { Hono } from "hono";
import type { Database } from "@workspace/db";
import {
  invoicesTable,
  clientsTable,
  jobsTable,
  subcontractorsTable,
  companySettingsTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { CreateInvoiceInput, UpdateInvoiceInput } from "@workspace/api-zod";
import { logAudit } from "./audit.js";
import { requireRole } from "../lib/auth.js";
import { generateId, nextSeqNumber } from "../lib/generateId.js";
import { computeCisDeductionAmount } from "../lib/ukCompliance.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

const VAT_RATE = 0.2;

type InvoiceLineItem = {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  total: number;
};

function parseInvoiceLineItems(
  raw: string | null | undefined,
): InvoiceLineItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function getInvoicePrefix(db: Database): Promise<string> {
  const [row] = await db
    .select({ data: companySettingsTable.data })
    .from(companySettingsTable)
    .where(eq(companySettingsTable.id, 1));
  const raw = (row?.data as Record<string, unknown> | undefined)?.invoicePrefix;
  if (typeof raw === "string" && /^[A-Z0-9]{1,8}$/i.test(raw.trim())) {
    return raw.trim().toUpperCase();
  }
  return "INV";
}

async function enrichInvoice(
  db: Database,
  inv: typeof invoicesTable.$inferSelect,
) {
  const [[client], [job], [sub]] = await Promise.all([
    inv.clientId
      ? db
          .select({
            companyName: clientsTable.companyName,
            address: clientsTable.address,
            billingAddress: clientsTable.billingAddress,
          })
          .from(clientsTable)
          .where(eq(clientsTable.id, inv.clientId))
      : Promise.resolve([null]),
    inv.jobId
      ? db
          .select({ title: jobsTable.title })
          .from(jobsTable)
          .where(eq(jobsTable.id, inv.jobId))
      : Promise.resolve([null]),
    inv.subcontractorId
      ? db
          .select({ companyName: subcontractorsTable.companyName })
          .from(subcontractorsTable)
          .where(eq(subcontractorsTable.id, inv.subcontractorId))
      : Promise.resolve([null]),
  ]);

  return {
    ...inv,
    lineItems: parseInvoiceLineItems(inv.lineItems),
    clientName: client?.companyName ?? null,
    clientAddress: client?.billingAddress ?? client?.address ?? null,
    jobTitle: job?.title ?? null,
    subcontractorName: sub?.companyName ?? null,
  };
}

/**
 * Recompute financial fields server-side instead of trusting client-sent
 * values. Supports line items, explicit VAT rate (20% / 5% / 0%), UK VAT
 * Domestic Reverse Charge (VAT forced to £0), and HMRC CIS deductions computed
 * on labour only (excluding materials & VAT).
 */
async function computeFinancials(db: Database, data: Record<string, any>) {
  const {
    vatRate: rawVatRate,
    reverseCharge: rawReverseCharge,
    lineItems,
    ...rest
  } = data;
  const reverseCharge = Boolean(rawReverseCharge);
  const vatRate = reverseCharge
    ? 0
    : rawVatRate !== undefined && Number.isFinite(Number(rawVatRate))
      ? Number(rawVatRate)
      : VAT_RATE;

  let normalizedItems: InvoiceLineItem[] | undefined;
  let subtotal: number;
  if (Array.isArray(lineItems) && lineItems.length > 0) {
    normalizedItems = lineItems.map((li) => {
      const quantity = Math.max(0, Number(li.quantity ?? 1));
      const unitPrice = Math.max(0, Number(li.unitPrice ?? 0));
      const total = Math.round(quantity * unitPrice * 100) / 100;
      return {
        id: generateId(),
        description: String(li.description ?? ""),
        quantity,
        unit: String(li.unit ?? "No"),
        unitPrice,
        total,
      };
    });
    subtotal =
      Math.round(normalizedItems.reduce((s, li) => s + li.total, 0) * 100) /
      100;
  } else if (Array.isArray(lineItems)) {
    // Explicit empty lineItems resets subtotal unless a manual override is passed
    normalizedItems = [];
    subtotal = 0;
  } else {
    subtotal = Math.max(
      0,
      Math.round((Number(rest.subtotal) || 0) * 100) / 100,
    );
  }

  const materialsAmount =
    rest.materialsAmount !== undefined && rest.materialsAmount !== null
      ? Math.max(0, Math.round(Number(rest.materialsAmount) * 100) / 100)
      : null;
  const labourAmount =
    rest.labourAmount !== undefined && rest.labourAmount !== null
      ? Math.max(0, Math.round(Number(rest.labourAmount) * 100) / 100)
      : materialsAmount !== null
        ? Math.max(0, Math.round((subtotal - materialsAmount) * 100) / 100)
        : null;

  if (
    (labourAmount !== null && labourAmount > subtotal + 0.01) ||
    (materialsAmount !== null && materialsAmount > subtotal + 0.01) ||
    (labourAmount !== null &&
      materialsAmount !== null &&
      labourAmount + materialsAmount > subtotal + 0.01)
  ) {
    throw new Error("INVALID_LABOUR_MATERIALS_SPLIT");
  }

  const vatAmount = reverseCharge
    ? 0
    : Math.round(subtotal * vatRate * 100) / 100;
  const totalAmount = Math.round((subtotal + vatAmount) * 100) / 100;

  let cisDeduction: number | null = null;
  if (rest.subcontractorId) {
    const [sub] = await db
      .select({
        cisStatus: subcontractorsTable.cisStatus,
        cisDeductionRate: subcontractorsTable.cisDeductionRate,
      })
      .from(subcontractorsTable)
      .where(eq(subcontractorsTable.id, rest.subcontractorId));
    if (!sub) {
      throw new Error("UNKNOWN_SUBCONTRACTOR");
    }
    cisDeduction = computeCisDeductionAmount({
      subtotal,
      labourAmount,
      materialsAmount,
      cisStatus: sub.cisStatus,
      cisDeductionRate: sub.cisDeductionRate,
    });
  }

  return {
    ...rest,
    subtotal,
    labourAmount,
    materialsAmount,
    vatRate,
    reverseCharge,
    vatAmount,
    totalAmount,
    cisDeduction,
    ...(normalizedItems !== undefined && {
      lineItems: JSON.stringify(normalizedItems),
    }),
  };
}

router.get("/invoices", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const [invoices, clients, jobs, subs] = await Promise.all([
    db.select().from(invoicesTable).orderBy(invoicesTable.createdAt),
    db
      .select({
        id: clientsTable.id,
        companyName: clientsTable.companyName,
        address: clientsTable.address,
        billingAddress: clientsTable.billingAddress,
      })
      .from(clientsTable),
    db.select({ id: jobsTable.id, title: jobsTable.title }).from(jobsTable),
    db
      .select({
        id: subcontractorsTable.id,
        companyName: subcontractorsTable.companyName,
      })
      .from(subcontractorsTable),
  ]);

  const clientMap = new Map(clients.map((cl) => [cl.id, cl]));
  const jobMap = new Map(jobs.map((j) => [j.id, j.title]));
  const subMap = new Map(subs.map((s) => [s.id, s.companyName]));

  return c.json(
    invoices.map((inv) => {
      const cl = inv.clientId ? clientMap.get(inv.clientId) : undefined;
      return {
        ...inv,
        lineItems: parseInvoiceLineItems(inv.lineItems),
        clientName: cl?.companyName ?? null,
        clientAddress: cl?.billingAddress ?? cl?.address ?? null,
        jobTitle: inv.jobId ? (jobMap.get(inv.jobId) ?? null) : null,
        subcontractorName: inv.subcontractorId
          ? (subMap.get(inv.subcontractorId) ?? null)
          : null,
      };
    }),
  );
});

router.post("/invoices", requireRole("manager"), async (c) => {
  const parsed = CreateInvoiceInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  let data: Record<string, any>;
  try {
    data = await computeFinancials(db, parsed.data);
  } catch (err) {
    if (err instanceof Error && err.message === "UNKNOWN_SUBCONTRACTOR") {
      return c.json({ error: "Selected subcontractor does not exist" }, 400);
    }
    if (
      err instanceof Error &&
      err.message === "INVALID_LABOUR_MATERIALS_SPLIT"
    ) {
      return c.json(
        {
          error:
            "Labour and materials amounts cannot exceed the invoice subtotal.",
        },
        400,
      );
    }
    throw err;
  }
  if (data.status === "paid" && !data.paidAt) {
    data.paidAt = new Date();
  } else if (typeof data.paidAt === "string") {
    const parsedPaidAt = new Date(data.paidAt);
    if (Number.isNaN(parsedPaidAt.getTime())) {
      return c.json({ error: "Invalid paidAt date" }, 400);
    }
    data.paidAt = parsedPaidAt;
  }
  const id = generateId();
  const prefix = await getInvoicePrefix(db);
  const invoiceNumber = await nextSeqNumber(db, "invoices", prefix);
  const insertData = {
    id,
    invoiceNumber,
    ...data,
  } as typeof invoicesTable.$inferInsert;
  const [inv] = await db.insert(invoicesTable).values(insertData).returning();
  await logAudit(c, "invoice", id, "create", {
    invoiceNumber,
    status: insertData.status,
  });
  return c.json(await enrichInvoice(db, inv), 201);
});

router.get("/invoices/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [inv] = await db
    .select()
    .from(invoicesTable)
    .where(eq(invoicesTable.id, id));
  if (!inv) return c.json({ error: "Not found" }, 404);
  return c.json(await enrichInvoice(db, inv));
});

router.patch("/invoices/:id", requireRole("manager"), async (c) => {
  const parsed = UpdateInvoiceInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const id = c.req.param("id");
  const { paidAt, ...rest } = parsed.data;

  const [existing] = await db
    .select()
    .from(invoicesTable)
    .where(eq(invoicesTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);

  // HMRC VAT sequential preservation: issued/paid/credited invoices cannot
  // revert to draft to bypass the DELETE guard.
  if (existing.status !== "draft" && rest.status === "draft") {
    return c.json(
      {
        error:
          "Issued invoices cannot be reverted to draft (HMRC VAT Regs). Issue a credit note instead.",
      },
      409,
    );
  }
  if (
    existing.status === "credited" &&
    rest.status !== undefined &&
    rest.status !== "credited"
  ) {
    return c.json(
      { error: "Credited invoices cannot transition back to another status." },
      409,
    );
  }
  if (
    existing.status === "paid" &&
    (rest.status === "sent" || rest.status === "overdue")
  ) {
    return c.json(
      {
        error:
          "Paid invoices cannot revert to sent or overdue. Issue a credit note instead.",
      },
      409,
    );
  }

  const touchesFinancials =
    rest.subtotal !== undefined ||
    rest.labourAmount !== undefined ||
    rest.materialsAmount !== undefined ||
    rest.subcontractorId !== undefined ||
    rest.vatRate !== undefined ||
    rest.reverseCharge !== undefined ||
    rest.lineItems !== undefined;

  const touchesLockedPeriodFields =
    rest.clientId !== undefined ||
    rest.issuedDate !== undefined ||
    paidAt !== undefined;

  if (
    (touchesFinancials || touchesLockedPeriodFields) &&
    (existing.status === "paid" || existing.status === "credited")
  ) {
    return c.json(
      {
        error:
          "Cannot alter financial amounts, client, or tax-period dates on a paid or credited invoice.",
      },
      409,
    );
  }

  let parsedPaidAt: Date | undefined;
  if (paidAt !== undefined) {
    parsedPaidAt = new Date(paidAt);
    if (Number.isNaN(parsedPaidAt.getTime())) {
      return c.json({ error: "Invalid paidAt date" }, 400);
    }
  }

  let data: Record<string, any> = {
    ...rest,
    ...(parsedPaidAt !== undefined && { paidAt: parsedPaidAt }),
  };
  if (rest.status === "paid" && paidAt === undefined && !existing.paidAt) {
    data.paidAt = new Date();
  }

  if (touchesFinancials) {
    const nextReverseCharge =
      rest.reverseCharge !== undefined
        ? rest.reverseCharge
        : existing.reverseCharge;
    const restoredVatRate =
      existing.reverseCharge && !nextReverseCharge && rest.vatRate === undefined
        ? VAT_RATE
        : rest.vatRate !== undefined
          ? rest.vatRate
          : (existing.vatRate ?? VAT_RATE);
    try {
      data = await computeFinancials(db, {
        subtotal: rest.subtotal ?? existing.subtotal,
        labourAmount:
          rest.labourAmount !== undefined
            ? rest.labourAmount
            : existing.labourAmount,
        materialsAmount:
          rest.materialsAmount !== undefined
            ? rest.materialsAmount
            : existing.materialsAmount,
        subcontractorId:
          rest.subcontractorId !== undefined
            ? rest.subcontractorId
            : existing.subcontractorId,
        ...rest,
        reverseCharge: nextReverseCharge,
        vatRate: restoredVatRate,
        ...(data.paidAt !== undefined && { paidAt: data.paidAt }),
      });
    } catch (err) {
      if (err instanceof Error && err.message === "UNKNOWN_SUBCONTRACTOR") {
        return c.json({ error: "Selected subcontractor does not exist" }, 400);
      }
      if (
        err instanceof Error &&
        err.message === "INVALID_LABOUR_MATERIALS_SPLIT"
      ) {
        return c.json(
          {
            error:
              "Labour and materials amounts cannot exceed the invoice subtotal.",
          },
          400,
        );
      }
      throw err;
    }
  }
  const [inv] = await db
    .update(invoicesTable)
    .set(data)
    .where(eq(invoicesTable.id, id))
    .returning();
  if (!inv) return c.json({ error: "Not found" }, 404);
  await logAudit(c, "invoice", id, "update", data);
  return c.json(await enrichInvoice(db, inv));
});

router.delete("/invoices/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select({ status: invoicesTable.status })
    .from(invoicesTable)
    .where(eq(invoicesTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  if (existing.status !== "draft") {
    return c.json(
      {
        error:
          "Only draft invoices can be deleted (HMRC VAT Regs require preserving sequential numbering). Mark issued invoices as credited instead.",
      },
      409,
    );
  }
  await db.delete(invoicesTable).where(eq(invoicesTable.id, id));
  await logAudit(c, "invoice", id, "delete", null);
  return c.body(null, 204);
});

export default router;
