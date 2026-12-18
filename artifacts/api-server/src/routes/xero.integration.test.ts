import { env } from "cloudflare:test";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDb,
  clientsTable,
  invoicesTable,
  purchaseOrdersTable,
  subcontractorsTable,
  xeroBillMapTable,
  xeroClientMapTable,
  xeroConnectionTable,
  xeroCreditNoteMapTable,
  xeroInvoiceMapTable,
  xeroSupplierMapTable,
  xeroSyncLogTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import xeroRouter from "./xero";
import { decryptToken } from "../lib/tokenCrypto";
import type { AppEnv, Bindings } from "../types";

function buildApp() {
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set("db", createDb(env.DB));
    c.set("userId", "integration-test-user");
    c.set("_role", "admin");
    c.set("logger", {
      warn: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    } as never);
    await next();
  });
  app.route("/", xeroRouter);
  return app;
}

const db = createDb(env.DB);

function testBindings(): Bindings {
  return {
    ...env,
    XERO_CLIENT_ID: "test-xero-client-id",
    XERO_CLIENT_SECRET: "test-xero-client-secret",
    XERO_REDIRECT_URI: "http://localhost:5173/api/xero/callback",
  } as Bindings;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function seedConnection(
  overrides: Partial<typeof xeroConnectionTable.$inferInsert> = {},
) {
  const now = new Date();
  await db.delete(xeroConnectionTable);
  await db.insert(xeroConnectionTable).values({
    id: "singleton",
    tenantId: "tenant-uk-1",
    tenantName: "ElectricalOS Test Ltd",
    accessToken: "access-token-1",
    refreshToken: "refresh-token-1",
    expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    salesAccountCode: "200",
    purchasesAccountCode: "310",
    connectedAt: now,
    updatedAt: now,
    ...overrides,
  });
}

beforeEach(async () => {
  await db.delete(xeroSyncLogTable);
  await db.delete(xeroCreditNoteMapTable);
  await db.delete(xeroBillMapTable);
  await db.delete(xeroSupplierMapTable);
  await db.delete(xeroInvoiceMapTable);
  await db.delete(xeroClientMapTable);
  await db.delete(xeroConnectionTable);
  await db.delete(purchaseOrdersTable);
  await db.delete(subcontractorsTable);
  await db.delete(invoicesTable);
  await db.delete(clientsTable);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Xero integration routes", () => {
  it("fetches active chart of accounts and persists default account code settings", async () => {
    await seedConnection({
      salesAccountCode: null,
      purchasesAccountCode: null,
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        Accounts: [
          {
            AccountID: "a1",
            Code: "200",
            Name: "Sales",
            Type: "REVENUE",
            Class: "REVENUE",
            Status: "ACTIVE",
          },
          {
            AccountID: "a2",
            Code: "310",
            Name: "Cost of Goods Sold",
            Type: "DIRECTCOSTS",
            Class: "EXPENSE",
            Status: "ACTIVE",
          },
          {
            AccountID: "a3",
            Code: "999",
            Name: "Archived",
            Type: "EXPENSE",
            Class: "EXPENSE",
            Status: "ARCHIVED",
          },
        ],
      }),
    );

    const app = buildApp();
    const accountsRes = await app.request(
      "/xero/accounts",
      undefined,
      testBindings(),
    );
    expect(accountsRes.status).toBe(200);
    const accountsBody = (await accountsRes.json()) as any;
    expect(accountsBody.connected).toBe(true);
    expect(accountsBody.accounts).toEqual([
      { code: "200", name: "Sales", type: "REVENUE", class: "REVENUE" },
      {
        code: "310",
        name: "Cost of Goods Sold",
        type: "DIRECTCOSTS",
        class: "EXPENSE",
      },
    ]);

    const putRes = await app.request(
      "/xero/settings",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salesAccountCode: "200",
          purchasesAccountCode: "310",
        }),
      },
      testBindings(),
    );
    expect(putRes.status).toBe(200);
    expect(await putRes.json()).toEqual({
      salesAccountCode: "200",
      purchasesAccountCode: "310",
    });

    const statusRes = await app.request(
      "/xero/status",
      undefined,
      testBindings(),
    );
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as any;
    expect(statusBody.connected).toBe(true);
    expect(statusBody.tenantName).toBe("ElectricalOS Test Ltd");
    expect(statusBody.salesAccountCode).toBe("200");
    expect(statusBody.purchasesAccountCode).toBe("310");
  });

  it("syncs active invoices with Pascal-case LineAmountTypes and skips unsynced credited invoices", async () => {
    await seedConnection();
    await db.insert(clientsTable).values({
      id: "c-1",
      companyName: "Midlands Commercial Ltd",
      email: "accounts@midlands.co.uk",
    });
    await db.insert(invoicesTable).values([
      {
        id: "inv-sent",
        invoiceNumber: "INV-2026-001",
        clientId: "c-1",
        subtotal: 1500,
        vatAmount: 300,
        totalAmount: 1800,
        status: "sent",
        issuedDate: "2026-12-01",
        dueDate: "2026-12-31",
      },
      {
        id: "inv-credited",
        invoiceNumber: "INV-2026-002",
        clientId: "c-1",
        subtotal: 500,
        vatAmount: 100,
        totalAmount: 600,
        status: "credited",
        issuedDate: "2026-12-02",
        dueDate: "2026-12-31",
      },
    ]);

    const postedBodies: Array<{ url: string; body: any }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      postedBodies.push({ url, body });

      if (url.endsWith("/Contacts")) {
        return jsonResponse({ Contacts: [{ ContactID: "xero-contact-1" }] });
      }
      if (url.endsWith("/Invoices")) {
        return jsonResponse({ Invoices: [{ InvoiceID: "xero-inv-1" }] });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const app = buildApp();
    const res = await app.request(
      "/xero/sync/invoices",
      { method: "POST" },
      testBindings(),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ synced: 1, failed: 0, errors: [] });

    // Only the sent invoice should have been posted (never a brand-new VOIDED invoice)
    const invoicePosts = postedBodies.filter((p) =>
      p.url.endsWith("/Invoices"),
    );
    expect(invoicePosts).toHaveLength(1);
    const xeroInv = invoicePosts[0].body.Invoices[0];
    expect(xeroInv.Type).toBe("ACCREC");
    expect(xeroInv.Status).toBe("AUTHORISED");
    expect(xeroInv.LineAmountTypes).toBe("Exclusive");
    expect(xeroInv.LineItems[0]).toMatchObject({
      UnitAmount: 1500,
      TaxType: "OUTPUT2",
      TaxAmount: 300,
      AccountCode: "200",
    });

    const maps = await db.select().from(xeroInvoiceMapTable);
    expect(maps).toHaveLength(1);
    expect(maps[0]).toMatchObject({
      invoiceId: "inv-sent",
      xeroInvoiceId: "xero-inv-1",
    });
  });

  it("syncs credited invoices as ACCRECCREDIT notes", async () => {
    await seedConnection();
    await db
      .insert(clientsTable)
      .values({ id: "c-1", companyName: "Midlands Commercial Ltd" });
    await db.insert(xeroClientMapTable).values({
      clientId: "c-1",
      xeroContactId: "xero-contact-1",
      syncedAt: new Date(),
    });
    await db.insert(invoicesTable).values({
      id: "inv-credited",
      invoiceNumber: "INV-2026-002",
      clientId: "c-1",
      subtotal: 500,
      vatAmount: 100,
      totalAmount: 600,
      status: "credited",
      issuedDate: "2026-12-02",
    });

    let postedCreditNote: any = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/CreditNotes")) {
        postedCreditNote = JSON.parse(String(init?.body)).CreditNotes[0];
        return jsonResponse({ CreditNotes: [{ CreditNoteID: "xero-cn-1" }] });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const app = buildApp();
    const res = await app.request(
      "/xero/sync/credit-notes",
      { method: "POST" },
      testBindings(),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ synced: 1, failed: 0, errors: [] });
    expect(postedCreditNote).toMatchObject({
      Type: "ACCRECCREDIT",
      LineAmountTypes: "Exclusive",
      Contact: { ContactID: "xero-contact-1" },
    });

    const cnMaps = await db.select().from(xeroCreditNoteMapTable);
    expect(cnMaps).toHaveLength(1);
    expect(cnMaps[0]).toMatchObject({
      invoiceId: "inv-credited",
      xeroCreditNoteId: "xero-cn-1",
    });
  });

  it("syncs purchase orders as ACCPAY bills with CIS deduction for net subcontractors", async () => {
    await seedConnection();
    await db.insert(subcontractorsTable).values({
      id: "sub-1",
      companyName: "Mercer Testing Ltd",
      cisStatus: "net",
      cisDeductionRate: 20,
    });
    await db.insert(purchaseOrdersTable).values({
      id: "po-1",
      poNumber: "PO-2026-001",
      supplier: "mercer testing ltd", // case-insensitive match
      description: "Periodic EICR testing",
      amount: 400,
      vatAmount: 80,
      totalAmount: 480,
      status: "ordered",
      orderDate: "2026-12-03",
    });

    let postedBill: any = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/Contacts")) {
        return jsonResponse({ Contacts: [{ ContactID: "xero-supplier-1" }] });
      }
      if (url.endsWith("/Invoices")) {
        postedBill = JSON.parse(String(init?.body)).Invoices[0];
        return jsonResponse({ Invoices: [{ InvoiceID: "xero-bill-1" }] });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const app = buildApp();
    const res = await app.request(
      "/xero/sync/bills",
      { method: "POST" },
      testBindings(),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ synced: 1, failed: 0, errors: [] });

    expect(postedBill).toMatchObject({
      Type: "ACCPAY",
      Status: "AUTHORISED",
      LineAmountTypes: "Exclusive",
      Contact: { ContactID: "xero-supplier-1" },
      CISDeduction: 80,
    });
    expect(postedBill.LineItems[0]).toMatchObject({
      TaxType: "INPUT2",
      AccountCode: "310",
    });
  });

  it("pulls paid invoices from Xero and marks local invoices as paid", async () => {
    await seedConnection();
    await db.insert(invoicesTable).values({
      id: "inv-1",
      invoiceNumber: "INV-2026-010",
      subtotal: 1000,
      vatAmount: 200,
      totalAmount: 1200,
      status: "sent",
      issuedDate: "2026-12-01",
    });
    await db.insert(xeroInvoiceMapTable).values({
      invoiceId: "inv-1",
      xeroInvoiceId: "xero-inv-paid",
      syncedAt: new Date(),
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ Invoices: [{ InvoiceID: "xero-inv-paid" }] }),
    );

    const app = buildApp();
    const res = await app.request(
      "/xero/pull/payments",
      { method: "POST" },
      testBindings(),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ checked: 1, updated: 1 });

    const [updatedInv] = await db
      .select()
      .from(invoicesTable)
      .where(eq(invoicesTable.id, "inv-1"));
    expect(updatedInv.status).toBe("paid");
    expect(updatedInv.paidAt).toBeInstanceOf(Date);
  });

  it("refreshes expired access tokens automatically before calling Xero API", async () => {
    await seedConnection({
      expiresAt: new Date(Date.now() - 60 * 1000), // already expired
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url === "https://identity.xero.com/connect/token") {
          return jsonResponse({
            access_token: "refreshed-access-token",
            refresh_token: "refreshed-refresh-token",
            expires_in: 1800,
          });
        }
        if (url.endsWith("/Accounts")) {
          return jsonResponse({ Accounts: [] });
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

    const app = buildApp();
    const res = await app.request("/xero/accounts", undefined, {
      ...testBindings(),
      BETTER_AUTH_SECRET: "",
    } as Bindings);
    expect(res.status).toBe(200);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const [conn] = await db.select().from(xeroConnectionTable);
    expect(conn.accessToken).toBe("refreshed-access-token");
    expect(conn.refreshToken).toBe("refreshed-refresh-token");
  });

  it("encrypts refreshed OAuth tokens at rest using AES-GCM when BETTER_AUTH_SECRET is configured", async () => {
    const secret = "integration-test-secret-with-at-least-32-chars";
    await seedConnection({
      expiresAt: new Date(Date.now() - 10_000),
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "https://identity.xero.com/connect/token") {
        return jsonResponse({
          access_token: "secret-access-token",
          refresh_token: "secret-refresh-token",
          expires_in: 1800,
        });
      }
      if (url.endsWith("/Accounts")) {
        return jsonResponse({ Accounts: [] });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const app = buildApp();
    const res = await app.request("/xero/accounts", undefined, {
      ...testBindings(),
      BETTER_AUTH_SECRET: secret,
    } as Bindings);
    expect(res.status).toBe(200);

    const [conn] = await db.select().from(xeroConnectionTable);
    expect(conn.accessToken.startsWith("enc:v1:")).toBe(true);
    expect(conn.refreshToken.startsWith("enc:v1:")).toBe(true);
    expect(await decryptToken(conn.accessToken, secret)).toBe(
      "secret-access-token",
    );
    expect(await decryptToken(conn.refreshToken, secret)).toBe(
      "secret-refresh-token",
    );
  });
});
