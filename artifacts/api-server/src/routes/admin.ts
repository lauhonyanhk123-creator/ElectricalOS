import { Hono } from "hono";
import type { Context } from "hono";
import { and, eq, isNull, sql } from "drizzle-orm";
import {
  accountTable,
  userTable,
  invitationsTable,
  sessionTable,
} from "@workspace/db";
import { isRole, resolveRole } from "@workspace/shared-role";
import {
  emailDomainAllowed,
  parseAllowedDomains,
} from "../lib/signupPolicy.js";
import { createAuth } from "../lib/betterAuth.js";
import { sendInviteEmail } from "../lib/email.js";
import { logAudit } from "./audit.js";
import type { AppEnv } from "../types";

const router = new Hono<AppEnv>();

// --- Shared helpers ---

/** Reads the authenticated user id off the request, or null if signed out. */
function getUserId(c: Context<AppEnv>): string | null {
  return c.get("userId") ?? null;
}

/**
 * Required lockdown for the bootstrap escape hatch below. attemptBootstrap()
 * refuses to run at all while this is unset (tech-debt audit finding #2 -
 * previously this only logged a warning and let the first caller through,
 * which was a real land-grab window on any workspace the service was
 * already reachable on). This is deliberately safe to require unconditionally:
 * the *other* first-admin path, POST /setup/first-admin above, only ever
 * runs on a genuinely empty workspace (zero users at all) and needs no such
 * lock - a truly empty workspace has no invited users who could race for
 * it. attemptBootstrap() only exists for the narrower fallback case where
 * some non-admin users already exist but none of them is an admin (e.g.
 * every admin account was later removed) - since ElectricalOS is
 * invite-only, those users can only exist because an admin invited them at
 * some point, so requiring the deployer to explicitly name who should
 * reclaim admin, rather than letting it go to whichever of them opens
 * Settings -> Users first, is not a meaningful loss of convenience. An
 * operator locked out with BOOTSTRAP_ADMIN_EMAIL unset still has the direct
 * D1 query fallback documented in README.md's bootstrap section.
 *
 * Unlike the original Express version, this can't be read and warned about
 * once at process startup - Workers have no module-level env, only
 * per-request c.env - so bootstrapAdminEmail() below reads it fresh on each
 * bootstrap call.
 */
function bootstrapAdminEmail(c: Context<AppEnv>): string | null {
  return c.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() || null;
}

/**
 * True if the workspace already has an effective admin.
 *
 * Role resolution across the app treats a user with NO explicit role as an
 * electrician (see getUserRole in lib/auth.ts), so a brand-new signup is never
 * counted as an admin here. Only a user with an explicit "admin" role in
 * the `user.role` D1 column counts. This is what lets the bootstrap flow
 * below unlock exactly once, on a genuinely admin-less workspace, and stay
 * locked afterwards.
 */
export async function adminExists(c: Context<AppEnv>): Promise<boolean> {
  const [row] = await c
    .get("db")
    .select({ id: userTable.id })
    .from(userTable)
    .where(and(eq(userTable.role, "admin"), eq(userTable.active, true)))
    .limit(1);
  return !!row;
}

/**
 * Every user currently holding an explicit "admin" role, with just enough
 * detail (id, updatedAt) to break a tie deterministically. Used by the
 * TOCTOU guard in attemptBootstrap() below.
 */
async function findAdmins(
  c: Context<AppEnv>,
): Promise<Pick<typeof userTable.$inferSelect, "id" | "updatedAt">[]> {
  return c
    .get("db")
    .select({ id: userTable.id, updatedAt: userTable.updatedAt })
    .from(userTable)
    .where(and(eq(userTable.role, "admin"), eq(userTable.active, true)));
}

/**
 * Guards a route to admins only. Returns null (having already written the
 * 401/403 response) if the caller isn't an admin, so the route handler can
 * `const denied = await requireAdmin(c); if (denied) return denied;`.
 */
async function requireAdmin(c: Context<AppEnv>): Promise<Response | null> {
  const userId = getUserId(c);
  if (!userId) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  // The session middleware (app.ts) already sets `_role` alongside
  // `userId` for every request with a valid session, so this is normally
  // just a cache read - the DB fallback only matters for a route that
  // somehow reaches here without going through that middleware.
  let role = c.get("_role");
  if (!role) {
    const [row] = await c
      .get("db")
      .select({ role: userTable.role })
      .from(userTable)
      .where(eq(userTable.id, userId))
      .limit(1);
    role = resolveRole(row?.role);
  }
  if (role !== "admin") {
    return c.json({ error: "Forbidden: admin role required" }, 403);
  }
  return null;
}

// --- User management (admin only) ---

router.get("/admin/users", async (c) => {
  const denied = await requireAdmin(c);
  if (denied) return denied;
  try {
    const rows = await c
      .get("db")
      .select({
        id: userTable.id,
        name: userTable.name,
        email: userTable.email,
        role: userTable.role,
        image: userTable.image,
        active: userTable.active,
        createdAt: userTable.createdAt,
      })
      .from(userTable);
    const users = rows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: resolveRole(u.role),
      image: u.image,
      active: u.active,
      createdAt: new Date(u.createdAt).toISOString(),
    }));
    return c.json(users);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to fetch users" },
      500,
    );
  }
});

router.patch("/admin/users/:id/role", async (c) => {
  const denied = await requireAdmin(c);
  if (denied) return denied;
  const targetId = c.req.param("id");
  const { role } = await c.req.json();
  if (!isRole(role)) {
    return c.json({ error: "Invalid role" }, 400);
  }
  try {
    const db = c.get("db");
    const [target] = await db
      .select({ id: userTable.id, role: userTable.role })
      .from(userTable)
      .where(eq(userTable.id, targetId))
      .limit(1);
    if (!target) {
      return c.json({ error: "User not found" }, 404);
    }
    if (resolveRole(target.role) === "admin" && role !== "admin") {
      const admins = await findAdmins(c);
      if (admins.length <= 1) {
        return c.json({ error: "Cannot demote the last admin account" }, 400);
      }
    }
    await db
      .update(userTable)
      .set({ role, updatedAt: new Date() })
      .where(eq(userTable.id, targetId));
    await logAudit(c, "user", targetId, "update_role", {
      previousRole: resolveRole(target.role),
      role,
    });
    return c.json({ ok: true });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to update role" },
      500,
    );
  }
});

/**
 * Deactivating (rather than deleting) an employee's account: flips
 * `user.active` to false and drops every one of their existing sessions so
 * the lockout is immediate, not just "next time their cookie expires". Their
 * historical records - jobs, timesheets, audit log entries referencing their
 * name - are untouched, since nothing here removes the `user` row itself.
 * app.ts's session middleware also re-checks `active` on every request (not
 * just at sign-in), so a session created a moment before this call can't
 * slip through on a request that arrives just after it.
 *
 * Reactivating just flips the switch back and lets them sign in again -
 * there's nothing else to restore, since deactivating never touched their
 * account or role.
 */
router.patch("/admin/users/:id/active", async (c) => {
  const denied = await requireAdmin(c);
  if (denied) return denied;
  const targetId = c.req.param("id");
  const { active } = await c.req.json();
  if (typeof active !== "boolean") {
    return c.json({ error: "active must be a boolean" }, 400);
  }
  if (!active && targetId === getUserId(c)) {
    return c.json({ error: "You can't deactivate your own account" }, 400);
  }
  try {
    const db = c.get("db");
    const [target] = await db
      .select({ id: userTable.id, role: userTable.role })
      .from(userTable)
      .where(eq(userTable.id, targetId))
      .limit(1);
    if (!target) {
      return c.json({ error: "User not found" }, 404);
    }
    if (!active && target.role === "admin") {
      const activeAdmins = await findAdmins(c);
      if (activeAdmins.length <= 1) {
        return c.json(
          { error: "Cannot deactivate the last active admin account" },
          400,
        );
      }
    }
    await db
      .update(userTable)
      .set({ active, updatedAt: new Date() })
      .where(eq(userTable.id, targetId));
    if (!active) {
      await db.delete(sessionTable).where(eq(sessionTable.userId, targetId));
    }
    await logAudit(c, "user", targetId, active ? "activate" : "deactivate", {
      active,
    });
    return c.json({ ok: true });
  } catch (err) {
    return c.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to update account status",
      },
      500,
    );
  }
});

router.post("/admin/users/:id/reset-password", async (c) => {
  const denied = await requireAdmin(c);
  if (denied) return denied;
  const targetId = c.req.param("id");
  const { password } = (await c.req.json()) as { password?: unknown };
  if (typeof password !== "string" || password.length < 8) {
    return c.json({ error: "Password must be at least 8 characters" }, 400);
  }
  try {
    const db = c.get("db");
    const [existingAccount] = await db
      .select({ id: accountTable.id })
      .from(accountTable)
      .where(
        and(
          eq(accountTable.userId, targetId),
          eq(accountTable.providerId, "credential"),
        ),
      );
    if (!existingAccount) {
      return c.json({ error: "User credential account not found" }, 404);
    }

    const ctx = await createAuth(c.env).$context;
    const hashedPassword = await ctx.password.hash(password);
    await db
      .update(accountTable)
      .set({ password: hashedPassword, updatedAt: new Date() })
      .where(eq(accountTable.id, existingAccount.id));

    // Invalidate existing sessions so the user signs in fresh with the new password
    await db.delete(sessionTable).where(eq(sessionTable.userId, targetId));
    await logAudit(c, "user", targetId, "reset_password", null);
    return c.json({ ok: true });
  } catch (err) {
    return c.json(
      {
        error: err instanceof Error ? err.message : "Failed to reset password",
      },
      500,
    );
  }
});

// --- Invitations (admin only) ---
//
// ElectricalOS is a single-company, invite-only instance: the only way an
// account is ever created is via an invitation issued here and accepted
// through POST /invitations/accept below. The public sign-up HTTP route is
// blocked at the app.ts layer (see that file's comment above its handler
// for /api/auth/sign-up/email).

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

router.get("/admin/invitations", async (c) => {
  const denied = await requireAdmin(c);
  if (denied) return denied;
  try {
    const rows = await c.get("db").select().from(invitationsTable);
    const now = Date.now();
    const pending = rows
      .filter((inv) => !inv.acceptedAt && inv.expiresAt.getTime() > now)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((inv) => ({
        id: inv.id,
        email: inv.email,
        role: resolveRole(inv.role),
        acceptUrl: `${(c.env.APP_URL ?? "").replace(/\/$/, "")}/accept-invite?token=${inv.token}`,
        createdAt: inv.createdAt.toISOString(),
      }));
    return c.json(pending);
  } catch (err) {
    return c.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to fetch invitations",
      },
      500,
    );
  }
});

router.post("/admin/invitations", async (c) => {
  const denied = await requireAdmin(c);
  if (denied) return denied;
  const { email: rawEmail, role } = await c.req.json();
  const email =
    typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  if (!email || !email.includes("@")) {
    return c.json({ error: "A valid email address is required" }, 400);
  }
  if (!isRole(role)) {
    return c.json({ error: "Invalid role" }, 400);
  }

  const allowedDomains = parseAllowedDomains(
    c.env.SIGNUP_ALLOWED_EMAIL_DOMAINS,
  );
  if (!emailDomainAllowed(email, allowedDomains)) {
    return c.json(
      { error: "This email domain is not allowed to be invited" },
      400,
    );
  }

  try {
    const db = c.get("db");
    const existingInvites = await db
      .select()
      .from(invitationsTable)
      .where(eq(invitationsTable.email, email));
    const nowMs = Date.now();
    if (
      existingInvites.some(
        (inv) => !inv.acceptedAt && inv.expiresAt.getTime() > nowMs,
      )
    ) {
      return c.json(
        { error: "An active invitation already exists for this email address" },
        409,
      );
    }

    const invitedBy = getUserId(c);
    const now = new Date();
    const invitation = {
      id: crypto.randomUUID(),
      email,
      role,
      token: crypto.randomUUID(),
      invitedBy,
      createdAt: now,
      expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
      acceptedAt: null,
    };
    await db.insert(invitationsTable).values(invitation);

    await logAudit(c, "invitation", invitation.id, "create", {
      email,
      role,
    });
    const acceptUrl = `${(c.env.APP_URL ?? "").replace(/\/$/, "")}/accept-invite?token=${invitation.token}`;
    const emailResult = await sendInviteEmail(c.env, {
      to: email,
      role,
      acceptUrl,
    });
    return c.json({
      ok: true,
      id: invitation.id,
      acceptUrl,
      emailSent: emailResult.sent,
    });
  } catch (err) {
    return c.json(
      {
        error: err instanceof Error ? err.message : "Failed to send invitation",
      },
      500,
    );
  }
});

router.delete("/admin/invitations/:id", async (c) => {
  const denied = await requireAdmin(c);
  if (denied) return denied;
  try {
    const id = c.req.param("id");
    await c
      .get("db")
      .delete(invitationsTable)
      .where(eq(invitationsTable.id, id));
    await logAudit(c, "invitation", id, "revoke", null);
    return c.json({ ok: true });
  } catch (err) {
    return c.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to revoke invitation",
      },
      500,
    );
  }
});

/**
 * Public (no session required - the person accepting doesn't have one yet).
 * Looks up the invitation by token, creates the Better Auth user
 * server-side via auth.api.signUpEmail (see app.ts for why the public
 * /api/auth/sign-up/email route is blocked at the HTTP layer instead of via
 * `emailAndPassword.disableSignUp` - that flag would break this call too),
 * then stamps the invited role directly with a follow-up Drizzle
 * update - the `role` additionalField's `input: false` (see
 * lib/betterAuth.ts) blocks a public caller from setting their own role
 * through signUpEmail's body, but this trusted server-side path is the one
 * place that's supposed to grant a specific invited role.
 */
router.post("/invitations/accept", async (c) => {
  const { token, name, password } = await c.req.json();
  if (
    typeof token !== "string" ||
    typeof name !== "string" ||
    typeof password !== "string" ||
    !name.trim() ||
    !password
  ) {
    return c.json({ error: "token, name and password are required" }, 400);
  }

  const db = c.get("db");
  const [invitation] = await db
    .select()
    .from(invitationsTable)
    .where(eq(invitationsTable.token, token));

  if (!invitation) {
    return c.json({ error: "Invitation not found" }, 404);
  }
  if (invitation.acceptedAt) {
    return c.json({ error: "This invitation has already been accepted" }, 400);
  }
  if (invitation.expiresAt.getTime() < Date.now()) {
    return c.json({ error: "This invitation has expired" }, 400);
  }
  if (!isRole(invitation.role)) {
    return c.json({ error: "Invitation has an invalid role" }, 500);
  }

  try {
    const auth = createAuth(c.env);

    const claimed = await db
      .update(invitationsTable)
      .set({ acceptedAt: new Date() })
      .where(
        and(
          eq(invitationsTable.id, invitation.id),
          isNull(invitationsTable.acceptedAt),
        ),
      )
      .returning({ id: invitationsTable.id });
    if (claimed.length === 0) {
      return c.json(
        { error: "This invitation has already been accepted" },
        409,
      );
    }

    let createdUserId: string | undefined;
    try {
      const signUpResult = await auth.api.signUpEmail({
        body: { email: invitation.email, password, name: name.trim() },
      });
      createdUserId = signUpResult.user?.id;
      if (!createdUserId) {
        await db
          .update(invitationsTable)
          .set({ acceptedAt: null })
          .where(eq(invitationsTable.id, invitation.id));
        return c.json({ error: "Failed to create account" }, 500);
      }
      await db
        .update(userTable)
        .set({ role: invitation.role, updatedAt: new Date() })
        .where(eq(userTable.id, createdUserId));
    } catch (innerErr) {
      // Roll back both partial user and invite claim on failure
      if (createdUserId) {
        await db
          .delete(userTable)
          .where(eq(userTable.id, createdUserId))
          .catch(() => {});
      }
      await db
        .update(invitationsTable)
        .set({ acceptedAt: null })
        .where(eq(invitationsTable.id, invitation.id))
        .catch(() => {});
      throw innerErr;
    }

    await logAudit(c, "user", createdUserId, "accept_invite", {
      role: invitation.role,
    });

    // Sign the caller in fresh (rather than trying to reuse whatever
    // session signUpEmail itself may or may not have started) now that the
    // invited role is already stamped onto the user row, so the resulting
    // session's own `role` field is correct from the very first response.
    // `asResponse: true` returns a real Fetch Response with the session's
    // `Set-Cookie` header already on it, which is returned to the caller
    // as-is so they're signed in immediately without a second round trip.
    const signInResponse = await auth.api.signInEmail({
      body: { email: invitation.email, password },
      asResponse: true,
    });
    return signInResponse;
  } catch (err) {
    return c.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to accept invitation",
      },
      500,
    );
  }
});

// --- Public sign-up (open only while the workspace has zero users) ---
//
// ElectricalOS's account model, past the very first account, is invite-only
// end to end (see the block above) - but something has to create that first
// account on a brand-new deployment, and asking the operator to hand-craft
// a D1 row isn't a real "sign up" flow. Rather than open unrestricted public
// registration, this exposes exactly one self-service registration surface,
// and it only ever works while the `user` table is completely empty. The
// instant a single account exists here - admin or not - userCount() below
// stops returning 0, both routes start refusing, and the workspace is
// invite-only from then on with no way back into this flow short of an
// admin issuing invitations (or, if every account were ever removed,
// emptying the table again).

/** Total number of users in the workspace, admin or otherwise. */
async function userCount(c: Context<AppEnv>): Promise<number> {
  const [row] = await c
    .get("db")
    .select({ count: sql<number>`count(*)` })
    .from(userTable);
  return Number(row?.count ?? 0);
}

/**
 * Public (no session required, and no invitation either - see above). Lets
 * the frontend decide whether to offer a "set up ElectricalOS" link on the
 * sign-in page without guessing: SignInPage only shows it while `open` is
 * true, which is exactly the same condition POST /setup/first-admin itself
 * enforces below, so the UI and the API can never disagree about whether
 * sign-up is currently available.
 */
router.get("/setup/status", async (c) => {
  try {
    return c.json({ open: (await userCount(c)) === 0 });
  } catch (err) {
    return c.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to check setup status",
      },
      500,
    );
  }
});

const ALREADY_SET_UP_ERROR = {
  error:
    "ElectricalOS is already set up. Ask an admin for an invitation instead.",
};

/**
 * Public (no session required - nobody has an account yet on a genuinely
 * empty workspace). Creates the very first account, the same way
 * POST /invitations/accept creates an invited one: via auth.api.signUpEmail
 * server-side (see app.ts for how the public sign-up route is kept closed
 * without disabling this call too), then a follow-up Drizzle update to
 * stamp the "admin" role - `role`'s `input: false` additionalField config
 * blocks a caller from granting themselves that role through signUpEmail's
 * body directly.
 */
router.post("/setup/first-admin", async (c) => {
  const { name, email: rawEmail, password } = await c.req.json();
  const email =
    typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  if (
    typeof name !== "string" ||
    !email ||
    typeof password !== "string" ||
    !name.trim() ||
    !email.includes("@") ||
    !password
  ) {
    return c.json({ error: "name, email and password are required" }, 400);
  }

  const configuredAdminEmail = bootstrapAdminEmail(c);
  if (configuredAdminEmail && email !== configuredAdminEmail) {
    return c.json(
      {
        error:
          "First-admin setup is restricted to the configured BOOTSTRAP_ADMIN_EMAIL address",
      },
      403,
    );
  }

  const allowedDomains = parseAllowedDomains(
    c.env.SIGNUP_ALLOWED_EMAIL_DOMAINS,
  );
  if (!emailDomainAllowed(email, allowedDomains)) {
    return c.json(
      { error: "This email domain is not allowed to sign up" },
      400,
    );
  }

  try {
    if ((await userCount(c)) > 0) {
      return c.json(ALREADY_SET_UP_ERROR, 409);
    }

    const auth = createAuth(c.env);
    const db = c.get("db");

    const signUpResult = await auth.api.signUpEmail({
      body: { email, password, name: name.trim() },
    });
    const userId = signUpResult.user?.id;
    if (!userId) {
      return c.json({ error: "Failed to create account" }, 500);
    }

    await db
      .update(userTable)
      .set({ role: "admin", updatedAt: new Date() })
      .where(eq(userTable.id, userId));

    const admins = await findAdmins(c);
    if (admins.length > 1) {
      const winner = admins.reduce((a, b) =>
        a.updatedAt.getTime() !== b.updatedAt.getTime()
          ? a.updatedAt.getTime() < b.updatedAt.getTime()
            ? a
            : b
          : a.id < b.id
            ? a
            : b,
      );
      if (winner.id !== userId) {
        await db.delete(userTable).where(eq(userTable.id, userId));
        return c.json(ALREADY_SET_UP_ERROR, 409);
      }
    }

    await logAudit(c, "user", userId, "setup_first_admin", { role: "admin" });

    // Sign the caller in fresh, same as POST /invitations/accept does, now
    // that the admin role is already stamped onto the user row.
    const signInResponse = await auth.api.signInEmail({
      body: { email, password },
      asResponse: true,
    });
    return signInResponse;
  } catch (err) {
    return c.json(
      {
        error: err instanceof Error ? err.message : "Failed to create account",
      },
      500,
    );
  }
});

// --- First-time admin bootstrap ---
//
// Unset roles default to electrician (the lowest privilege), so nobody - not
// even the very first person to accept an invitation - ever gets admin just
// by being unset. That means a brand-new deployment starts with zero
// admins, and the "admin only" guard above would lock everyone out of user
// management forever with no way to ever grant the first admin role.
// attemptBootstrap() below is the one place that grants it for a workspace
// that already has some non-admin users but none of them are admin yet
// (e.g. everyone signed up through an older build, or an admin account was
// removed): it promotes the *calling* user to admin, but only while the
// workspace still has none. POST /setup/first-admin above handles the more
// common case of a completely empty workspace; this is the fallback for
// "some users exist, but none are admin".
// Once any user has an explicit "admin" role, bootstrap permanently stops
// working (adminExists() above returns true) and role changes must go
// through the admin-only endpoint above. This does not rely on, or
// interact with, the unset-role default in any way.
//
// Two entry points call it:
// - GET /admin/bootstrap-status runs it automatically, best-effort, for
//   any signed-in non-admin caller on an admin-less workspace - see the
//   comment on that route below.
// - POST /admin/bootstrap runs it on explicit request, so the frontend's
//   "Make me admin" button (and anyone scripting against the API directly)
//   keeps working exactly as before, and callers get a real HTTP status
//   they can act on instead of having to poll bootstrap-status.
//
// One more thing this can't fix on its own, and how it's handled:
//
// - TOCTOU: the adminExists() check and the role write below are two
//   separate D1 statements, not one atomic operation, so two concurrent
//   callers can both observe "no admin" and both write "admin" before
//   either write is visible to the other's check. attemptBootstrap()
//   re-checks immediately after writing and has the loser of the race
//   demote itself back - see the comment inline below.

const ALREADY_BOOTSTRAPPED_ERROR = {
  error:
    "An admin already exists. Ask them to promote you from Settings > Users.",
};

/**
 * Attempts to promote `userId` to admin on a genuinely admin-less
 * workspace. Never throws - D1 failures are caught and reported as a 500
 * result, same as every other route in this file, so both callers (the
 * explicit POST route and the automatic call from bootstrap-status) can
 * treat this as a plain result object instead of a try/catch.
 */
async function attemptBootstrap(
  c: Context<AppEnv>,
  userId: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  try {
    const db = c.get("db");
    const [caller] = await db
      .select({ role: userTable.role, email: userTable.email })
      .from(userTable)
      .where(eq(userTable.id, userId));

    const adminEmail = bootstrapAdminEmail(c);
    if (!adminEmail) {
      c.get("logger").warn(
        "BOOTSTRAP_ADMIN_EMAIL is not set - bootstrap is disabled until it is. " +
          "Set BOOTSTRAP_ADMIN_EMAIL to the email address that should reclaim admin, or " +
          "promote a user directly with a D1 query (see README.md).",
      );
      return {
        status: 403,
        body: {
          error:
            "This workspace has no admin and BOOTSTRAP_ADMIN_EMAIL is not configured, so " +
            "self-service bootstrap is disabled. Ask whoever deployed this instance to set " +
            "BOOTSTRAP_ADMIN_EMAIL (see README.md), or promote a user directly with a D1 query.",
        },
      };
    }

    const callerEmail = caller?.email?.toLowerCase();
    if (callerEmail !== adminEmail) {
      return {
        status: 403,
        body: {
          error:
            "Bootstrap is restricted to a specific admin email for this workspace. " +
            "Ask that person to sign in and bootstrap, or ask an existing admin to promote you.",
        },
      };
    }

    if (await adminExists(c)) {
      return { status: 409, body: ALREADY_BOOTSTRAPPED_ERROR };
    }

    // The role this user held before bootstrapping - used to restore it if
    // this call turns out to have lost the TOCTOU race just below, rather
    // than unconditionally dropping the loser to electrician.
    const priorRole = resolveRole(caller?.role);

    await db
      .update(userTable)
      .set({ role: "admin", updatedAt: new Date() })
      .where(eq(userTable.id, userId));

    // TOCTOU guard: the adminExists() check above and this write are not
    // atomic, so two concurrent callers can both have observed "no admin"
    // and both reach this point. The best available fix is a re-check
    // immediately after writing: list every admin that exists now. If more
    // than one shows up, this was a race - deterministically pick a single
    // winner (earliest updatedAt, ties broken by the lower user id, so
    // every caller in the race picks the same winner from the same data)
    // and have every other caller demote itself back to its prior role and
    // report the same "already exists" error a caller who simply lost the
    // race would see.
    const admins = await findAdmins(c);
    if (admins.length > 1) {
      const winner = admins.reduce((a, b) =>
        a.updatedAt.getTime() !== b.updatedAt.getTime()
          ? a.updatedAt.getTime() < b.updatedAt.getTime()
            ? a
            : b
          : a.id < b.id
            ? a
            : b,
      );
      if (winner.id !== userId) {
        await db
          .update(userTable)
          .set({ role: priorRole, updatedAt: new Date() })
          .where(eq(userTable.id, userId));
        return { status: 409, body: ALREADY_BOOTSTRAPPED_ERROR };
      }
    }

    await logAudit(c, "user", userId, "bootstrap_admin", { priorRole });
    return { status: 200, body: { ok: true } };
  } catch (err) {
    c.get("logger")?.error({ err }, "Failed to bootstrap admin");
    return {
      status: 500,
      body: { error: "Failed to bootstrap admin" },
    };
  }
}

router.get("/admin/bootstrap-status", async (c) => {
  const userId = getUserId(c);
  if (!userId) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  try {
    // Auto-bootstrap: UsersPage calls this route for any signed-in,
    // non-admin user as soon as they open Settings -> Users, so on a still
    // admin-less workspace with BOOTSTRAP_ADMIN_EMAIL configured, this
    // promotes that one named person the moment they land there - no
    // separate "Make me admin" click required. attemptBootstrap() requires
    // BOOTSTRAP_ADMIN_EMAIL to be set at all (see the comment on it above)
    // and enforces the TOCTOU-safe single-winner logic, so a caller who
    // doesn't match the configured email, or who loses a concurrent race,
    // simply doesn't get promoted - and if it isn't configured, nobody
    // does, silently, every time this route is hit.
    //
    // `justBootstrapped` tells the frontend this exact call is what did it,
    // so it can reload immediately instead of rendering "Admin access
    // required" from a stale client-side session.
    let justBootstrapped = false;
    if (!(await adminExists(c))) {
      const result = await attemptBootstrap(c, userId);
      justBootstrapped = result.status === 200;
    }
    return c.json({ adminExists: await adminExists(c), justBootstrapped });
  } catch (err) {
    return c.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to check admin status",
      },
      500,
    );
  }
});

router.post("/admin/bootstrap", async (c) => {
  const userId = getUserId(c);
  if (!userId) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const result = await attemptBootstrap(c, userId);
  return c.json(result.body, result.status as 200 | 400 | 403 | 409 | 500);
});

export default router;
