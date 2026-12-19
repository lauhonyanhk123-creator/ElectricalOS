import {
  freeagentConnectionTable,
  freeagentClientMapTable,
  freeagentInvoiceMapTable,
  freeagentQuoteMapTable,
  clientsTable,
  invoicesTable,
  quotesTable,
  lineItemsTable,
} from "@workspace/db";
import type { Database } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { Bindings } from "../types";
import { decryptToken, encryptToken } from "./tokenCrypto.js";

const FA_AUTH_URL = "https://api.freeagent.com/v2/approve_app";
const FA_TOKEN_URL = "https://api.freeagent.com/v2/token_endpoint";
const FA_API_BASE = "https://api.freeagent.com/v2";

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
  const id = env.FREEAGENT_CLIENT_ID;
  const secret = env.FREEAGENT_CLIENT_SECRET;
  if (!id || !secret)
    throw new Error(
      "FREEAGENT_CLIENT_ID / FREEAGENT_CLIENT_SECRET not configured",
    );
  return { id, secret };
}

function basicAuth(env: Bindings) {
  const { id, secret } = creds(env);
  return "Basic " + btoa(`${id}:${secret}`);
}

// ─── Connection helpers ──────────────────────────────────────────────────────

export async function getConnection(db: Database) {
  const [conn] = await db.select().from(freeagentConnectionTable).limit(1);
  return conn ?? null;
}

async function refreshIfNeeded(
  db: Database,
  env: Bindings,
  conn: typeof freeagentConnectionTable.$inferSelect,
) {
  // Refresh 5 min before expiry
  if (Date.now() < new Date(conn.expiresAt).getTime() - 5 * 60 * 1000)
    return conn;
  return doRefresh(db, env, conn);
}

async function doRefresh(
  db: Database,
  env: Bindings,
  conn: typeof freeagentConnectionTable.$inferSelect,
) {
  const plainRefresh = await decryptToken(
    conn.refreshToken,
    env.BETTER_AUTH_SECRET,
  );
  const r = await fetch(FA_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: basicAuth(env),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: plainRefresh,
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
      `FreeAgent token refresh failed: ${r.status} ${(await r.text().catch(() => "")).slice(0, 500)}`,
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
    .update(freeagentConnectionTable)
    .set({
      accessToken: encAccess,
      refreshToken: encRefresh,
      expiresAt,
      updatedAt,
    })
    .where(eq(freeagentConnectionTable.id, conn.id))
    .returning();
  return updated;
}

async function ensureFreshConnection(db: Database, env: Bindings) {
  const conn = await getConnection(db);
  if (!conn) throw new Error("FreeAgent not connected");
  return refreshIfNeeded(db, env, conn);
}

async function faFetch(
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

  const url = `${FA_API_BASE}${path}`;
  const r = await fetch(url, {
    ...opts,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...((opts.headers as Record<string, string>) ?? {}),
    },
  });
  if (!r.ok) throw new Error(`FreeAgent API ${r.status}: ${await r.text()}`);
  return r.json() as Promise<Record<string, unknown>>;
}

// ─── OAuth ───────────────────────────────────────────────────────────────────

export function buildAuthUrl(env: Bindings, state: string) {
  const { id } = creds(env);
  const redirectUri = env.FREEAGENT_REDIRECT_URI;
  if (!redirectUri) throw new Error("FREEAGENT_REDIRECT_URI not configured");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: id,
    redirect_uri: redirectUri,
    state,
  });
  return `${FA_AUTH_URL}?${params}`;
}

export async function exchangeCode(env: Bindings, code: string) {
  const redirectUri = env.FREEAGENT_REDIRECT_URI;
  if (!redirectUri) throw new Error("FREEAGENT_REDIRECT_URI not configured");
  const r = await fetch(FA_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: basicAuth(env),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    }),
  });
  if (!r.ok)
    throw new Error(
      `FreeAgent auth code exchange failed: ${r.status} ${await r.text()}`,
    );
  return r.json() as Promise<{
    access_token: string;
    refresh_token: string;
    expires_in: number;
  }>;
}

export async function fetchCompanyName(accessToken: string) {
  const r = await fetch(`${FA_API_BASE}/company`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  if (!r.ok) return null;
  const data = (await r.json()) as { company?: { name?: string } };
  return data.company?.name ?? null;
}

export async function storeConnection(
  db: Database,
  tokens: { access_token: string; refresh_token: string; expires_in: number },
  companyName: string | null,
  secret?: string,
) {
  const now = new Date();
  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000);
  const [accessToken, refreshToken] = await Promise.all([
    encryptToken(tokens.access_token, secret),
    encryptToken(tokens.refresh_token, secret),
  ]);
  await db.delete(freeagentConnectionTable);
  await db.insert(freeagentConnectionTable).values({
    id: "singleton",
    companyName,
    accessToken,
    refreshToken,
    expiresAt,
    connectedAt: now,
    updatedAt: now,
  });
}

export async function disconnect(db: Database) {
  await db.delete(freeagentConnectionTable);
  await db.delete(freeagentClientMapTable);
  await db.delete(freeagentInvoiceMapTable);
  await db.delete(freeagentQuoteMapTable);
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
    .from(freeagentClientMapTable)
    .where(eq(freeagentClientMapTable.clientId, clientId));

  const contact: Record<string, unknown> = {
    organisation_name: client.companyName,
  };
  if (client.email) contact.email = client.email;
  if (client.phone) contact.phone_number = client.phone;
  if (client.address) contact.address1 = client.address;

  const method = existing ? "PUT" : "POST";
  const path = existing
    ? `/contacts/${existing.freeagentContactId}`
    : "/contacts";

  const r = (await faFetch(db, env, path, {
    method,
    body: JSON.stringify({ contact }),
  })) as { contact?: { url?: string } };

  const freeagentContactId =
    r.contact?.url?.split("/").pop() ?? existing?.freeagentContactId;
  if (!freeagentContactId)
    throw new Error("No contact id returned from FreeAgent");

  await db
    .insert(freeagentClientMapTable)
    .values({ clientId, freeagentContactId, syncedAt: new Date() })
    .onConflictDoUpdate({
      target: freeagentClientMapTable.clientId,
      set: { freeagentContactId, syncedAt: new Date() },
    });

  return { clientId, freeagentContactId };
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
    .from(freeagentClientMapTable)
    .where(eq(freeagentClientMapTable.clientId, clientId));
  if (map) return map.freeagentContactId;
  const r = await syncContact(db, env, clientId);
  return r.freeagentContactId;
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

  const freeagentContactId = await ensureContact(db, env, invoice.clientId);
  if (!freeagentContactId)
    throw new Error("Invoice has no client to bill in FreeAgent");

  const [existingMap] = await db
    .select()
    .from(freeagentInvoiceMapTable)
    .where(eq(freeagentInvoiceMapTable.invoiceId, invoiceId));

  const faInvoice: Record<string, unknown> = {
    contact: `${FA_API_BASE}/contacts/${freeagentContactId}`,
    dated_on: invoice.issuedDate,
    due_on: invoice.dueDate ?? invoice.issuedDate,
    reference: invoice.invoiceNumber,
    invoice_items: [
      {
        description: `Electrical services — ${invoice.invoiceNumber}`,
        quantity: 1,
        price: invoice.subtotal,
        item_type: "Services",
        sales_tax_rate: invoice.reverseCharge
          ? "0.0"
          : String(((invoice.vatRate ?? 0.2) * 100).toFixed(1)),
      },
    ],
  };
  if (invoice.notes) faInvoice.comments = invoice.notes;

  const method = existingMap ? "PUT" : "POST";
  const path = existingMap
    ? `/invoices/${existingMap.freeagentInvoiceId}`
    : "/invoices";

  const r = (await faFetch(db, env, path, {
    method,
    body: JSON.stringify({ invoice: faInvoice }),
  })) as { invoice?: { url?: string } };

  const freeagentInvoiceId =
    r.invoice?.url?.split("/").pop() ?? existingMap?.freeagentInvoiceId;
  if (!freeagentInvoiceId)
    throw new Error("No invoice id returned from FreeAgent");

  await db
    .insert(freeagentInvoiceMapTable)
    .values({ invoiceId, freeagentInvoiceId, syncedAt: new Date() })
    .onConflictDoUpdate({
      target: freeagentInvoiceMapTable.invoiceId,
      set: { freeagentInvoiceId, syncedAt: new Date() },
    });

  return { invoiceId, freeagentInvoiceId };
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

// ─── Quote (Estimate) sync ─────────────────────────────────────────────────────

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

  const freeagentContactId = await ensureContact(db, env, quote.clientId);
  if (!freeagentContactId)
    throw new Error("Quote has no client to bill in FreeAgent");

  const [existingMap] = await db
    .select()
    .from(freeagentQuoteMapTable)
    .where(eq(freeagentQuoteMapTable.quoteId, quoteId));

  const items =
    lineItems.length > 0
      ? lineItems.map((li) => ({
          description: li.description,
          quantity: li.quantity,
          price: li.unitPrice,
          item_type: "Services",
        }))
      : [
          {
            description: quote.title ?? `Quote ${quote.quoteNumber}`,
            quantity: 1,
            price: quote.subtotal,
            item_type: "Services",
          },
        ];

  const faEstimate: Record<string, unknown> = {
    contact: `${FA_API_BASE}/contacts/${freeagentContactId}`,
    dated_on: quote.createdAt.toISOString().slice(0, 10),
    reference: quote.quoteNumber,
    estimate_items: items,
  };
  if (quote.notes) faEstimate.comments = quote.notes;

  const method = existingMap ? "PUT" : "POST";
  const path = existingMap
    ? `/estimates/${existingMap.freeagentEstimateId}`
    : "/estimates";

  const r = (await faFetch(db, env, path, {
    method,
    body: JSON.stringify({ estimate: faEstimate }),
  })) as { estimate?: { url?: string } };

  const freeagentEstimateId =
    r.estimate?.url?.split("/").pop() ?? existingMap?.freeagentEstimateId;
  if (!freeagentEstimateId)
    throw new Error("No estimate id returned from FreeAgent");

  await db
    .insert(freeagentQuoteMapTable)
    .values({ quoteId, freeagentEstimateId, syncedAt: new Date() })
    .onConflictDoUpdate({
      target: freeagentQuoteMapTable.quoteId,
      set: { freeagentEstimateId, syncedAt: new Date() },
    });

  return { quoteId, freeagentEstimateId };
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

// ─── Pull payments from FreeAgent ────────────────────────────────────────────

export async function pullPayments(db: Database, env: Bindings) {
  const maps = await db.select().from(freeagentInvoiceMapTable);
  let updated = 0;

  for (const { invoiceId, freeagentInvoiceId } of maps) {
    const r = (await faFetch(db, env, `/invoices/${freeagentInvoiceId}`)) as {
      invoice?: { status?: string; paid_on?: string };
    };
    if (r.invoice?.status !== "Paid") continue;

    const [inv] = await db
      .select()
      .from(invoicesTable)
      .where(eq(invoicesTable.id, invoiceId));
    if (!inv || (inv.status !== "sent" && inv.status !== "overdue")) continue;
    const rawDate = r.invoice?.paid_on;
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
