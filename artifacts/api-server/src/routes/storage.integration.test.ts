import { env } from "cloudflare:test";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { createDb } from "@workspace/db";
import storageRouter from "./storage";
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
  app.route("/", storageRouter);
  return app;
}

describe("POST /storage/uploads/request-url", () => {
  it("rejects electrician role with 403", async () => {
    const res = await buildApp("electrician").request(
      "/storage/uploads/request-url",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "cert.pdf",
          size: 1024,
          contentType: "application/pdf",
        }),
      },
    );
    expect(res.status).toBe(403);
  });

  it("rejects unsupported MIME types with 400", async () => {
    const res = await buildApp("manager").request(
      "/storage/uploads/request-url",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "malware.exe",
          size: 1024,
          contentType: "application/x-msdownload",
        }),
      },
    );
    expect(res.status).toBe(400);
  });

  it("issues an uploadURL and objectPath for valid PDF", async () => {
    const res = await buildApp("manager").request(
      "/storage/uploads/request-url",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "eicr-report.pdf",
          size: 2048,
          contentType: "application/pdf",
        }),
      },
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      uploadURL: string;
      objectPath: string;
    };
    expect(body.uploadURL).toContain("/storage/uploads/direct/");
    expect(body.objectPath).toContain("/objects/uploads/");
  });
});
