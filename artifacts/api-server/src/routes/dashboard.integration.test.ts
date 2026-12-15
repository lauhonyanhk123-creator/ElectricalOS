import { env } from "cloudflare:test";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { createDb } from "@workspace/db";
import dashboardRouter from "./dashboard";
import type { AppEnv } from "../types";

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
  app.route("/", dashboardRouter);
  return app;
}

describe("GET /dashboard", () => {
  it("returns 200 with dashboard summary payload", async () => {
    const app = buildApp();
    const res = await app.request("/dashboard");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toBeTypeOf("object");
  });
});
