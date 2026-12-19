import { Hono } from "hono";
import {
  quotesTable,
  lineItemsTable,
  clientsTable,
  companySettingsTable,
} from "@workspace/db";
import type { Database } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requireRole } from "../lib/auth.js";
import { logAudit } from "./audit.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

const PortalApproveBody = z.object({
  name: z.string().trim().min(1, "Name is required to approve").max(200),
});

const PortalDeclineBody = z
  .object({
    reason: z.string().trim().max(1000).optional(),
  })
  .optional();

async function getQuoteByToken(db: Database, token: string) {
  const [quote] = await db
    .select()
    .from(quotesTable)
    .where(eq(quotesTable.shareToken, token));
  if (!quote) return null;
  const lineItems = await db
    .select()
    .from(lineItemsTable)
    .where(eq(lineItemsTable.quoteId, quote.id));
  const [client] = quote.clientId
    ? await db
        .select({
          companyName: clientsTable.companyName,
          email: clientsTable.email,
          address: clientsTable.address,
        })
        .from(clientsTable)
        .where(eq(clientsTable.id, quote.clientId))
    : [null];
  const [settingsRow] = await db
    .select()
    .from(companySettingsTable)
    .where(eq(companySettingsTable.id, 1));
  const settings = (settingsRow?.data ?? {}) as Record<string, unknown>;
  return { quote, lineItems, client, settings };
}

const SHARE_TOKEN_TTL_MS = 30 * 86400_000;

function isShareTokenExpired(quote: typeof quotesTable.$inferSelect): boolean {
  if (!quote.shareTokenExpiresAt) return false;
  const expiresAt =
    quote.shareTokenExpiresAt instanceof Date
      ? quote.shareTokenExpiresAt.getTime()
      : Number(quote.shareTokenExpiresAt);
  return Number.isFinite(expiresAt) && expiresAt < Date.now();
}

router.get("/portal/:token", async (c) => {
  const data = await getQuoteByToken(c.get("db"), c.req.param("token"));
  if (
    !data ||
    data.quote.status === "draft" ||
    isShareTokenExpired(data.quote)
  ) {
    return c.json({ error: "Quote not found or link expired" }, 404);
  }
  const { quote, lineItems, client, settings } = data;
  const isClosed = quote.status === "declined" || quote.status === "expired";
  return c.json({
    id: quote.id,
    quoteNumber: quote.quoteNumber,
    title: quote.title,
    status: quote.status,
    subtotal: quote.subtotal,
    vatRate: quote.vatRate ?? 0.2,
    reverseCharge: Boolean(quote.reverseCharge),
    vatAmount: quote.vatAmount,
    totalAmount: quote.totalAmount,
    validUntil: quote.validUntil,
    notes: quote.notes,
    declineReason: quote.declineReason ?? null,
    approvedByName: quote.approvedByName,
    approvedAt: quote.approvedAt,
    lineItems,
    client:
      client && isClosed
        ? { companyName: client.companyName, email: null, address: null }
        : client,
    company: {
      name: settings.companyName ?? "ElectricalOS",
      companyNumber: settings.companyNumber ?? "",
      address: settings.address ?? "",
      vatNumber: settings.vatNumber ?? "",
      phone: settings.phone ?? "",
      email: settings.email ?? "",
    },
  });
});

router.post("/portal/:token/approve", async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const parsed = PortalApproveBody.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: "Name is required to approve" }, 400);
  }
  const db = c.get("db");
  const token = c.req.param("token");
  const data = await getQuoteByToken(db, token);
  if (
    !data ||
    data.quote.status === "draft" ||
    isShareTokenExpired(data.quote)
  ) {
    return c.json({ error: "Quote not found or link expired" }, 404);
  }
  if (data.quote.status === "accepted") {
    return c.json({ error: "Already accepted" }, 409);
  }
  if (data.quote.status === "declined") {
    return c.json({ error: "Quote was already declined" }, 409);
  }
  const today = new Date().toISOString().slice(0, 10);
  if (
    data.quote.status === "expired" ||
    (data.quote.validUntil && data.quote.validUntil < today)
  ) {
    return c.json({ error: "This quote has expired" }, 410);
  }
  const updated = await db
    .update(quotesTable)
    .set({
      status: "accepted",
      approvedByName: parsed.data.name,
      approvedAt: new Date(),
    })
    .where(
      and(eq(quotesTable.shareToken, token), eq(quotesTable.status, "sent")),
    )
    .returning({ id: quotesTable.id });
  if (updated.length === 0) {
    return c.json({ error: "Quote is no longer open for approval" }, 409);
  }
  await logAudit(c, "quote", data.quote.id, "portal_accept", {
    approvedByName: parsed.data.name,
  });
  return c.json({ ok: true, message: "Quote accepted" });
});

router.post("/portal/:token/decline", async (c) => {
  let reason: string | undefined;
  try {
    const text = await c.req.text();
    if (text) {
      const parsed = PortalDeclineBody.safeParse(JSON.parse(text));
      if (!parsed.success) {
        return c.json({ error: "Invalid decline reason" }, 400);
      }
      if (parsed.data?.reason) {
        reason = parsed.data.reason;
      }
    }
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const db = c.get("db");
  const token = c.req.param("token");
  const data = await getQuoteByToken(db, token);
  if (
    !data ||
    data.quote.status === "draft" ||
    isShareTokenExpired(data.quote)
  ) {
    return c.json({ error: "Quote not found or link expired" }, 404);
  }
  if (data.quote.status === "accepted") {
    return c.json({ error: "Quote already accepted" }, 409);
  }
  if (data.quote.status === "declined") {
    return c.json({ error: "Quote was already declined" }, 409);
  }
  const today = new Date().toISOString().slice(0, 10);
  if (
    data.quote.status === "expired" ||
    (data.quote.validUntil && data.quote.validUntil < today)
  ) {
    return c.json({ error: "This quote has expired" }, 410);
  }
  const updated = await db
    .update(quotesTable)
    .set({ status: "declined", declineReason: reason ?? null })
    .where(
      and(eq(quotesTable.shareToken, token), eq(quotesTable.status, "sent")),
    )
    .returning({ id: quotesTable.id });
  if (updated.length === 0) {
    return c.json({ error: "Quote is no longer open" }, 409);
  }
  await logAudit(
    c,
    "quote",
    data.quote.id,
    "portal_decline",
    reason ? { reason } : null,
  );
  return c.json({ ok: true, message: "Quote declined" });
});

router.post("/quotes/:id/share", requireRole("manager"), async (c) => {
  const db = c.get("db");
  const id = c.req.param("id");
  const [quote] = await db
    .select()
    .from(quotesTable)
    .where(eq(quotesTable.id, id));
  if (!quote) return c.json({ error: "Not found" }, 404);
  if (quote.status === "draft") {
    return c.json(
      {
        error: "Mark the quote as sent before generating a client portal link.",
      },
      409,
    );
  }
  let token = quote.shareToken;
  let expiresAt = quote.shareTokenExpiresAt;
  if (!token || isShareTokenExpired(quote)) {
    token = crypto.randomUUID();
    expiresAt = new Date(Date.now() + SHARE_TOKEN_TTL_MS);
    await db
      .update(quotesTable)
      .set({ shareToken: token, shareTokenExpiresAt: expiresAt })
      .where(eq(quotesTable.id, id));
  }
  const configuredBase = c.env.APP_URL?.trim();
  if (!configuredBase) {
    return c.json({ error: "APP_URL is not configured" }, 500);
  }
  const baseUrl = configuredBase.replace(/\/+$/, "");
  const url = `${baseUrl}/portal/${token}`;
  await logAudit(c, "quote", id, "portal_share", null);
  return c.json({
    token,
    url,
    expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
  });
});

export default router;
