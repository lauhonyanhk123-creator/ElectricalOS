import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { companySettingsTable } from "@workspace/db";
import { getUserRole, requireRole } from "../lib/auth.js";
import { CompanySettingsInput } from "@workspace/api-zod";
import { logAudit } from "./audit.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

const SENSITIVE_SETTINGS_FIELDS = [
  "bankName",
  "sortCode",
  "accountNumber",
  "utrNumber",
  "cisUtr",
  "cisReference",
  "vatNumber",
] as const;

// GET returns full company settings to manager/admin, and redacts bank/tax
// secrets for field electricians (who still need prefixes & scheme metadata).
router.get("/settings/company", async (c) => {
  try {
    const [row] = await c
      .get("db")
      .select({ data: companySettingsTable.data })
      .from(companySettingsTable)
      .where(eq(companySettingsTable.id, 1));
    const data = (row?.data ?? {}) as Record<string, unknown>;
    if (getUserRole(c) === "electrician") {
      const sanitized = { ...data };
      for (const key of SENSITIVE_SETTINGS_FIELDS) {
        delete sanitized[key];
      }
      return c.json(sanitized);
    }
    return c.json(data);
  } catch (err) {
    c.get("logger").error({ err }, "Failed to load company settings");
    return c.json({ error: "Failed to load company settings" }, 500);
  }
});

router.put("/settings/company", requireRole("manager"), async (c) => {
  const parsed = CompanySettingsInput.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json(
      { error: "Invalid request body", details: parsed.error.flatten() },
      400,
    );
  }
  const data = parsed.data;
  try {
    const json = JSON.stringify(data);
    await c.get("db").run(sql`
      INSERT INTO company_settings (id, data, updated_at)
      VALUES (1, ${json}, unixepoch('now') * 1000)
      ON CONFLICT (id) DO UPDATE SET data = ${json}, updated_at = unixepoch('now') * 1000
    `);
    await logAudit(c, "settings", "company", "update", data);
    return c.json({ ok: true });
  } catch (err) {
    c.get("logger").error({ err }, "Failed to save company settings");
    return c.json({ error: "Failed to save company settings" }, 500);
  }
});

export default router;
