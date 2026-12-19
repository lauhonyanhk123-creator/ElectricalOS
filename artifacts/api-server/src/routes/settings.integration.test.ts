import { env } from "cloudflare:test";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb, companySettingsTable, userTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import settingsRouter from "./settings";
import type { AppEnv } from "../types";

/**
 * Integration test: runs the real router against a real (local, migrated)
 * D1 database - see vitest.integration.config.ts and
 * test/apply-migrations.ts. Identity/role is injected directly via
 * `c.set("userId", ...)` / `c.set("_role", ...)` in a small stand-in
 * middleware (mirroring app.ts's real session middleware) rather than
 * routes/index.ts or lib/auth.ts, so production auth code is completely
 * untouched.
 *
 * Unlike most other integration tests, this file also drives the `user`
 * table directly: PUT /settings/company's bootstrap gating (routes/
 * settings.ts) calls adminExists() (routes/admin.ts), which is now a real
 * D1 query against that table - so exercising that gating logic means
 * seeding (or not seeding) an admin row, not just setting the caller's own
 * cached role.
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
  app.route("/", settingsRouter);
  return app;
}

const db = createDb(env.DB);

function makeUser(overrides: Partial<typeof userTable.$inferInsert> = {}) {
  const now = new Date();
  return {
    id: "settings-test-admin",
    name: "Existing Admin",
    email: "existing-admin@example.com",
    emailVerified: false,
    role: "admin",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

// adminExists() (routes/admin.ts) queries the `user` table directly, so
// each test controls it by inserting (or not inserting) an admin row here -
// cleaned up after every test so state never leaks between them.
afterEach(async () => {
  await db.delete(userTable);
});

describe("PUT /settings/company RBAC and sensitive-field redaction", () => {
  it("rejects an electrician once an admin already exists", async () => {
    await db.insert(userTable).values(makeUser());
    const app = buildApp("electrician");

    const res = await app.request("/settings/company", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "Should Not Save Ltd" }),
    });
    expect(res.status).toBe(403);
  });

  it("rejects an electrician even when no admin exists yet (closes unprivileged settings bypass)", async () => {
    const app = buildApp("electrician");

    const res = await app.request("/settings/company", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "Bootstrap Onboarding Ltd" }),
    });
    expect(res.status).toBe(403);
  });

  it("redacts bank and tax credentials on GET /settings/company for electricians", async () => {
    const adminApp = buildApp("admin");
    await adminApp.request("/settings/company", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyName: "Redacted Check Ltd",
        sortCode: "12-34-56",
        accountNumber: "12345678",
        vatNumber: "GB 123 4567 89",
        utrNumber: "1234567890",
      }),
    });

    const elecApp = buildApp("electrician");
    const res = await elecApp.request("/settings/company");
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.companyName).toBe("Redacted Check Ltd");
    expect(body.sortCode).toBeUndefined();
    expect(body.accountNumber).toBeUndefined();
    expect(body.vatNumber).toBeUndefined();
    expect(body.utrNumber).toBeUndefined();
  });
});

describe("full write cycle for PUT /settings/company", () => {
  it("persists company settings and merges partial PUT updates without wiping omitted fields", async () => {
    const app = buildApp("admin");

    const firstPut = await app.request("/settings/company", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyName: "ElectricalOS Ltd",
        vatNumber: "GB 123 4567 89",
      }),
    });
    expect(firstPut.status).toBe(200);

    const getAfterFirst = await app.request("/settings/company");
    expect(getAfterFirst.status).toBe(200);
    const afterFirst = (await getAfterFirst.json()) as any;
    expect(afterFirst.companyName).toBe("ElectricalOS Ltd");
    expect(afterFirst.vatNumber).toBe("GB 123 4567 89");

    // Partial PUT merges onto existing settings so omitted bank/tax fields
    // are never wiped accidentally (e.g. by OnboardingWizard or manager edits).
    const secondPut = await app.request("/settings/company", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "ElectricalOS Holdings Ltd" }),
    });
    expect(secondPut.status).toBe(200);

    const getAfterSecond = await app.request("/settings/company");
    const afterSecond = (await getAfterSecond.json()) as any;
    expect(afterSecond.companyName).toBe("ElectricalOS Holdings Ltd");
    expect(afterSecond.vatNumber).toBe("GB 123 4567 89");

    const [persisted] = await db
      .select()
      .from(companySettingsTable)
      .where(eq(companySettingsTable.id, 1));
    expect((persisted?.data as any)?.companyName).toBe(
      "ElectricalOS Holdings Ltd",
    );
    expect((persisted?.data as any)?.vatNumber).toBe("GB 123 4567 89");

    // Managers cannot alter admin-only bank/tax/VAT settings.
    const mgrApp = buildApp("manager");
    const mgrDenied = await mgrApp.request("/settings/company", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sortCode: "99-99-99" }),
    });
    expect(mgrDenied.status).toBe(403);
  });
});
