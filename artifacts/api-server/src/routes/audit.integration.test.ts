import { env } from "cloudflare:test";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { createDb } from "@workspace/db";
import auditRouter from "./audit";
import type { AppEnv } from "../types";

function buildApp(role: "admin" | "manager" | "electrician") {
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
  app.route("/", auditRouter);
  return app;
}

describe("GET /audit-logs", () => {
  it("returns 200 for admin", async () => {
    const app = buildApp("admin");
    const res = await app.request("/audit-logs?days=30&limit=10");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
  });

  it("returns 403 for non-admin roles", async () => {
    const managerRes = await buildApp("manager").request("/audit-logs");
    expect(managerRes.status).toBe(403);

    const elecRes = await buildApp("electrician").request("/audit-logs");
    expect(elecRes.status).toBe(403);
  });
});
