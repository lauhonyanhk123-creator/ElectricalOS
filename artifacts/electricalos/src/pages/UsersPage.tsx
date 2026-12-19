import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { useSession } from "../lib/authClient";
import { useRole, isAtLeast, ROLE_LABELS, type Role } from "../hooks/useRole";
import { useConfirm } from "../components/ui/ConfirmDialog";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

interface AppUser {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  image: string | null;
  active: boolean;
  createdAt: string;
}

interface Invitation {
  id: string;
  email: string;
  role: Role;
  acceptUrl?: string;
  createdAt: string;
}

const ROLE_COLORS: Record<Role, { bg: string; text: string; border: string }> =
  {
    admin: { bg: "#fef3c7", text: "#92400e", border: "rgba(146,64,14,0.2)" },
    manager: {
      bg: "var(--accent-bg)",
      text: "var(--accent)",
      border: "rgba(2,132,199,0.2)",
    },
    electrician: {
      bg: "#f3f4f6",
      text: "var(--ink-2)",
      border: "rgba(74,69,64,0.2)",
    },
  };

export function UsersPage() {
  const confirm = useConfirm();
  const { data: session, refetch: refetchSession } = useSession();
  const currentUser = session?.user;
  const role = useRole();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState<string | null>(null);
  const [togglingActive, setTogglingActive] = useState<string | null>(null);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("electrician");
  const [inviting, setInviting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<AppUser | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetting, setResetting] = useState(false);
  // Only relevant for non-admins: true when the workspace has no admin yet
  // and this caller wasn't auto-promoted (e.g. BOOTSTRAP_ADMIN_EMAIL is set
  // to someone else), which unlocks the manual "make me admin" fallback
  // screen below.
  const [noAdminYet, setNoAdminYet] = useState(false);

  const checkBootstrap = useCallback(async () => {
    try {
      const r = await fetch(`${BASE}/api/admin/bootstrap-status`);
      if (!r.ok) return;
      const data = await r.json();
      if (data.justBootstrapped) {
        // The server just promoted this caller to admin as a side effect of
        // this same status check (see routes/admin.ts) - no button click
        // needed. The client's cached session role hasn't caught up with
        // that write yet, so reload the same way handleBootstrap does after
        // a manual click, rather than briefly flashing "Admin access
        // required".
        toast.success("You're now an admin. Reloading...");
        await refetchSession();
        window.location.reload();
        return;
      }
      setNoAdminYet(!data.adminExists);
    } catch {
      // Network error: fail closed and just show "Admin access required"
      // instead of the bootstrap screen.
    }
  }, [refetchSession]);

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      const r = await fetch(`${BASE}/api/admin/users`);
      if (!r.ok) throw new Error();
      const data: AppUser[] = await r.json();
      setUsers(data);
    } catch {
      toast.error("Failed to load users");
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchInvitations = useCallback(async () => {
    try {
      const r = await fetch(`${BASE}/api/admin/invitations`);
      if (!r.ok) return;
      setInvitations(await r.json());
    } catch {
      // Non-critical: the invite panel just shows an empty pending list.
    }
  }, []);

  useEffect(() => {
    // Admins see the full member list; everyone else only needs to know
    // whether bootstrap is available, so we skip fetching the (admin-only)
    // user list entirely for them.
    if (isAtLeast(role, "admin")) {
      fetchUsers();
      fetchInvitations();
    } else {
      setLoading(false);
      checkBootstrap();
    }
  }, [role, fetchUsers, fetchInvitations, checkBootstrap]);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setInviting(true);
    try {
      const r = await fetch(`${BASE}/api/admin/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Failed to create invitation");
      if (data.acceptUrl) {
        try {
          await navigator.clipboard.writeText(data.acceptUrl);
          toast.success(
            `Invite link created & copied for ${inviteEmail.trim()} — share via WhatsApp, SMS, or email`,
          );
        } catch {
          toast.success(
            `Invitation created for ${inviteEmail.trim()} — use "Copy link" below to share`,
          );
        }
      } else {
        toast.success(`Invitation created for ${inviteEmail.trim()}`);
      }
      setInviteEmail("");
      setInviteRole("electrician");
      fetchInvitations();
    } catch (err: any) {
      toast.error(err.message || "Failed to create invitation");
    } finally {
      setInviting(false);
    }
  }

  async function handleRevoke(id: string) {
    const ok = await confirm(
      "Revoke this pending invitation? The link will stop working immediately.",
      {
        title: "Revoke invitation?",
        confirmLabel: "Revoke",
      },
    );
    if (!ok) return;
    setRevokingId(id);
    try {
      const r = await fetch(`${BASE}/api/admin/invitations/${id}`, {
        method: "DELETE",
      });
      if (!r.ok) throw new Error();
      setInvitations((prev) => prev.filter((inv) => inv.id !== id));
      toast.success("Invitation revoked");
    } catch {
      toast.error("Failed to revoke invitation");
    } finally {
      setRevokingId(null);
    }
  }

  /** Self-promotes the current user to admin, then reloads so the cached session role updates everywhere. */
  async function handleBootstrap() {
    setBootstrapping(true);
    try {
      const r = await fetch(`${BASE}/api/admin/bootstrap`, { method: "POST" });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Failed to become admin");
      toast.success("You're now an admin. Reloading...");
      await refetchSession();
      window.location.reload();
    } catch (err: any) {
      // Most likely someone else became admin in the meantime (409); hide
      // the bootstrap screen so we fall back to "Admin access required".
      toast.error(err.message || "Failed to become admin");
      setNoAdminYet(false);
    } finally {
      setBootstrapping(false);
    }
  }

  async function handleRoleChange(userId: string, newRole: Role) {
    if (userId === currentUser?.id && newRole !== "admin") {
      toast.error("You cannot demote yourself");
      return;
    }
    setUpdating(userId);
    try {
      const r = await fetch(`${BASE}/api/admin/users/${userId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: newRole }),
      });
      if (!r.ok) throw new Error();
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u)),
      );
      toast.success("Role updated");
    } catch {
      toast.error("Failed to update role");
    } finally {
      setUpdating(null);
    }
  }

  async function handleCopyInviteLink(url?: string) {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Invite link copied to clipboard");
    } catch {
      toast.error("Could not copy link");
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget || resetPassword.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    setResetting(true);
    try {
      const r = await fetch(
        `${BASE}/api/admin/users/${resetTarget.id}/reset-password`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: resetPassword }),
        },
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "Failed to reset password");
      toast.success(
        `Password reset for ${resetTarget.email ?? resetTarget.name}`,
      );
      setResetTarget(null);
      setResetPassword("");
    } catch (err: any) {
      toast.error(err.message || "Failed to reset password");
    } finally {
      setResetting(false);
    }
  }

  async function handleToggleActive(userId: string, nextActive: boolean) {
    if (userId === currentUser?.id) {
      toast.error("You can't deactivate your own account");
      return;
    }
    if (!nextActive) {
      const ok = await confirm(
        "Deactivate this account? Their active sessions will be signed out immediately.",
        {
          title: "Deactivate user?",
          confirmLabel: "Deactivate",
        },
      );
      if (!ok) return;
    }
    setTogglingActive(userId);
    try {
      const r = await fetch(`${BASE}/api/admin/users/${userId}/active`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: nextActive }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "Failed to update account");
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, active: nextActive } : u)),
      );
      toast.success(nextActive ? "Account reactivated" : "Account deactivated");
    } catch (err: any) {
      toast.error(err.message || "Failed to update account");
    } finally {
      setTogglingActive(null);
    }
  }

  if (!isAtLeast(role, "admin")) {
    if (noAdminYet) {
      return (
        <div
          className="flex flex-col items-center justify-center min-h-[50vh] gap-4"
          style={{ maxWidth: 420, margin: "0 auto", textAlign: "center" }}
        >
          <p
            style={{
              fontFamily: "var(--font-heading)",
              fontWeight: 700,
              fontSize: 18,
              color: "var(--ink)",
            }}
          >
            First-time setup
          </p>
          <p
            style={{
              color: "var(--muted)",
              fontSize: 13,
              fontFamily: "var(--font-body)",
              lineHeight: 1.5,
            }}
          >
            No admin has been set up yet for this workspace. Since you're the
            first person here, you can make yourself the admin now.
          </p>
          <button
            onClick={handleBootstrap}
            disabled={bootstrapping}
            style={{
              padding: "10px 20px",
              borderRadius: 8,
              backgroundColor: "var(--accent)",
              color: "#fff",
              fontFamily: "var(--font-heading)",
              fontWeight: 600,
              fontSize: 13,
              border: "none",
              cursor: bootstrapping ? "default" : "pointer",
              opacity: bootstrapping ? 0.6 : 1,
            }}
          >
            {bootstrapping ? "Setting up..." : "Make me admin"}
          </button>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
        <p
          style={{
            color: "var(--muted)",
            fontSize: 14,
            fontFamily: "var(--font-body)",
          }}
        >
          Admin access required
        </p>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 900 }}>
      <div className="mb-6">
        <h1
          style={{
            fontFamily: "var(--font-heading)",
            fontWeight: 700,
            fontSize: 22,
            color: "var(--ink)",
            letterSpacing: "-0.02em",
            marginBottom: 4,
          }}
        >
          Users
        </h1>
        <p
          style={{
            color: "var(--muted)",
            fontSize: 13,
            fontFamily: "var(--font-body)",
          }}
        >
          Manage team access and roles. Changes take effect on next sign-in.
          Sign-up is invite-only — new teammates must be invited below.
        </p>
      </div>

      <form
        onSubmit={handleInvite}
        style={{
          border: "1px solid var(--border)",
          borderRadius: 10,
          backgroundColor: "var(--surface)",
          padding: 16,
          marginBottom: 20,
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          alignItems: "flex-end",
        }}
      >
        <div style={{ flex: "1 1 220px", display: "grid", gap: 4 }}>
          <label
            style={{
              fontFamily: "var(--font-heading)",
              fontWeight: 600,
              fontSize: 11,
              color: "var(--muted)",
              textTransform: "uppercase",
              letterSpacing: "0.06em",
            }}
          >
            Invite a teammate
          </label>
          <input
            type="email"
            required
            placeholder="name@company.com"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            style={{
              fontFamily: "var(--font-body)",
              fontSize: 13,
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              backgroundColor: "#ffffff",
              color: "var(--ink)",
            }}
          />
        </div>
        <select
          value={inviteRole}
          onChange={(e) => setInviteRole(e.target.value as Role)}
          style={{
            fontFamily: "var(--font-heading)",
            fontSize: 12,
            padding: "9px 8px",
            borderRadius: 6,
            border: "1px solid var(--border)",
            backgroundColor: "#ffffff",
            color: "var(--ink)",
            cursor: "pointer",
          }}
        >
          <option value="electrician">Electrician</option>
          <option value="manager">Manager</option>
          <option value="admin">Admin</option>
        </select>
        <button
          type="submit"
          disabled={inviting}
          style={{
            padding: "9px 18px",
            borderRadius: 6,
            backgroundColor: "var(--accent)",
            color: "#fff",
            fontFamily: "var(--font-heading)",
            fontWeight: 600,
            fontSize: 12,
            border: "none",
            cursor: inviting ? "default" : "pointer",
            opacity: inviting ? 0.6 : 1,
          }}
        >
          {inviting ? "Creating..." : "Create invite link"}
        </button>
      </form>

      {invitations.length > 0 && (
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: 10,
            backgroundColor: "var(--surface)",
            overflow: "hidden",
            marginBottom: 20,
          }}
        >
          <div
            style={{
              padding: "10px 16px",
              borderBottom: "1px solid var(--surface-3)",
            }}
          >
            <span
              style={{
                fontFamily: "var(--font-heading)",
                fontWeight: 600,
                fontSize: 11,
                color: "var(--muted)",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
              }}
            >
              Pending invitations
            </span>
          </div>
          {invitations.map((inv, idx) => (
            <div
              key={inv.id}
              style={{
                padding: "12px 16px",
                display: "flex",
                alignItems: "center",
                gap: 12,
                borderBottom:
                  idx < invitations.length - 1
                    ? "1px solid var(--surface-3)"
                    : "none",
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <span
                  style={{
                    fontFamily: "var(--font-body)",
                    fontSize: 12,
                    color: "var(--ink)",
                  }}
                >
                  {inv.email}
                </span>
              </div>
              <span
                style={{
                  padding: "3px 10px",
                  borderRadius: 99,
                  fontSize: 11,
                  fontWeight: 600,
                  fontFamily: "var(--font-heading)",
                  backgroundColor: ROLE_COLORS[inv.role].bg,
                  color: ROLE_COLORS[inv.role].text,
                  border: `1px solid ${ROLE_COLORS[inv.role].border}`,
                }}
              >
                {ROLE_LABELS[inv.role]}
              </span>
              {inv.acceptUrl && (
                <button
                  onClick={() => handleCopyInviteLink(inv.acceptUrl)}
                  style={{
                    padding: "5px 12px",
                    borderRadius: 6,
                    backgroundColor: "transparent",
                    color: "var(--accent)",
                    fontFamily: "var(--font-heading)",
                    fontWeight: 600,
                    fontSize: 11,
                    border: "1px solid rgba(2,132,199,0.3)",
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                  }}
                >
                  Copy link
                </button>
              )}
              <button
                onClick={() => handleRevoke(inv.id)}
                disabled={revokingId === inv.id}
                style={{
                  padding: "5px 12px",
                  borderRadius: 6,
                  backgroundColor: "transparent",
                  color: "var(--danger)",
                  fontFamily: "var(--font-heading)",
                  fontWeight: 600,
                  fontSize: 11,
                  border: "1px solid rgba(178,58,38,0.3)",
                  cursor: revokingId === inv.id ? "default" : "pointer",
                  opacity: revokingId === inv.id ? 0.5 : 1,
                }}
              >
                {revokingId === inv.id ? "Revoking..." : "Revoke"}
              </button>
            </div>
          ))}
        </div>
      )}

      {loading ? (
        <div style={{ display: "grid", gap: 12 }}>
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              style={{
                height: 72,
                borderRadius: 8,
                backgroundColor: "var(--surface-2)",
                animation: "pulse 1.5s ease-in-out infinite",
              }}
            />
          ))}
        </div>
      ) : (
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: 10,
            backgroundColor: "var(--surface)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: "10px 16px",
              borderBottom: "1px solid var(--surface-3)",
              display: "grid",
              gridTemplateColumns: "1fr auto",
              gap: 12,
              alignItems: "center",
            }}
          >
            <span
              style={{
                fontFamily: "var(--font-heading)",
                fontWeight: 600,
                fontSize: 11,
                color: "var(--muted)",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
              }}
            >
              {users.length} member{users.length !== 1 ? "s" : ""}
            </span>
          </div>
          {users.map((u, idx) => {
            const name = u.name || u.email || "Unknown";
            const initials = (u.name?.[0] ?? u.email?.[0] ?? "?").toUpperCase();
            const isSelf = u.id === currentUser?.id;
            const colors = ROLE_COLORS[u.role];
            return (
              <div
                key={u.id}
                style={{
                  padding: "14px 16px",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  borderBottom:
                    idx < users.length - 1
                      ? "1px solid var(--surface-3)"
                      : "none",
                  opacity: u.active ? 1 : 0.55,
                }}
              >
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: "50%",
                    backgroundColor: "var(--accent)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <span
                    style={{
                      color: "#fff",
                      fontWeight: 700,
                      fontSize: 14,
                      fontFamily: "var(--font-heading)",
                    }}
                  >
                    {initials}
                  </span>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{ display: "flex", alignItems: "center", gap: 8 }}
                  >
                    <span
                      style={{
                        fontFamily: "var(--font-heading)",
                        fontWeight: 600,
                        fontSize: 13,
                        color: "var(--ink)",
                      }}
                    >
                      {name}
                    </span>
                    {isSelf && (
                      <span
                        style={{
                          fontFamily: "var(--font-body)",
                          fontSize: 10,
                          color: "var(--muted-2)",
                        }}
                      >
                        you
                      </span>
                    )}
                    {!u.active && (
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 99,
                          fontSize: 10,
                          fontWeight: 600,
                          fontFamily: "var(--font-heading)",
                          backgroundColor: "#f3e8e8",
                          color: "var(--danger)",
                          border: "1px solid rgba(178,58,38,0.2)",
                        }}
                      >
                        Deactivated
                      </span>
                    )}
                  </div>
                  <span
                    style={{
                      fontFamily: "var(--font-body)",
                      fontSize: 11,
                      color: "var(--muted)",
                    }}
                  >
                    {u.email}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span
                    style={{
                      padding: "3px 10px",
                      borderRadius: 99,
                      fontSize: 11,
                      fontWeight: 600,
                      fontFamily: "var(--font-heading)",
                      backgroundColor: colors.bg,
                      color: colors.text,
                      border: `1px solid ${colors.border}`,
                    }}
                  >
                    {ROLE_LABELS[u.role]}
                  </span>
                  <select
                    value={u.role}
                    disabled={updating === u.id}
                    onChange={(e) =>
                      handleRoleChange(u.id, e.target.value as Role)
                    }
                    style={{
                      fontFamily: "var(--font-heading)",
                      fontSize: 12,
                      padding: "5px 8px",
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                      backgroundColor: "#ffffff",
                      color: "var(--ink)",
                      cursor: "pointer",
                      opacity: updating === u.id ? 0.5 : 1,
                    }}
                  >
                    <option value="electrician">Electrician</option>
                    <option value="manager">Manager</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button
                    onClick={() => {
                      setResetTarget(u);
                      setResetPassword("");
                    }}
                    style={{
                      padding: "5px 12px",
                      borderRadius: 6,
                      backgroundColor: "transparent",
                      color: "var(--ink-2)",
                      fontFamily: "var(--font-heading)",
                      fontWeight: 600,
                      fontSize: 11,
                      border: "1px solid var(--border)",
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Reset password
                  </button>
                  {!isSelf && (
                    <button
                      onClick={() => handleToggleActive(u.id, !u.active)}
                      disabled={togglingActive === u.id}
                      style={{
                        padding: "5px 12px",
                        borderRadius: 6,
                        backgroundColor: "transparent",
                        color: u.active ? "var(--danger)" : "var(--accent)",
                        fontFamily: "var(--font-heading)",
                        fontWeight: 600,
                        fontSize: 11,
                        border: `1px solid ${
                          u.active
                            ? "rgba(178,58,38,0.3)"
                            : "rgba(27,94,120,0.3)"
                        }`,
                        cursor: togglingActive === u.id ? "default" : "pointer",
                        opacity: togglingActive === u.id ? 0.5 : 1,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {togglingActive === u.id
                        ? "Working..."
                        : u.active
                          ? "Deactivate"
                          : "Reactivate"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div
        style={{
          marginTop: 24,
          padding: 16,
          borderRadius: 8,
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
        }}
      >
        <p
          style={{
            fontFamily: "var(--font-heading)",
            fontWeight: 600,
            fontSize: 12,
            color: "var(--ink)",
            marginBottom: 8,
          }}
        >
          Role permissions
        </p>
        <div style={{ display: "grid", gap: 6 }}>
          {(
            [
              [
                "Admin",
                "Full access — users, audit log, accounting, bank/tax settings & CIS",
              ],
              [
                "Manager",
                "Operational modules, quotes, invoices & reports (no users, audit log, accounting or CIS/bank settings)",
              ],
              [
                "Electrician",
                "Assigned jobs, draft certificates, schedule, shared docs, RAMS & timesheets",
              ],
            ] as const
          ).map(([r, desc]) => (
            <div
              key={r}
              style={{ display: "flex", gap: 10, alignItems: "flex-start" }}
            >
              <span
                style={{
                  fontFamily: "var(--font-heading)",
                  fontWeight: 600,
                  fontSize: 11,
                  color: "var(--muted)",
                  minWidth: 64,
                }}
              >
                {r}
              </span>
              <span
                style={{
                  fontFamily: "var(--font-body)",
                  fontSize: 12,
                  color: "var(--muted)",
                  lineHeight: 1.5,
                }}
              >
                {desc}
              </span>
            </div>
          ))}
        </div>
      </div>

      {resetTarget && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15,23,42,0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 50,
            padding: 16,
          }}
        >
          <form
            onSubmit={handleResetPassword}
            style={{
              width: "100%",
              maxWidth: 400,
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 10,
              padding: 20,
            }}
          >
            <h3
              style={{
                fontFamily: "var(--font-heading)",
                fontWeight: 700,
                fontSize: 15,
                color: "var(--ink)",
                margin: "0 0 6px",
              }}
            >
              Reset password
            </h3>
            <p
              style={{
                fontFamily: "var(--font-body)",
                fontSize: 12,
                color: "var(--muted)",
                margin: "0 0 14px",
              }}
            >
              Set a new temporary password for{" "}
              <strong>{resetTarget.email ?? resetTarget.name}</strong>. Their
              existing sessions will be signed out.
            </p>
            <input
              type="password"
              required
              minLength={8}
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              placeholder="New password (min 8 characters)"
              autoFocus
              style={{
                width: "100%",
                padding: "9px 12px",
                borderRadius: 6,
                border: "1px solid var(--border)",
                backgroundColor: "#ffffff",
                color: "var(--ink)",
                fontFamily: "var(--font-body)",
                fontSize: 13,
                marginBottom: 14,
              }}
            />
            <div
              style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
            >
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setResetPassword("");
                }}
                style={{
                  padding: "7px 14px",
                  borderRadius: 6,
                  border: "1px solid var(--border)",
                  backgroundColor: "transparent",
                  color: "var(--ink-2)",
                  fontFamily: "var(--font-heading)",
                  fontWeight: 600,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resetting || resetPassword.length < 8}
                style={{
                  padding: "7px 14px",
                  borderRadius: 6,
                  border: "none",
                  backgroundColor: "var(--accent)",
                  color: "#ffffff",
                  fontFamily: "var(--font-heading)",
                  fontWeight: 600,
                  fontSize: 12,
                  cursor: resetting ? "default" : "pointer",
                  opacity: resetting || resetPassword.length < 8 ? 0.6 : 1,
                }}
              >
                {resetting ? "Saving..." : "Reset password"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
