import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";

/**
 * Paths that liveness/readiness probes hit. Must never be rate limited into
 * failure - see createHealthCheckLimiter below.
 */
export const HEALTH_CHECK_PATHS = ["/api/healthz", "/api/readyz"] as const;

/**
 * Unauthenticated routes that are a genuine abuse surface: the OAuth
 * provider callbacks and the public sign-up surface. Anyone can hit these
 * without any auth, and a legitimate caller only ever hits them a handful
 * of times per session, so they keep a deliberately tight limit.
 *
 * Better Auth's own endpoints (sign-in, get-session, etc) used to share
 * this same bucket, which was a mistake: get-session is polled on nearly
 * every page load/component mount (RouteGuard's useSession(), the
 * setup-status/bootstrap-status checks, etc), so ordinary browsing alone
 * could exhaust the 30-request/15-minute budget - and the next real
 * sign-in attempt, sharing that same IP-keyed window, would then 429 with
 * nothing in the response for the frontend to show beyond a generic
 * "Failed to sign in". Better Auth already does its own internal rate
 * limiting on sensitive endpoints like sign-in, correctly IP-keyed since
 * the ipAddressHeaders fix in lib/betterAuth.ts, so it doesn't depend on
 * this outer limiter for brute-force protection - see
 * createAuthRouteLimiter below for its own, more generous bucket that
 * exists purely as a coarse abuse ceiling.
 */
export const PUBLIC_ROUTE_PATHS = [
  "/api/xero/callback",
  "/api/quickbooks/callback",
  "/api/sage/callback",
  "/api/freeagent/callback",
  // Public sign-up (routes/admin.ts's /setup/status and /setup/first-admin)
  // - only reachable while the workspace has zero users, but still a
  // genuine unauthenticated abuse surface (account creation) up to that
  // point, so it gets the same tight budget as the OAuth callbacks above
  // rather than the more generous general anon limit.
  "/api/setup/*",
  "/api/invitations/accept",
] as const;

/**
 * Better Auth's own endpoints (sign-in, sign-out, get-session, session
 * refresh, etc - see app.ts, which mounts the Better Auth handler
 * unauthenticated by design). Split out from PUBLIC_ROUTE_PATHS above - see
 * the comment there for why sharing that tight bucket broke ordinary
 * sign-in - and given its own, more generous limiter below.
 */
export const AUTH_ROUTE_PATH = "/api/auth/*";

/**
 * The storage upload relay. PUT'd once per file (see routes/storage.ts), so
 * a batch of site photos can rack up far more requests than the rest of the
 * API in one sitting. It gets its own, more generous limiter below rather
 * than sharing the general-purpose budget.
 */
export const STORAGE_UPLOAD_RELAY_PATH = "/api/storage/uploads/direct";

export const PORTAL_ROUTE_PATH = "/api/portal/*";

const FIFTEEN_MINUTES_SEC = 15 * 60;

// Per-isolate write coalescing buffer used only when `writeEveryN > 1`.
// Flushes on first seen key in a window (`raw === null`) and every
// `writeEveryN` increments thereafter, staying well under Cloudflare KV's
// daily write ceiling while preserving immediate enforcement on tight auth/
// setup/portal routes (`writeEveryN = 1`).
const isolatePending = new Map<string, number>();

function recordPending(key: string): number {
  if (isolatePending.size > 2000) {
    isolatePending.clear();
  }
  const next = (isolatePending.get(key) ?? 0) + 1;
  isolatePending.set(key, next);
  return next;
}

/**
 * Resolves the authenticated user id for a request, if any. Must run after
 * the session middleware (see app.ts) for `userId` to be set - that
 * middleware is the only thing that ever sets it now.
 */
function authedUserId(c: Parameters<MiddlewareHandler<AppEnv>>[0]) {
  return c.get("userId") ?? undefined;
}

function kvFixedWindowLimiter(opts: {
  bucket: string;
  limit: number;
  windowSec: number;
  writeEveryN?: number;
  keyFn: (c: Parameters<MiddlewareHandler<AppEnv>>[0]) => string;
  skip?: (c: Parameters<MiddlewareHandler<AppEnv>>[0]) => boolean;
}): MiddlewareHandler<AppEnv> {
  const writeEveryN = opts.writeEveryN ?? 1;
  return async (c, next) => {
    if (opts.skip?.(c)) return next();

    const window = Math.floor(Date.now() / 1000 / opts.windowSec);
    const key = `rl:${opts.bucket}:${opts.keyFn(c)}:${window}`;

    let raw: string | null;
    try {
      raw = await c.env.KV.get(key);
    } catch (err) {
      // Fail open on transient KV read outages so rate limiting never turns
      // into a total API/healthcheck outage.
      c.get("logger")?.warn({ err, key }, "Rate-limit KV read failed");
      return next();
    }

    const persistedCount = raw ? Number(raw) : 0;
    const pendingBefore = isolatePending.get(key) ?? 0;
    const effectiveCount =
      (Number.isFinite(persistedCount) ? persistedCount : 0) + pendingBefore;

    if (effectiveCount >= opts.limit) {
      c.header("Retry-After", String(opts.windowSec));
      return c.json(
        { error: "Too many requests, please try again later." },
        429,
      );
    }

    const pendingNow = recordPending(key);
    if (raw === null || pendingNow >= writeEveryN) {
      const nextTotal =
        (Number.isFinite(persistedCount) ? persistedCount : 0) + pendingNow;
      const putPromise = c.env.KV.put(key, String(nextTotal), {
        expirationTtl: opts.windowSec + 60,
      })
        .catch(() => {})
        .finally(() => {
          // Only drop pending increments once the write finishes instead of
          // clearing them synchronously before KV even sees the write.
          const cur = isolatePending.get(key) ?? 0;
          const remaining = cur - pendingNow;
          if (remaining > 0) isolatePending.set(key, remaining);
          else isolatePending.delete(key);
        });
      c.executionCtx.waitUntil(putPromise);
    }
    return next();
  };
}

function isSpecializedRoute(path: string): boolean {
  return (
    (HEALTH_CHECK_PATHS as readonly string[]).includes(path) ||
    path.startsWith("/api/auth/") ||
    path.startsWith(`${STORAGE_UPLOAD_RELAY_PATH}/`) ||
    path.startsWith("/api/setup/") ||
    path === "/api/invitations/accept" ||
    path === "/api/portal" ||
    path.startsWith("/api/portal/") ||
    (PUBLIC_ROUTE_PATHS as readonly string[]).includes(path)
  );
}

export const createApiUserLimiter = (): MiddlewareHandler<AppEnv> =>
  kvFixedWindowLimiter({
    bucket: "api-user",
    limit: 300,
    windowSec: FIFTEEN_MINUTES_SEC,
    writeEveryN: 5,
    skip: (c) => !authedUserId(c) || isSpecializedRoute(c.req.path),
    keyFn: (c) => `user:${authedUserId(c) ?? "unknown"}`,
  });

export const createApiAnonLimiter = (): MiddlewareHandler<AppEnv> =>
  kvFixedWindowLimiter({
    bucket: "api-anon",
    limit: 60,
    windowSec: FIFTEEN_MINUTES_SEC,
    writeEveryN: 1,
    skip: (c) => Boolean(authedUserId(c)) || isSpecializedRoute(c.req.path),
    keyFn: (c) => `ip:${c.req.header("CF-Connecting-IP") ?? "unknown"}`,
  });

export const createStorageUploadLimiter = (): MiddlewareHandler<AppEnv> =>
  kvFixedWindowLimiter({
    bucket: "upload",
    limit: 1200,
    windowSec: FIFTEEN_MINUTES_SEC,
    writeEveryN: 5,
    keyFn: (c) => {
      const userId = authedUserId(c);
      return userId
        ? `user:${userId}`
        : `ip:${c.req.header("CF-Connecting-IP") ?? "unknown"}`;
    },
  });

export const createHealthCheckLimiter = (): MiddlewareHandler<AppEnv> =>
  kvFixedWindowLimiter({
    bucket: "health",
    limit: 3000,
    windowSec: FIFTEEN_MINUTES_SEC,
    writeEveryN: 10,
    keyFn: (c) => `ip:${c.req.header("CF-Connecting-IP") ?? "unknown"}`,
  });

/** Tight limit for the unauthenticated OAuth callbacks and public sign-up. */
export const createPublicRouteLimiter = (): MiddlewareHandler<AppEnv> =>
  kvFixedWindowLimiter({
    bucket: "pub",
    limit: 30,
    windowSec: FIFTEEN_MINUTES_SEC,
    writeEveryN: 1,
    keyFn: (c) => `ip:${c.req.header("CF-Connecting-IP") ?? "unknown"}`,
  });

/** Rate limit for public unauthenticated client portal views & actions. */
export const createPortalLimiter = (): MiddlewareHandler<AppEnv> =>
  kvFixedWindowLimiter({
    bucket: "portal",
    limit: 120,
    windowSec: FIFTEEN_MINUTES_SEC,
    writeEveryN: 1,
    keyFn: (c) => `ip:${c.req.header("CF-Connecting-IP") ?? "unknown"}`,
  });

export const createAuthRouteLimiter = (): MiddlewareHandler<AppEnv> =>
  kvFixedWindowLimiter({
    bucket: "auth",
    limit: 300,
    windowSec: FIFTEEN_MINUTES_SEC,
    writeEveryN: 1,
    keyFn: (c) => `ip:${c.req.header("CF-Connecting-IP") ?? "unknown"}`,
  });
