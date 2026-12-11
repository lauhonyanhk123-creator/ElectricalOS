import { cn } from "../../lib/utils";
import type {
  JobStatus,
  QuoteStatus,
  InvoiceStatus,
  DocumentStatus,
  CISStatus,
  EquipmentStatus,
  CertificateStatus,
  CertificateOutcome,
} from "../../types";

type BadgeStatus =
  | JobStatus
  | QuoteStatus
  | InvoiceStatus
  | DocumentStatus
  | CISStatus
  | EquipmentStatus
  | CertificateStatus
  | CertificateOutcome
  | string;

const statusConfig: Record<
  string,
  { label: string; color: string; bg: string }
> = {
  enquiry: { label: "Enquiry", color: "#0284c7", bg: "rgba(2,132,199,0.12)" },
  quoted: { label: "Quoted", color: "#52525b", bg: "rgba(82,82,91,0.1)" },
  active: { label: "Active", color: "#15803d", bg: "rgba(21,128,61,0.1)" },
  on_hold: { label: "On Hold", color: "#b45309", bg: "rgba(180,83,9,0.12)" },
  complete: { label: "Complete", color: "#52525b", bg: "rgba(82,82,91,0.08)" },
  cancelled: {
    label: "Cancelled",
    color: "#b91c1c",
    bg: "rgba(185,28,28,0.1)",
  },
  draft: { label: "Draft", color: "#52525b", bg: "rgba(82,82,91,0.08)" },
  sent: { label: "Sent", color: "#52525b", bg: "rgba(82,82,91,0.1)" },
  accepted: { label: "Accepted", color: "#15803d", bg: "rgba(21,128,61,0.1)" },
  declined: { label: "Declined", color: "#b91c1c", bg: "rgba(185,28,28,0.1)" },
  expired: { label: "Expired", color: "#b91c1c", bg: "rgba(185,28,28,0.1)" },
  paid: { label: "Paid", color: "#15803d", bg: "rgba(21,128,61,0.1)" },
  overdue: { label: "Overdue", color: "#b91c1c", bg: "rgba(185,28,28,0.1)" },
  credited: { label: "Credited", color: "#52525b", bg: "rgba(82,82,91,0.08)" },
  valid: { label: "Valid", color: "#15803d", bg: "rgba(21,128,61,0.1)" },
  expiring_soon: {
    label: "Expiring",
    color: "#b45309",
    bg: "rgba(180,83,9,0.12)",
  },
  pending: { label: "Pending", color: "#52525b", bg: "rgba(82,82,91,0.08)" },
  approved: { label: "Approved", color: "#15803d", bg: "rgba(21,128,61,0.1)" },
  queried: { label: "Queried", color: "#b91c1c", bg: "rgba(185,28,28,0.1)" },
  query: { label: "Query", color: "#b91c1c", bg: "rgba(185,28,28,0.1)" },
  gross: { label: "Gross", color: "#15803d", bg: "rgba(21,128,61,0.1)" },
  net: { label: "Net 20%", color: "#52525b", bg: "rgba(82,82,91,0.1)" },
  verified_net: {
    label: "Verified Net",
    color: "#52525b",
    bg: "rgba(82,82,91,0.1)",
  },
  unmatched: {
    label: "Unmatched",
    color: "#b45309",
    bg: "rgba(180,83,9,0.12)",
  },
  unverified: {
    label: "Unverified",
    color: "#b91c1c",
    bg: "rgba(185,28,28,0.1)",
  },
  available: {
    label: "Available",
    color: "#15803d",
    bg: "rgba(21,128,61,0.1)",
  },
  on_site: { label: "On Site", color: "#0284c7", bg: "rgba(2,132,199,0.12)" },
  in_calibration: {
    label: "Calibration",
    color: "#7c3aed",
    bg: "rgba(124,58,237,0.12)",
  },
  maintenance: {
    label: "Workshop",
    color: "#b45309",
    bg: "rgba(180,83,9,0.12)",
  },
  hired_in: { label: "Hired In", color: "#0284c7", bg: "rgba(2,132,199,0.12)" },
  disposed: { label: "Disposed", color: "#52525b", bg: "rgba(82,82,91,0.08)" },
  archived: { label: "Archived", color: "#52525b", bg: "rgba(82,82,91,0.08)" },
  issued: { label: "Issued", color: "#15803d", bg: "rgba(21,128,61,0.1)" },
  superseded: {
    label: "Superseded",
    color: "#52525b",
    bg: "rgba(82,82,91,0.08)",
  },
  satisfactory: {
    label: "Satisfactory",
    color: "#15803d",
    bg: "rgba(21,128,61,0.1)",
  },
  unsatisfactory: {
    label: "Unsatisfactory",
    color: "#b91c1c",
    bg: "rgba(185,28,28,0.12)",
  },
  na: { label: "N/A", color: "#52525b", bg: "rgba(82,82,91,0.08)" },
  C1: { label: "C1 Danger", color: "#b91c1c", bg: "rgba(185,28,28,0.14)" },
  C2: { label: "C2 Urgent", color: "#c2410c", bg: "rgba(194,65,12,0.12)" },
  C3: { label: "C3 Improve", color: "#0284c7", bg: "rgba(2,132,199,0.12)" },
  FI: { label: "FI Inspect", color: "#b45309", bg: "rgba(180,83,9,0.12)" },
  low: { label: "Low Risk", color: "#15803d", bg: "rgba(21,128,61,0.1)" },
  medium: {
    label: "Medium Risk",
    color: "#b45309",
    bg: "rgba(180,83,9,0.12)",
  },
  high: { label: "High Risk", color: "#b91c1c", bg: "rgba(185,28,28,0.1)" },
};

interface BadgeProps {
  status: BadgeStatus;
  /** Override the displayed text while still using `status` to look up color/bg
   * (e.g. tagging a generic entity type like "job" with its own label). */
  label?: string;
  className?: string;
}

export function Badge({ status, label, className }: BadgeProps) {
  const config = statusConfig[status] ?? {
    label: status,
    color: "#52525b",
    bg: "rgba(82,82,91,0.08)",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center px-2 py-0.5 text-xs font-semibold uppercase",
        className,
      )}
      style={{
        color: config.color,
        backgroundColor: config.bg,
        fontFamily: "var(--font-heading)",
        letterSpacing: "0.05em",
        borderRadius: 0,
      }}
    >
      {label ?? config.label}
    </span>
  );
}
