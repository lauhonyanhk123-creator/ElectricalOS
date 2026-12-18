import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  createApiUserLimiter,
  createPortalLimiter,
  createStorageUploadLimiter,
} from "./rateLimits";
import type { AppEnv } from "../types";

function makeMockKv(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const puts: { key: string; value: string }[] = [];
  const kv = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      puts.push({ key, value });
    }),
  };
  return { kv, store, puts };
}

function makeExecCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    waitUntil(promise: Promise<unknown>) {
      pending.push(Promise.resolve(promise));
    },
    passThroughOnException() {},
    async flush() {
      await Promise.all(pending);
    },
  };
}

describe("rateLimits", () => {
  it("isolates buckets by prefix so an upload request never shares keys with the general API bucket", async () => {
    const { kv, store } = makeMockKv();
    const execCtx = makeExecCtx();
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("userId", "u-1");
      await next();
    });
    app.use("*", createApiUserLimiter());
    app.use("/api/storage/uploads/direct", createStorageUploadLimiter());
    app.get("/api/jobs", (c) => c.json([]));
    app.post("/api/storage/uploads/direct", (c) => c.json({ ok: true }));

    const env = { KV: kv } as any;
    expect(
      (await app.request("/api/jobs", undefined, env, execCtx as any)).status,
    ).toBe(200);
    expect(
      (
        await app.request(
          "/api/storage/uploads/direct",
          { method: "POST" },
          env,
          execCtx as any,
        )
      ).status,
    ).toBe(200);
    await execCtx.flush();

    const keys = [...store.keys()];
    expect(keys.some((k) => k.startsWith("rl:api-user:"))).toBe(true);
    expect(keys.some((k) => k.startsWith("rl:upload:"))).toBe(true);
  });

  it("coalesces KV writes on high-volume API routes while still enforcing limits per isolate", async () => {
    const { kv, puts } = makeMockKv();
    const execCtx = makeExecCtx();
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("userId", "u-coalesce");
      await next();
    });
    app.use("*", createApiUserLimiter());
    app.get("/api/jobs", (c) => c.json([]));

    const env = { KV: kv } as any;
    for (let i = 0; i < 6; i++) {
      const res = await app.request(
        "/api/jobs",
        undefined,
        env,
        execCtx as any,
      );
      expect(res.status).toBe(200);
    }
    await execCtx.flush();

    // First request flushes on empty KV (`raw === null`), then coalesced until writeEveryN (5).
    expect(puts.length).toBeGreaterThanOrEqual(1);
    expect(puts.length).toBeLessThan(6);
  });

  it("fails open when KV.get rejects and still enforces strict portal limiter (429)", async () => {
    const warn = vi.fn();
    const failingKv = {
      get: vi.fn().mockRejectedValue(new Error("KV temporary outage")),
      put: vi.fn(),
    };
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("logger", { warn } as any);
      await next();
    });
    app.use("/api/portal/*", createPortalLimiter());
    app.get("/api/portal/tok", (c) => c.json({ ok: true }));

    const res = await app.request(
      "/api/portal/tok",
      undefined,
      { KV: failingKv } as any,
      makeExecCtx() as any,
    );
    expect(res.status).toBe(200);
    expect(warn).toHaveBeenCalledTimes(1);

    // Also verify 429 enforcement when persisted count reaches limit (120)
    const window = Math.floor(Date.now() / 1000 / (15 * 60));
    const { kv: fullKv } = makeMockKv({
      [`rl:portal:ip:unknown:${window}`]: "120",
    });
    const limited = await app.request(
      "/api/portal/tok",
      undefined,
      { KV: fullKv } as any,
      makeExecCtx() as any,
    );
    expect(limited.status).toBe(429);
  });
});
