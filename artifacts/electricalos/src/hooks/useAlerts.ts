import { useMemo } from "react";
import { useApp } from "../store/AppContext";
import { useRole } from "./useRole";

export type AlertSeverity = "critical" | "warning" | "info";

export interface AppAlert {
  id: string;
  severity: AlertSeverity;
  category: "document" | "invoice" | "equipment" | "rams" | "certificate";
  title: string;
  detail: string;
  href: string;
}

function daysUntil(dateStr: string | null | undefined): number {
  if (!dateStr) return Infinity;
  return Math.floor((new Date(dateStr).getTime() - Date.now()) / 86400000);
}

function daysAgo(dateStr: string | null | undefined): number {
  if (!dateStr) return 0;
  return Math.max(
    0,
    Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000),
  );
}

export function useAlerts(): AppAlert[] {
  const { state } = useApp();
  const role = useRole();
  const canManage = role === "admin" || role === "manager";
  const { documents, invoices, equipment, rams, certificates } = state;

  return useMemo(() => {
    const alerts: AppAlert[] = [];

    // Documents expiring
    for (const doc of documents) {
      const days = daysUntil(doc.expiry_date);
      if (days <= 0) {
        alerts.push({
          id: `doc-exp-${doc.id}`,
          severity: "critical",
          category: "document",
          title: `${doc.name} expired`,
          detail: `Expired ${Math.abs(days)} day${Math.abs(days) !== 1 ? "s" : ""} ago`,
          href: "/documents",
        });
      } else if (days <= 14) {
        alerts.push({
          id: `doc-exp-${doc.id}`,
          severity: "critical",
          category: "document",
          title: `${doc.name} expires soon`,
          detail: `Expires in ${days} day${days !== 1 ? "s" : ""}`,
          href: "/documents",
        });
      } else if (days <= 30) {
        alerts.push({
          id: `doc-exp-${doc.id}`,
          severity: "warning",
          category: "document",
          title: `${doc.name} expiring`,
          detail: `Expires in ${days} days`,
          href: "/documents",
        });
      }
    }

    // Overdue sales invoices (managers/admins only)
    if (canManage) {
      for (const inv of invoices) {
        if (inv.subcontractor_id) continue;
        if (
          inv.status === "overdue" ||
          (inv.status === "sent" && inv.due_date && daysAgo(inv.due_date) > 0)
        ) {
          const overdueDays = daysAgo(inv.due_date ?? undefined);
          alerts.push({
            id: `inv-overdue-${inv.id}`,
            severity: overdueDays > 30 ? "critical" : "warning",
            category: "invoice",
            title: `${inv.invoice_number} overdue`,
            detail: `${overdueDays} day${overdueDays !== 1 ? "s" : ""} overdue · £${inv.total_amount.toLocaleString("en-GB", { minimumFractionDigits: 2 })}`,
            href: "/invoices",
          });
        }
      }
    }

    // Test gear calibration / PAT / fleet MOT / service / LOLER due
    for (const eq of equipment) {
      const checks = [
        { key: "cal", date: eq.calibration_due, label: "UKAS calibration" },
        { key: "pat", date: eq.pat_due, label: "PAT test" },
        { key: "svc", date: eq.service_due, label: "service" },
        { key: "mot", date: eq.mot_due, label: "MOT" },
        { key: "loler", date: eq.thorough_exam_due, label: "LOLER exam" },
      ];
      for (const { key, date, label } of checks) {
        if (!date) continue;
        const days = daysUntil(date);
        if (days <= 0) {
          alerts.push({
            id: `equip-${key}-${eq.id}`,
            severity: "critical",
            category: "equipment",
            title: `${eq.name} ${label} overdue`,
            detail: `Overdue by ${Math.abs(days)} day${Math.abs(days) !== 1 ? "s" : ""}`,
            href: "/equipment",
          });
        } else if (days <= 21) {
          alerts.push({
            id: `equip-${key}-${eq.id}`,
            severity: "warning",
            category: "equipment",
            title: `${eq.name} ${label} due`,
            detail: `Due in ${days} day${days !== 1 ? "s" : ""}`,
            href: "/equipment",
          });
        }
      }
    }

    // Certificates: unsatisfactory outcomes, pending Part P, and renewal pipeline
    for (const cert of certificates) {
      if (cert.outcome === "unsatisfactory") {
        alerts.push({
          id: `cert-unsat-${cert.id}`,
          severity: cert.c1_count > 0 ? "critical" : "warning",
          category: "certificate",
          title: `${cert.cert_number} unsatisfactory`,
          detail: `${cert.c1_count} C1 · ${cert.c2_count} C2 · ${cert.fi_count} FI — remedial quote needed`,
          href: "/certificates",
        });
      }
      if (
        cert.part_p_notifiable &&
        !cert.part_p_notified &&
        cert.status === "issued"
      ) {
        alerts.push({
          id: `cert-partp-${cert.id}`,
          severity: "warning",
          category: "certificate",
          title: `${cert.cert_number} Part P pending`,
          detail: "Building Control / scheme notification not yet logged",
          href: "/certificates",
        });
      }
      if (cert.status === "issued" && cert.next_inspection_date) {
        const renewDays = daysUntil(cert.next_inspection_date);
        if (renewDays <= 30) {
          alerts.push({
            id: `cert-renew-${cert.id}`,
            severity: renewDays <= 0 ? "warning" : "info",
            category: "certificate",
            title: `${cert.cert_number} inspection renewal ${renewDays <= 0 ? "due" : "upcoming"}`,
            detail:
              renewDays <= 0
                ? `${cert.type.toUpperCase()} re-inspection overdue (${cert.site_address ?? cert.client_name ?? "site"})`
                : `Re-inspection due in ${renewDays} day${renewDays !== 1 ? "s" : ""}`,
            href: "/certificates",
          });
        }
      }
    }

    // RAMS due for review, or active on a job but never briefed to anyone
    for (const r of rams) {
      if (r.status !== "active") continue;
      const days = daysUntil(r.review_date);
      if (r.review_date && days <= 0) {
        alerts.push({
          id: `rams-review-${r.id}`,
          severity: "critical",
          category: "rams",
          title: `${r.title} review overdue`,
          detail: `Review was due ${Math.abs(days)} day${Math.abs(days) !== 1 ? "s" : ""} ago`,
          href: "/rams",
        });
      } else if (r.review_date && days <= 14) {
        alerts.push({
          id: `rams-review-${r.id}`,
          severity: "warning",
          category: "rams",
          title: `${r.title} review due`,
          detail: `Due in ${days} day${days !== 1 ? "s" : ""}`,
          href: "/rams",
        });
      } else if (!r.briefed_at) {
        alerts.push({
          id: `rams-unbriefed-${r.id}`,
          severity: "warning",
          category: "rams",
          title: `${r.title} not yet briefed`,
          detail: "Active RAMS with no toolbox-talk sign-off recorded",
          href: "/rams",
        });
      }
    }

    return alerts.sort((a, b) => {
      const sev = { critical: 0, warning: 1, info: 2 };
      return sev[a.severity] - sev[b.severity];
    });
  }, [canManage, documents, invoices, equipment, rams, certificates]);
}
