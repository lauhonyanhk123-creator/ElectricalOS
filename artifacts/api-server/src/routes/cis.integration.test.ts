import { env } from "cloudflare:test";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { createDb, invoicesTable, subcontractorsTable } from "@workspace/db";
import cisRouter from "./cis";
import { generateId } from "../lib/generateId.js";
import type { AppEnv } from "../types";

/**
 * Integration test: runs the real router against a real (local, migrated)
 * D1 database - see vitest.integration.config.ts and
 * test/apply-migrations.ts. Identity/role is injected directly via
 * `c.set("userId", ...)` / `c.set("_role", ...)` in a small stand-in
 * middleware (mirroring app.ts's real session middleware) rather than
 * routes/index.ts or lib/auth.ts, so production auth code is completely
 * untouched. cisRouter is mounted directly (rather than the full app.ts)
 * so no real Clerk network calls or CORS/rate-limit middleware are
 * involved - the routes/index.ts auth guard this bypasses is exercised
 * separately.
 *
 * cis.ts is the CIS300 return grouping query (see that file for the raw
 * SQL and why it's an INNER JOIN, not a LEFT JOIN) - this is the product's
 * core HMRC-compliance feature, so getting the aggregation right matters
 * more here than almost anywhere else in the app.
 */
function buildApp(role: "admin" | "manager" | "electrician" = "admin") {
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set("db", createDb(env.DB));
    c.set("userId", "integration-test-user");
    c.set("_role", role);
    c.set("logger", {
      warn: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    } as never);
    await next();
  });
  app.route("/", cisRouter);
  return app;
}

const db = createDb(env.DB);

async function seedSubcontractor(
  overrides: Partial<typeof subcontractorsTable.$inferInsert> = {},
) {
  const id = generateId();
  await db.insert(subcontractorsTable).values({
    id,
    companyName: "Test Electrical Ltd",
    cisStatus: "net",
    cisDeductionRate: 20,
    active: true,
    ...overrides,
  });
  return id;
}

async function seedInvoice(
  overrides: Partial<typeof invoicesTable.$inferInsert> & {
    subcontractorId: string;
  },
) {
  const id = generateId();
  await db.insert(invoicesTable).values({
    id,
    invoiceNumber: `INV-TEST-${id.slice(0, 8)}`,
    status: "paid",
    issuedDate: "2026-04-15",
    subtotal: 0,
    vatAmount: 0,
    totalAmount: 0,
    ...overrides,
  });
  return id;
}

describe("GET /cis/returns", () => {
  it("requires at least manager role", async () => {
    const app = buildApp("electrician");
    const res = await app.request("/cis/returns");
    expect(res.status).toBe(403);
  });

  it("groups paid invoices by HMRC 6th-to-5th tax month and subcontractor, excluding materials from labour", async () => {
    const subId = await seedSubcontractor({
      companyName: "CIS Returns Ltd",
      utrNumber: "1234567890",
      cisStatus: "net",
      cisDeductionRate: 20,
      cisVerificationNumber: "V1000000001",
    });
    // Both 2026-04-10 and 2026-05-05 fall in tax month ending 5 May 2026 ("2026-05")
    await seedInvoice({
      subcontractorId: subId,
      issuedDate: "2026-04-10",
      paidAt: new Date("2026-04-10T12:00:00.000Z"),
      status: "paid",
      subtotal: 1200,
      labourAmount: 1000,
      materialsAmount: 200,
      totalAmount: 1200,
      cisDeduction: 200,
    });
    await seedInvoice({
      subcontractorId: subId,
      issuedDate: "2026-04-15",
      paidAt: new Date("2026-05-05T18:00:00.000Z"),
      status: "paid",
      subtotal: 500,
      labourAmount: 500,
      materialsAmount: 0,
      totalAmount: 500,
      cisDeduction: 100,
    });
    // 2026-05-06 falls in the NEXT HMRC tax month ("2026-06": 6 May – 5 Jun)
    await seedInvoice({
      subcontractorId: subId,
      issuedDate: "2026-04-20",
      paidAt: new Date("2026-05-06T09:00:00.000Z"),
      status: "paid",
      subtotal: 400,
      labourAmount: 400,
      materialsAmount: 0,
      totalAmount: 400,
      cisDeduction: 80,
    });

    const app = buildApp();
    const res = await app.request("/cis/returns");
    expect(res.status).toBe(200);
    const rows = (await res.json()) as any;

    const mayRow = rows.find(
      (r: any) =>
        r.company_name === "CIS Returns Ltd" && r.period === "2026-05",
    );
    expect(mayRow).toBeTruthy();
    expect(mayRow.period_start).toBe("2026-04-06");
    expect(mayRow.period_end).toBe("2026-05-05");
    expect(mayRow.materials_cost).toBe(200);
    expect(mayRow.labour_gross).toBe(1500);
    expect(mayRow.gross_payment).toBe(1700);
    expect(mayRow.cis_deducted).toBe(300);
    expect(mayRow.net_payment).toBe(1400);
    expect(mayRow.invoice_count).toBe(2);
    expect(mayRow.utr_number).toBe("1234567890");
    expect(mayRow.cis_verification_number).toBe("V1000000001");
    expect(mayRow.submitted).toBe(false);

    const junRow = rows.find(
      (r: any) =>
        r.company_name === "CIS Returns Ltd" && r.period === "2026-06",
    );
    expect(junRow).toBeTruthy();
    expect(junRow.period_start).toBe("2026-05-06");
    expect(junRow.period_end).toBe("2026-06-05");
    expect(junRow.gross_payment).toBe(400);

    // Persisting a CIS300 submission marks that tax month submitted
    const submitRes = await app.request("/cis/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        taxMonth: "2026-05",
        hmrcReceiptRef: "HMRC-GW-555",
      }),
    });
    expect(submitRes.status).toBe(200);

    const afterSubmit = (await (
      await app.request("/cis/returns")
    ).json()) as any;
    const submittedMay = afterSubmit.find(
      (r: any) =>
        r.company_name === "CIS Returns Ltd" && r.period === "2026-05",
    );
    expect(submittedMay.submitted).toBe(true);
    expect(submittedMay.hmrc_receipt_ref).toBe("HMRC-GW-555");
  });

  it("excludes unpaid invoices from the return", async () => {
    const subId = await seedSubcontractor({
      companyName: "Unpaid Invoice Ltd",
    });
    await seedInvoice({
      subcontractorId: subId,
      issuedDate: "2026-06-01",
      status: "draft",
      totalAmount: 5000,
      cisDeduction: 1000,
    });

    const app = buildApp();
    const res = await app.request("/cis/returns");
    const rows = (await res.json()) as any;

    expect(
      rows.find((r: any) => r.company_name === "Unpaid Invoice Ltd"),
    ).toBeUndefined();
  });

  it("still includes paid invoices for deactivated subcontractors (HMRC CIS reporting)", async () => {
    const subId = await seedSubcontractor({
      companyName: "Inactive Sub Ltd",
      active: false,
    });
    await seedInvoice({
      subcontractorId: subId,
      issuedDate: "2026-06-05",
      status: "paid",
      totalAmount: 800,
      cisDeduction: 160,
    });

    const app = buildApp();
    const res = await app.request("/cis/returns");
    const rows = (await res.json()) as any;

    const row = rows.find((r: any) => r.company_name === "Inactive Sub Ltd");
    expect(row).toBeTruthy();
    expect(row.gross_payment).toBe(800);
    expect(row.cis_deducted).toBe(160);
  });

  it("treats a null cis_deduction as zero rather than nulling out the whole sum", async () => {
    const subId = await seedSubcontractor({ companyName: "No Deduction Ltd" });
    await seedInvoice({
      subcontractorId: subId,
      issuedDate: "2026-07-01",
      status: "paid",
      totalAmount: 300,
      cisDeduction: null,
    });

    const app = buildApp();
    const res = await app.request("/cis/returns");
    const rows = (await res.json()) as any;

    const row = rows.find((r: any) => r.company_name === "No Deduction Ltd");
    expect(row).toBeTruthy();
    expect(row.cis_deducted).toBe(0);
    expect(row.net_payment).toBe(300);
  });
});
