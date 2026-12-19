import type { Bindings } from "../types";

export interface EmailSendResult {
  sent: boolean;
  reason?: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return escapeHtml(parsed.toString());
    }
  } catch {
    // reject non-URLs
  }
  return "#";
}

async function sendResendEmail(
  env: Bindings,
  payload: { to: string; subject: string; html: string; text: string },
): Promise<EmailSendResult> {
  if (!env.RESEND_API_KEY) {
    return { sent: false, reason: "RESEND_API_KEY not configured" };
  }
  const from = env.EMAIL_FROM?.trim() || "ElectricalOS <onboarding@resend.dev>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [payload.to],
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      }),
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 500);
      return { sent: false, reason: `Resend HTTP ${res.status}: ${body}` };
    }
    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      reason: err instanceof Error ? err.message : "Failed to send email",
    };
  }
}

export async function sendInviteEmail(
  env: Bindings,
  opts: { to: string; role: string; acceptUrl: string },
): Promise<EmailSendResult> {
  const roleHtml = escapeHtml(opts.role);
  const href = safeHref(opts.acceptUrl);
  return sendResendEmail(env, {
    to: opts.to,
    subject: "You're invited to ElectricalOS",
    html: `<p>You have been invited to join <strong>ElectricalOS</strong> as <strong>${roleHtml}</strong>.</p><p><a href="${href}">Accept your invitation</a> (expires in 7 days).</p>`,
    text: `You have been invited to join ElectricalOS as ${opts.role}.\n\nAccept your invitation (expires in 7 days): ${opts.acceptUrl}`,
  });
}

export async function sendPasswordResetEmail(
  env: Bindings,
  opts: { to: string; resetUrl: string },
): Promise<EmailSendResult> {
  const href = safeHref(opts.resetUrl);
  return sendResendEmail(env, {
    to: opts.to,
    subject: "Reset your ElectricalOS password",
    html: `<p>We received a request to reset your <strong>ElectricalOS</strong> password.</p><p><a href="${href}">Reset password</a></p><p>If you didn't request this, you can safely ignore this email.</p>`,
    text: `Reset your ElectricalOS password: ${opts.resetUrl}\n\nIf you didn't request this, you can safely ignore this email.`,
  });
}
