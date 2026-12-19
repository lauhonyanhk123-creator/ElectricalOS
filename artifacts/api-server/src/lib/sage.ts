import {
  sageConnectionTable,
  sageClientMapTable,
  sageInvoiceMapTable,
  sageQuoteMapTable,
  clientsTable,
  invoicesTable,
  quotesTable,
  lineItemsTable,
} from "@workspace/db";
import type { Database } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { Bindings } from "../types";
import { decryptToken, encryptToken } from "./tokenCrypto.js";

const SAGE_AUTH_URL = "https://www.sageone.com/oauth2/auth/central";
const SAGE_TOKEN_URL = "https://oauth.accounting.sage.com/token";
const SAGE_API_BASE = "https://api.accounting.sage.com/v3.1";

function sageTaxRateId(
  vatRate: number,
  vatAmount: number,
  reverseCharge: boolean,
): string {
  if (reverseCharge) return "GB_REVERSE_CHARGE";
  if (vatAmount <= 0 || vatRate <= 0) return "GB_ZERO";
  if (Math.abs(vatRate - 0.05) < 0.005) return "GB_LOWER";
  return "GB_STANDARD";
}

async function runBatched<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  concurrency = 1,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker()),
  );
  return results;
}

// ─── Credentials ────────────────────────────────────────────────────────────

function creds(env: Bindings) {
  const id = env.SAGE_CLIENT_ID;
  const secret = env.SAGE_CLIENT_SECRET;
  if (!id || !secret)
    throw new Error("SAGE_CLIENT_ID / SAGE_CLIENT_SECRET not configured");
  return { id, secret };
}

// ─── Connection helpers ──────────────────────────────────────────────────────

export async function getConnection(db: Database) {
  const [conn] = await db.select().from(sageConnectionTable).limit(1);
  return conn ?? null;
}

async function refreshIfNeeded(
  db: Database,
  env: Bindings,
  conn: typeof sageConnectionTable.$inferSelect,
) {
  // Refresh 5 min before expiry
  if (Date.now() < new Date(conn.expiresAt).getTime() - 5 * 60 * 1000)
    return conn;
  return doRefresh(db, env, conn);
}

async function doRefresh(
  db: Database,
  env: Bindings,
  conn: typeof sageConnectionTable.$inferSelect,
) {
  const { id, secret } = creds(env);
  const plainRefresh = await decryptToken(
    conn.refreshToken,
    env.BETTER_AUTH_SECRET,
  );
  const r = await fetch(SAGE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: plainRefresh,
      client_id: id,
      client_secret: secret,
    }),
  });
  if (!r.ok) {
    const latest = await getConnection(db);
    if (
      latest &&
      latest.refreshToken !== conn.refreshToken &&
      Date.now() < new Date(latest.expiresAt).getTime() - 60_000
    ) {
      return latest;
    }
    throw new Error(
      `Sage token refresh failed: ${r.status} ${(await r.text().catch(() => "")).slice(0, 500)}`,
    );
  }

  const t = (await r.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };
  const expiresAt = new Date(Date.now() + t.expires_in * 1000);
  const updatedAt = new Date();
  const [encAccess, encRefresh] = await Promise.all([
    encryptToken(t.access_token, env.BETTER_AUTH_SECRET),
    t.refresh_token
      ? encryptToken(t.refresh_token, env.BETTER_AUTH_SECRET)
      : Promise.resolve(conn.refreshToken),
  ]);

  const [updated] = await db
    .update(sageConnectionTable)
    .set({
      accessToken: encAccess,
      refreshToken: encRefresh,
      expiresAt,
      updatedAt,
    })
    .where(eq(sageConnectionTable.id, conn.id))
    .returning();
  return updated;
}

async function ensureFreshConnection(db: Database, env: Bindings) {
  const conn = await getConnection(db);
  if (!conn) throw new Error("Sage not connected");
  return refreshIfNeeded(db, env, conn);
}

async function sageFetch(
  db: Database,
  env: Bindings,
  path: string,
  opts: RequestInit = {},
) {
  const fresh = await ensureFreshConnection(db, env);
  const accessToken = await decryptToken(
    fresh.accessToken,
    env.BETTER_AUTH_SECRET,
  );

  const url = `${SAGE_API_BASE}${path}`;
  const r = await fetch(url, {
    ...opts,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...((opts.headers as Record<string, string>) ?? {}),
    },
  });
  if (!r.ok) throw new Error(`Sage API ${r.status}: ${await r.text()}`);
  return r.json() as Promise<Record<string, unknown>>;
}

// ─── OAuth ───────────────────────────────────────────────────────────────────

export function buildAuthUrl(env: Bindings, state: string) {
  const { id } = creds(env);
  const redirectUri = env.SAGE_REDIRECT_URI;
  if (!redirectUri) throw new Error("SAGE_REDIRECT_URI not configured");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: id,
    redirect_uri: redirectUri,
    scope: "full_access",
    filter: "apiv3.1",
    state,
  });
  return `${SAGE_AUTH_URL}?${params}`;
}

export async function exchangeCode(env: Bindings, code: string) {
  const { id, secret } = creds(env);
  const redirectUri = env.SAGE_REDIRECT_URI;
  if (!redirectUri) throw new Error("SAGE_REDIRECT_URI not configured");
  const r = await fetch(SAGE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: id,
      client_secret: secret,
    }),
  });
  if (!r.ok)
    throw new Error(
      `Sage auth code exchange failed: ${r.status} ${await r.text()}`,
    );
  return r.json() as Promise<{
    access_token: string;
    refresh_token: string;
    expires_in: number;
  }>;
}

export async function fetchBusiness(accessToken: string) {
  const r = await fetch(`${SAGE_API_BASE}/business`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  if (!r.ok) throw new Error(`Failed to fetch Sage business: ${r.status}`);
  const data = (await r.json()) as {
    $items?: Array<{ id: string; name?: string }>;
  };
  const first = data.$items?.[0];
  if (!first) throw new Error("No Sage business found for this account.");
  return { businessId: first.id, businessName: first.name ?? null };
}

export async function storeConnection(
  db: Database,
  tokens: { access_token: string; refresh_token: string; expires_in: number },
  businessId: string,
  businessName: string | null,
  secret?: string,
) {
  const now = new Date();
  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000);
  const [accessToken, refreshToken] = await Promise.all([
    encryptToken(tokens.access_token, secret),
    encryptToken(tokens.refresh_token, secret),
  ]);
  await db.delete(sageConnectionTable);
  await db.insert(sageConnectionTable).values({
    id: "singleton",
    businessId,
    businessName,
    accessToken,
    refreshToken,
    expiresAt,
    connectedAt: now,
    updatedAt: now,
  });
}

export async function disconnect(db: Database) {
  await db.delete(sageConnectionTable);
  await db.delete(sageClientMapTable);
  await db.delete(sageInvoiceMapTable);
  await db.delete(sageQuoteMapTable);
}

// ─── Contact sync ─────────────────────────────────────────────────────────────

export async function syncContact(
  db: Database,
  env: Bindings,
  clientId: string,
) {
  const [client] = await db
    .select()
    .from(clientsTable)
    .where(eq(clientsTable.id, clientId));
  if (!client) throw new Error(`Client ${clientId} not found`);

  const [existing] = await db
    .select()
    .from(sageClientMapTable)
    .where(eq(sageClientMapTable.clientId, clientId));

  const contact: Record<string, unknown> = {
    name: client.companyName,
    contact_type_ids: ["CUSTOMER"],
  };
  if (client.email) contact.main_contact_person = { email: client.email };

  const method = existing ? "PUT" : "POST";
  const path = existing ? `/contacts/${existing.sageContactId}` : "/contacts";

  const r = (await sageFetch(db, env, path, {
    method,
    body: JSON.stringify({ contact }),
  })) as { id?: string; contact?: { id?: string } };

  const sageContactId = r.id ?? r.contact?.id ?? existing?.sageContactId;
  if (!sageContactId) throw new Error("No contact id returned from Sage");

  await db
    .insert(sageClientMapTable)
    .values({ clientId, sageContactId, syncedAt: new Date() })
    .onConflictDoUpdate({
      target: sageClientMapTable.clientId,
      set: { sageContactId, syncedAt: new Date() },
    });

  return { clientId, sageContactId };
}

export async function syncAllContacts(db: Database, env: Bindings) {
  await ensureFreshConnection(db, env);
  const clients = await db.select().from(clientsTable);
  return runBatched(clients, (cl) =>
    syncContact(db, env, cl.id).catch((e) => ({
      error: String(e),
      clientId: cl.id,
    })),
  );
}

// ─── Invoice sync ─────────────────────────────────────────────────────────────

async function ensureContact(
  db: Database,
  env: Bindings,
  clientId: string | null,
) {
  if (!clientId) return undefined;
  const [map] = await db
    .select()
    .from(sageClientMapTable)
    .where(eq(sageClientMapTable.clientId, clientId));
  if (map) return map.sageContactId;
  const r = await syncContact(db, env, clientId);
  return r.sageContactId;
}

export async function syncInvoice(
  db: Database,
  env: Bindings,
  invoiceId: string,
) {
  const [invoice] = await db
    .select()
    .from(invoicesTable)
    .where(eq(invoicesTable.id, invoiceId));
  if (!invoice) throw new Error(`Invoice ${invoiceId} not found`);

  const sageContactId = await ensureContact(db, env, invoice.clientId);
  if (!sageContactId) throw new Error("Invoice has no client to bill in Sage");

  const [existingMap] = await db
    .select()
    .from(sageInvoiceMapTable)
    .where(eq(sageInvoiceMapTable.invoiceId, invoiceId));

  const salesInvoice: Record<string, unknown> = {
    contact_id: sageContactId,
    date: invoice.issuedDate,
    due_date: invoice.dueDate ?? invoice.issuedDate,
    reference: invoice.invoiceNumber,
    invoice_lines: [
      {
        description: `Electrical services — ${invoice.invoiceNumber}`,
        quantity: 1,
        unit_price: invoice.subtotal,
        tax_rate_id: sageTaxRateId(
          invoice.vatRate ??
            (invoice.subtotal > 0 ? invoice.vatAmount / invoice.subtotal : 0.2),
          invoice.vatAmount,
          Boolean(invoice.reverseCharge),
        ),
      },
    ],
  };
  if (invoice.notes) salesInvoice.notes = invoice.notes;

  const method = existingMap ? "PUT" : "POST";
  const path = existingMap
    ? `/sales_invoices/${existingMap.sageInvoiceId}`
    : "/sales_invoices";

  const r = (await sageFetch(db, env, path, {
    method,
    body: JSON.stringify({ sales_invoice: salesInvoice }),
  })) as { id?: string; sales_invoice?: { id?: string } };

  const sageInvoiceId =
    r.id ?? r.sales_invoice?.id ?? existingMap?.sageInvoiceId;
  if (!sageInvoiceId) throw new Error("No invoice id returned from Sage");

  await db
    .insert(sageInvoiceMapTable)
    .values({ invoiceId, sageInvoiceId, syncedAt: new Date() })
    .onConflictDoUpdate({
      target: sageInvoiceMapTable.invoiceId,
      set: { sageInvoiceId, syncedAt: new Date() },
    });

  return { invoiceId, sageInvoiceId };
}

export async function syncAllInvoices(db: Database, env: Bindings) {
  await ensureFreshConnection(db, env);
  const invoices = await db.select().from(invoicesTable);
  return runBatched(invoices, (inv) =>
    syncInvoice(db, env, inv.id).catch((e) => ({
      error: String(e),
      invoiceId: inv.id,
    })),
  );
}

// ─── Quote sync ───────────────────────────────────────────────────────────────

export async function syncQuote(db: Database, env: Bindings, quoteId: string) {
  const [quote] = await db
    .select()
    .from(quotesTable)
    .where(eq(quotesTable.id, quoteId));
  if (!quote) throw new Error(`Quote ${quoteId} not found`);

  const lineItems = await db
    .select()
    .from(lineItemsTable)
    .where(eq(lineItemsTable.quoteId, quoteId));

  const sageContactId = await ensureContact(db, env, quote.clientId);
  if (!sageContactId) throw new Error("Quote has no client to bill in Sage");

  const [existingMap] = await db
    .select()
    .from(sageQuoteMapTable)
    .where(eq(sageQuoteMapTable.quoteId, quoteId));

  const lines =
    lineItems.length > 0
      ? lineItems.map((li) => ({
          description: li.description,
          quantity: li.quantity,
          unit_price: li.unitPrice,
        }))
      : [
          {
            description: quote.title ?? `Quote ${quote.quoteNumber}`,
            quantity: 1,
            unit_price: quote.subtotal,
          },
        ];

  const sageQuote: Record<string, unknown> = {
    contact_id: sageContactId,
    date: quote.createdAt.toISOString().slice(0, 10),
    reference: quote.quoteNumber,
    quote_lines: lines,
  };
  if (quote.notes) sageQuote.notes = quote.notes;
  if (quote.validUntil) sageQuote.valid_until_date = quote.validUntil;

  const method = existingMap ? "PUT" : "POST";
  const path = existingMap ? `/quotes/${existingMap.sageQuoteId}` : "/quotes";

  const r = (await sageFetch(db, env, path, {
    method,
    body: JSON.stringify({ quote: sageQuote }),
  })) as { id?: string; quote?: { id?: string } };

  const sageQuoteId = r.id ?? r.quote?.id ?? existingMap?.sageQuoteId;
  if (!sageQuoteId) throw new Error("No quote id returned from Sage");

  await db
    .insert(sageQuoteMapTable)
    .values({ quoteId, sageQuoteId, syncedAt: new Date() })
    .onConflictDoUpdate({
      target: sageQuoteMapTable.quoteId,
      set: { sageQuoteId, syncedAt: new Date() },
    });

  return { quoteId, sageQuoteId };
}

export async function syncAllQuotes(db: Database, env: Bindings) {
  await ensureFreshConnection(db, env);
  const quotes = await db.select().from(quotesTable);
  return runBatched(quotes, (q) =>
    syncQuote(db, env, q.id).catch((e) => ({
      error: String(e),
      quoteId: q.id,
    })),
  );
}

// ─── Pull payments from Sage ─────────────────────────────────────────────────

export async function pullPayments(db: Database, env: Bindings) {
  const maps = await db.select().from(sageInvoiceMapTable);
  let updated = 0;

  for (const { invoiceId, sageInvoiceId } of maps) {
    const r = (await sageFetch(
      db,
      env,
      `/sales_invoices/${sageInvoiceId}`,
    )) as {
      sales_invoice?: {
        status?: { id?: string };
        payments_allocations?: Array<{ date?: string }>;
        updated_at?: string;
      };
    };
    const statusId = r.sales_invoice?.status?.id;
    if (statusId !== "PAID") continue;

    const [inv] = await db
      .select()
      .from(invoicesTable)
      .where(eq(invoicesTable.id, invoiceId));
    if (!inv || (inv.status !== "sent" && inv.status !== "overdue")) continue;
    const rawDate =
      r.sales_invoice?.payments_allocations?.[0]?.date ??
      r.sales_invoice?.updated_at;
    const parsedDate = rawDate ? new Date(rawDate) : null;
    const paidAt =
      parsedDate && !Number.isNaN(parsedDate.getTime())
        ? parsedDate
        : new Date();
    await db
      .update(invoicesTable)
      .set({ status: "paid", paidAt })
      .where(eq(invoicesTable.id, invoiceId));
    updated++;
  }

  return { checked: maps.length, updated };
}
