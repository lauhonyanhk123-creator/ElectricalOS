import { Hono } from "hono";
import {
  cisSubmissionsTable,
  invoicesTable,
  subcontractorsTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { CisSubmissionInput } from "@workspace/api-zod";
import { requireRole } from "../lib/auth.js";
import { generateId } from "../lib/generateId.js";
import { getCisTaxMonth, getCisTaxMonthBounds } from "../lib/ukCompliance.js";
import { logAudit } from "./audit.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

/**
 * Compute HMRC CIS300 monthly return lines using the statutory 6th-to-5th tax
 * month based on payment date (`paidAt`, falling back to `issuedDate` for
 * legacy rows without `paidAt`), separating materials cost from deductible
 * labour (never VAT-inclusive `totalAmount`), and joining real submission records.
 */
router.get("/cis/returns", requireRole("manager"), async (c) => {
  try {
    const db = c.get("db");
    const [paidInvoices, subs, submissions] = await Promise.all([
      db.select().from(invoicesTable).where(eq(invoicesTable.status, "paid")),
      db.select().from(subcontractorsTable),
      db.select().from(cisSubmissionsTable),
    ]);

    const subMap = new Map(subs.map((s) => [s.id, s]));
    const submissionMap = new Map(
      submissions.map((sub) => [sub.taxMonth, sub]),
    );

    type Bucket = {
      period: string;
      period_start: string;
      period_end: string;
      subcontractor_id: string;
      company_name: string;
      utr_number: string | null;
      cis_status: string;
      cis_deduction_rate: number;
      cis_verification_number: string | null;
      materials_cost: number;
      labour_gross: number;
      gross_payment: number;
      cis_deducted: number;
      net_payment: number;
      invoice_count: number;
      submitted: boolean;
      submitted_at: string | null;
      hmrc_receipt_ref: string | null;
    };

    const grouped = new Map<string, Bucket>();

    for (const inv of paidInvoices) {
      if (!inv.subcontractorId) continue;
      const sub = subMap.get(inv.subcontractorId);
      if (!sub) continue;

      const payDate = inv.paidAt ?? inv.issuedDate;
      const { taxMonth, periodStart, periodEnd } = getCisTaxMonth(payDate);
      const key = `${taxMonth}::${sub.id}`;

      const materialsCost =
        inv.materialsAmount != null
          ? Math.max(0, Number(inv.materialsAmount))
          : inv.labourAmount != null && inv.subtotal > inv.labourAmount
            ? Math.max(0, inv.subtotal - inv.labourAmount)
            : 0;
      const subtotalNet =
        inv.subtotal > 0
          ? inv.subtotal
          : inv.labourAmount != null
            ? inv.labourAmount + materialsCost
            : Math.max(0, inv.totalAmount - inv.vatAmount);
      const labourGross =
        inv.labourAmount != null
          ? Math.max(0, inv.labourAmount)
          : Math.max(0, subtotalNet - materialsCost);
      const grossExVat =
        Math.round(Math.max(subtotalNet, labourGross + materialsCost) * 100) /
        100;
      const deducted = Math.max(0, Number(inv.cisDeduction ?? 0));
      const submission = submissionMap.get(taxMonth);

      const existing = grouped.get(key);
      if (existing) {
        existing.materials_cost =
          Math.round((existing.materials_cost + materialsCost) * 100) / 100;
        existing.labour_gross =
          Math.round((existing.labour_gross + labourGross) * 100) / 100;
        existing.gross_payment =
          Math.round((existing.gross_payment + grossExVat) * 100) / 100;
        existing.cis_deducted =
          Math.round((existing.cis_deducted + deducted) * 100) / 100;
        existing.net_payment =
          Math.round((existing.gross_payment - existing.cis_deducted) * 100) /
          100;
        existing.invoice_count += 1;
      } else {
        grouped.set(key, {
          period: taxMonth,
          period_start: periodStart,
          period_end: periodEnd,
          subcontractor_id: sub.id,
          company_name: sub.companyName,
          utr_number: sub.utrNumber ?? null,
          cis_status: sub.cisStatus,
          cis_deduction_rate: sub.cisDeductionRate,
          cis_verification_number: sub.cisVerificationNumber ?? null,
          materials_cost: Math.round(materialsCost * 100) / 100,
          labour_gross: Math.round(labourGross * 100) / 100,
          gross_payment: grossExVat,
          cis_deducted: Math.round(deducted * 100) / 100,
          net_payment: Math.round((grossExVat - deducted) * 100) / 100,
          invoice_count: 1,
          submitted: Boolean(submission?.submitted),
          submitted_at: submission?.submittedAt
            ? new Date(submission.submittedAt).toISOString()
            : null,
          hmrc_receipt_ref: submission?.hmrcReceiptRef ?? null,
        });
      }
    }

    const rows = Array.from(grouped.values()).sort((a, b) =>
      b.period !== a.period
        ? b.period.localeCompare(a.period)
        : a.company_name.localeCompare(b.company_name),
    );
    return c.json(rows);
  } catch (err) {
    c.get("logger").error({ err }, "CIS returns query failed");
    return c.json({ error: "Failed to load CIS returns" }, 500);
  }
});

router.post("/cis/submissions", requireRole("admin"), async (c) => {
  const parsed = CisSubmissionInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const db = c.get("db");
  const { taxMonth, hmrcReceiptRef, nilReturn, notes } = parsed.data;
  const { periodStart, periodEnd } = getCisTaxMonthBounds(taxMonth);
  const now = new Date();
  const id = generateId();
  const submittedBy = c.get("userId") ?? null;

  const [existing] = await db
    .select()
    .from(cisSubmissionsTable)
    .where(eq(cisSubmissionsTable.taxMonth, taxMonth));
  if (existing?.submitted) {
    return c.json(
      {
        error: `CIS300 return for tax month ${taxMonth} has already been marked submitted.`,
      },
      409,
    );
  }

  const [record] = await db
    .insert(cisSubmissionsTable)
    .values({
      id,
      taxMonth,
      periodStart,
      periodEnd,
      submitted: true,
      submittedAt: now,
      submittedBy,
      hmrcReceiptRef: hmrcReceiptRef ?? null,
      nilReturn: nilReturn ?? false,
      notes: notes ?? null,
    })
    .onConflictDoNothing({ target: cisSubmissionsTable.taxMonth })
    .returning();

  if (!record) {
    return c.json(
      {
        error: `CIS300 return for tax month ${taxMonth} has already been marked submitted.`,
      },
      409,
    );
  }

  await logAudit(c, "cis_submission", record.id, "submit", {
    taxMonth,
    hmrcReceiptRef: record.hmrcReceiptRef,
  });

  return c.json({
    ...record,
    submittedAt: new Date(record.submittedAt).toISOString(),
  });
});

export default router;
