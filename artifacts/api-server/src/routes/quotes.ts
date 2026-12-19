import { Hono } from "hono";
import type { Database } from "@workspace/db";
import {
  quotesTable,
  lineItemsTable,
  clientsTable,
  jobsTable,
  invoicesTable,
  companySettingsTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { CreateQuoteInput, UpdateQuoteInput } from "@workspace/api-zod";
import { logAudit } from "./audit.js";
import { requireRole } from "../lib/auth.js";
import { generateId, nextSeqNumber } from "../lib/generateId.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

const VAT_RATE = 0.2;

async function getSettingPrefix(
  db: Database,
  key: "quotePrefix" | "jobPrefix" | "invoicePrefix",
  fallback: string,
): Promise<string> {
  const [row] = await db
    .select({ data: companySettingsTable.data })
    .from(companySettingsTable)
    .where(eq(companySettingsTable.id, 1));
  const raw = (row?.data as Record<string, unknown> | undefined)?.[key];
  if (typeof raw === "string" && /^[A-Z0-9]{1,8}$/i.test(raw.trim())) {
    return raw.trim().toUpperCase();
  }
  return fallback;
}

async function enrichQuote(
  db: Database,
  quote: typeof quotesTable.$inferSelect,
) {
  const [lineItems, [client]] = await Promise.all([
    db
      .select()
      .from(lineItemsTable)
      .where(eq(lineItemsTable.quoteId, quote.id)),
    quote.clientId
      ? db
          .select({
            companyName: clientsTable.companyName,
            address: clientsTable.address,
            billingAddress: clientsTable.billingAddress,
          })
          .from(clientsTable)
          .where(eq(clientsTable.id, quote.clientId))
      : Promise.resolve([null]),
  ]);
  return {
    ...quote,
    lineItems,
    clientName: client?.companyName ?? null,
    clientAddress: client?.billingAddress ?? client?.address ?? null,
  };
}

/** Recompute subtotal/VAT/total server-side from line items — never trust client totals. */
function computeTotalsFromLineItems(
  lineItems: Array<{ quantity?: number; unitPrice?: number; total?: number }>,
  vatRate = VAT_RATE,
  reverseCharge = false,
) {
  const effectiveVatRate = reverseCharge ? 0 : vatRate;
  const subtotal =
    Math.round(
      lineItems.reduce(
        (sum, li) =>
          sum +
          Math.max(0, Number(li.quantity) || 0) *
            Math.max(0, Number(li.unitPrice) || 0),
        0,
      ) * 100,
    ) / 100;
  const vatAmount = reverseCharge
    ? 0
    : Math.round(subtotal * effectiveVatRate * 100) / 100;
  const totalAmount = Math.round((subtotal + vatAmount) * 100) / 100;
  return {
    subtotal,
    vatRate: effectiveVatRate,
    reverseCharge,
    vatAmount,
    totalAmount,
  };
}

router.get("/quotes", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const [quotes, allLines, clients] = await Promise.all([
    db.select().from(quotesTable).orderBy(quotesTable.createdAt),
    db.select().from(lineItemsTable),
    db
      .select({
        id: clientsTable.id,
        companyName: clientsTable.companyName,
        address: clientsTable.address,
        billingAddress: clientsTable.billingAddress,
      })
      .from(clientsTable),
  ]);

  const linesByQuote = new Map<
    string,
    (typeof lineItemsTable.$inferSelect)[]
  >();
  for (const li of allLines) {
    const arr = linesByQuote.get(li.quoteId) ?? [];
    arr.push(li);
    linesByQuote.set(li.quoteId, arr);
  }
  const clientMap = new Map(clients.map((cl) => [cl.id, cl]));

  return c.json(
    quotes.map((q) => {
      const cl = q.clientId ? clientMap.get(q.clientId) : undefined;
      return {
        ...q,
        lineItems: linesByQuote.get(q.id) ?? [],
        clientName: cl?.companyName ?? null,
        clientAddress: cl?.billingAddress ?? cl?.address ?? null,
      };
    }),
  );
});

router.post("/quotes", requireRole("manager"), async (c) => {
  const parsed = CreateQuoteInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const { lineItems, vatRate, reverseCharge, ...data } = parsed.data;
  const effectiveReverseCharge = Boolean(reverseCharge);
  const effectiveVatRate = effectiveReverseCharge ? 0 : (vatRate ?? VAT_RATE);
  const totals = lineItems?.length
    ? computeTotalsFromLineItems(
        lineItems,
        effectiveVatRate,
        effectiveReverseCharge,
      )
    : {
        subtotal: 0,
        vatRate: effectiveVatRate,
        reverseCharge: effectiveReverseCharge,
        vatAmount: 0,
        totalAmount: 0,
      };
  const id = generateId();

  const prefix = await getSettingPrefix(db, "quotePrefix", "QT");
  const quoteNumber = await nextSeqNumber(db, "quotes", prefix);
  const lineItemRows = (lineItems ?? []).map((li) => {
    const quantity = Math.max(0, Number(li.quantity) || 0);
    const unitPrice = Math.max(0, Number(li.unitPrice) || 0);
    return {
      ...li,
      quantity,
      unitPrice,
      id: generateId(),
      quoteId: id,
      total: Math.round(quantity * unitPrice * 100) / 100,
    };
  });

  const insertQuote = db
    .insert(quotesTable)
    .values({ id, quoteNumber, ...data, ...totals })
    .returning();

  const [[quote]] = lineItemRows.length
    ? await db.batch([
        insertQuote,
        db.insert(lineItemsTable).values(lineItemRows),
      ])
    : [await insertQuote];

  await logAudit(c, "quote", id, "create", {
    quoteNumber: quote.quoteNumber,
    status: data.status,
  });
  return c.json(await enrichQuote(db, quote), 201);
});

router.get("/quotes/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [quote] = await db
    .select()
    .from(quotesTable)
    .where(eq(quotesTable.id, id));
  if (!quote) return c.json({ error: "Not found" }, 404);
  return c.json(await enrichQuote(db, quote));
});

router.patch("/quotes/:id", requireRole("manager"), async (c) => {
  const parsed = UpdateQuoteInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const id = c.req.param("id");
  const { lineItems, sentAt, vatRate, reverseCharge, ...data } = parsed.data;

  const [existing] = await db
    .select()
    .from(quotesTable)
    .where(eq(quotesTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);

  const nextReverseCharge =
    reverseCharge !== undefined ? reverseCharge : existing.reverseCharge;
  const nextVatRate = nextReverseCharge
    ? 0
    : vatRate !== undefined
      ? vatRate
      : existing.reverseCharge && !nextReverseCharge
        ? VAT_RATE
        : (existing.vatRate ?? VAT_RATE);

  const touchesQuotePricing =
    lineItems !== undefined ||
    vatRate !== undefined ||
    reverseCharge !== undefined;
  if (existing.status === "accepted" && touchesQuotePricing) {
    return c.json(
      {
        error: "Cannot alter pricing, VAT, or line items on an accepted quote.",
      },
      409,
    );
  }

  let totals: Record<string, unknown> = {};
  if (lineItems !== undefined) {
    totals = lineItems.length
      ? computeTotalsFromLineItems(lineItems, nextVatRate, nextReverseCharge)
      : {
          subtotal: 0,
          vatRate: nextVatRate,
          reverseCharge: nextReverseCharge,
          vatAmount: 0,
          totalAmount: 0,
        };
  } else if (vatRate !== undefined || reverseCharge !== undefined) {
    const vatAmount = nextReverseCharge
      ? 0
      : Math.round(existing.subtotal * nextVatRate * 100) / 100;
    totals = {
      vatRate: nextVatRate,
      reverseCharge: nextReverseCharge,
      vatAmount,
      totalAmount: Math.round((existing.subtotal + vatAmount) * 100) / 100,
    };
  }

  const updateQuote = db
    .update(quotesTable)
    .set({
      ...data,
      ...totals,
      ...(sentAt !== undefined && { sentAt: new Date(sentAt) }),
    })
    .where(eq(quotesTable.id, id))
    .returning();

  let quote: typeof quotesTable.$inferSelect | undefined;
  if (lineItems !== undefined) {
    const lineItemRows = lineItems.map((li) => {
      const quantity = Math.max(0, Number(li.quantity) || 0);
      const unitPrice = Math.max(0, Number(li.unitPrice) || 0);
      return {
        ...li,
        quantity,
        unitPrice,
        id: generateId(),
        quoteId: id,
        total: Math.round(quantity * unitPrice * 100) / 100,
      };
    });
    const statements = [
      updateQuote,
      db.delete(lineItemsTable).where(eq(lineItemsTable.quoteId, id)),
      ...(lineItemRows.length
        ? [db.insert(lineItemsTable).values(lineItemRows)]
        : []),
    ] as const;
    const [updated] = await db.batch(statements as any);
    quote = (updated as (typeof quotesTable.$inferSelect)[])[0];
  } else {
    [quote] = await updateQuote;
  }
  if (!quote) return c.json({ error: "Not found" }, 404);

  await logAudit(c, "quote", id, "update", data);
  return c.json(await enrichQuote(db, quote));
});

router.post("/quotes/:id/convert-to-job", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [quote] = await db
    .select()
    .from(quotesTable)
    .where(eq(quotesTable.id, id));
  if (!quote) return c.json({ error: "Not found" }, 404);
  if (quote.jobId) {
    const [existingJob] = await db
      .select()
      .from(jobsTable)
      .where(eq(jobsTable.id, quote.jobId));
    if (existingJob) {
      return c.json({ job: existingJob, alreadyLinked: true });
    }
  }
  const [client] = quote.clientId
    ? await db
        .select({
          companyName: clientsTable.companyName,
          address: clientsTable.address,
        })
        .from(clientsTable)
        .where(eq(clientsTable.id, quote.clientId))
    : [null];
  const jobId = generateId();
  const prefix = await getSettingPrefix(db, "jobPrefix", "EL");
  const jobNumber = await nextSeqNumber(db, "jobs", prefix);
  const [createdJob] = await db
    .insert(jobsTable)
    .values({
      id: jobId,
      jobNumber,
      title: quote.title || `Works from ${quote.quoteNumber}`,
      clientId: quote.clientId,
      siteAddress: client?.address ?? null,
      value: quote.subtotal,
      status: quote.status === "accepted" ? "active" : "quoted",
      description: quote.notes ?? `Converted from quote ${quote.quoteNumber}`,
    })
    .returning();
  await db.update(quotesTable).set({ jobId }).where(eq(quotesTable.id, id));
  await logAudit(c, "quote", id, "convert_to_job", { jobId, jobNumber });
  return c.json(
    {
      job: { ...createdJob, clientName: client?.companyName ?? null },
      alreadyLinked: false,
    },
    201,
  );
});

router.post(
  "/quotes/:id/convert-to-invoice",
  requireRole("manager"),
  async (c) => {
    const db = c.get("db");
    const id = c.req.param("id");
    const [quote] = await db
      .select()
      .from(quotesTable)
      .where(eq(quotesTable.id, id));
    if (!quote) return c.json({ error: "Not found" }, 404);
    if (
      quote.status === "draft" ||
      quote.status === "declined" ||
      quote.status === "expired"
    ) {
      return c.json(
        { error: `Cannot convert a ${quote.status} quote to an invoice.` },
        409,
      );
    }
    const [existingInv] = await db
      .select()
      .from(invoicesTable)
      .where(eq(invoicesTable.quoteId, quote.id))
      .limit(1);
    if (existingInv) {
      let parsedLines: unknown[] = [];
      try {
        const raw = JSON.parse(existingInv.lineItems || "[]");
        if (Array.isArray(raw)) parsedLines = raw;
      } catch {
        parsedLines = [];
      }
      return c.json({
        ...existingInv,
        lineItems: parsedLines,
        alreadyLinked: true,
      });
    }

    const lines = await db
      .select()
      .from(lineItemsTable)
      .where(eq(lineItemsTable.quoteId, id));

    const invoiceId = generateId();
    const prefix = await getSettingPrefix(db, "invoicePrefix", "INV");
    const invoiceNumber = await nextSeqNumber(db, "invoices", prefix);
    const today = new Date().toISOString().slice(0, 10);
    const due = new Date(Date.now() + 30 * 86400_000)
      .toISOString()
      .slice(0, 10);

    const [created] = await db
      .insert(invoicesTable)
      .values({
        id: invoiceId,
        invoiceNumber,
        clientId: quote.clientId,
        jobId: quote.jobId,
        quoteId: quote.id,
        subtotal: quote.subtotal,
        vatRate: quote.vatRate ?? VAT_RATE,
        reverseCharge: quote.reverseCharge ?? false,
        vatAmount: quote.vatAmount,
        totalAmount: quote.totalAmount,
        lineItems: JSON.stringify(
          lines.map((l) => ({
            id: l.id,
            description: l.description,
            quantity: l.quantity,
            unit: l.unit,
            unitPrice: l.unitPrice,
            total: l.total,
          })),
        ),
        status: "draft",
        issuedDate: today,
        dueDate: due,
        notes: quote.notes ?? `Raised from quote ${quote.quoteNumber}`,
      })
      .returning();

    await logAudit(c, "quote", id, "convert_to_invoice", {
      invoiceId,
      invoiceNumber,
    });
    return c.json({ ...created, lineItems: lines }, 201);
  },
);

router.delete("/quotes/:id", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [existing] = await db
    .select({ id: quotesTable.id })
    .from(quotesTable)
    .where(eq(quotesTable.id, id));
  if (!existing) return c.json({ error: "Not found" }, 404);
  await db.batch([
    db.delete(lineItemsTable).where(eq(lineItemsTable.quoteId, id)),
    db.delete(quotesTable).where(eq(quotesTable.id, id)),
  ]);
  await logAudit(c, "quote", id, "delete", null);
  return c.body(null, 204);
});

export default router;
