import { useEffect, useState } from "react";
import { toast } from "sonner";
import { authClient } from "../../lib/authClient";

/**
 * Minimal in-app replacement for Clerk's hosted account-portal modal
 * (`openUserProfile`) - Better Auth has no equivalent hosted UI. Rather than
 * build a full account-management surface, this covers the one thing that
 * modal was actually used for here (per its old title: "Change password /
 * account security"): showing who's signed in and letting them change their
 * password via `authClient.changePassword`.
 */
export function AccountModal({
  open,
  onClose,
  name,
  email,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  email: string;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const handleClose = () => {
    setCurrentPassword("");
    setNewPassword("");
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCurrentPassword("");
        setNewPassword("");
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const { error } = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (error) {
        toast.error(error.message ?? "Failed to change password");
        return;
      }
      toast.success("Password updated");
      setCurrentPassword("");
      setNewPassword("");
      onClose();
    } catch {
      toast.error("Failed to change password");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ backgroundColor: "var(--overlay)" }}
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-modal-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 380,
          maxWidth: "100%",
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 12,
          padding: 24,
        }}
      >
        <h2
          id="account-modal-title"
          style={{
            fontFamily: "var(--font-heading)",
            fontWeight: 700,
            fontSize: 16,
            color: "var(--ink)",
            marginBottom: 2,
          }}
        >
          {name}
        </h2>
        <p
          style={{
            fontFamily: "monospace",
            fontSize: 12,
            color: "var(--muted)",
            marginBottom: 20,
          }}
        >
          {email}
        </p>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gap: 4 }}>
            <label
              htmlFor="account-current-password"
              style={{
                fontFamily: "var(--font-heading)",
                fontWeight: 600,
                fontSize: 11,
                color: "var(--muted)",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
              }}
            >
              Current password
            </label>
            <input
              id="account-current-password"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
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
          <div style={{ display: "grid", gap: 4 }}>
            <label
              htmlFor="account-new-password"
              style={{
                fontFamily: "var(--font-heading)",
                fontWeight: 600,
                fontSize: 11,
                color: "var(--muted)",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
              }}
            >
              New password
            </label>
            <input
              id="account-new-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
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
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button
              type="button"
              onClick={handleClose}
              style={{
                flex: 1,
                padding: "9px 0",
                borderRadius: 6,
                backgroundColor: "transparent",
                color: "var(--ink-2)",
                fontFamily: "var(--font-heading)",
                fontWeight: 600,
                fontSize: 12,
                border: "1px solid var(--border)",
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              style={{
                flex: 1,
                padding: "9px 0",
                borderRadius: 6,
                backgroundColor: "var(--accent)",
                color: "#fff",
                fontFamily: "var(--font-heading)",
                fontWeight: 600,
                fontSize: 12,
                border: "none",
                cursor: saving ? "default" : "pointer",
                opacity: saving ? 0.6 : 1,
              }}
            >
              {saving ? "Saving..." : "Update password"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
