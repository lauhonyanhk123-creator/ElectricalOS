import { useState } from "react";
import { CheckCircle2, FileDown, FileText, Printer } from "lucide-react";
import { Btn } from "../../components/ui/Btn";
import { Field, Input, Modal } from "../../components/ui/Modal";
import { Panel } from "../../components/ui/Panel";
import { StatCard } from "../../components/ui/StatCard";
import {
  formatCurrencyFull as formatCurrency,
  formatDate,
} from "../../lib/utils";
import { GREEN } from "./types";
import type { CISMonthGroup, ReportsCISData } from "./useCISData";

/**
 * Purely presentational except local PDS/submission modals.
 */
export function CISTab({
  data,
  onExportMonth,
  onSubmitMonth,
  submittingMonth,
}: {
  data: ReportsCISData;
  onExportMonth: (month: string) => void;
  onSubmitMonth?: (
    month: string,
    hmrcReceiptRef?: string,
  ) => Promise<void> | void;
  submittingMonth?: string | null;
}) {
  const { cisPending, cisTotalDeductions, cisPendingDeductions, monthGroups } =
    data;
  const [submitModalGroup, setSubmitModalGroup] =
    useState<CISMonthGroup | null>(null);
  const [receiptRef, setReceiptRef] = useState("");
  const [pdsGroup, setPdsGroup] = useState<CISMonthGroup | null>(null);

  async function confirmSubmit() {
    if (!submitModalGroup || !onSubmitMonth) return;
    try {
      await onSubmitMonth(
        submitModalGroup.month,
        receiptRef.trim() || undefined,
      );
      setReceiptRef("");
      setSubmitModalGroup(null);
    } catch {
      // Keep modal open so the user can see the error toast and retry.
    }
  }

  return (
    <div className="space-y-6">
      <div
        className="flex items-start gap-3 p-4 "
        style={{
          backgroundColor: "var(--accent-bg)",
          border: "1px solid rgba(27,94,120,0.2)",
        }}
      >
        <div className="flex-1">
          <p
            className="text-sm font-semibold mb-1"
            style={{ color: "var(--accent)" }}
          >
            Construction Industry Scheme (CIS)
          </p>
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--ink-2)" }}
          >
            HMRC tax months run 6th to 5th (inclusive). Monthly CIS300 returns
            must be filed by the 19th of the following month. Deductions are
            calculated on labour only (excluding VAT and materials) at 0% gross,
            20% verified net, or 30% unverified/unmatched.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          label="Deductions Filed"
          value={formatCurrency(cisTotalDeductions)}
        />
        <StatCard label="Pending Submission" value={cisPending.length} />
        <StatCard
          danger={cisPending.length > 0}
          label="Pending Deductions"
          value={formatCurrency(cisPendingDeductions)}
        />
      </div>

      <div className="space-y-6">
        {monthGroups.length === 0 && (
          <Panel title="CIS300 Returns">
            <p
              className="text-sm py-6 text-center"
              style={{ color: "var(--muted)" }}
            >
              No paid subcontractor CIS invoices recorded yet. Mark a
              subcontractor invoice as paid on the Invoices page to generate its
              6th–5th CIS300 return row.
            </p>
          </Panel>
        )}

        {monthGroups.map((group) => {
          const {
            month,
            monthLabel,
            periodStart,
            periodEnd,
            hmrcReceiptRef,
            returns,
            submitted,
          } = group;
          const periodCaption =
            periodStart && periodEnd
              ? ` (${formatDate(periodStart)} – ${formatDate(periodEnd)})`
              : "";
          return (
            <Panel
              key={month}
              noPad
              title={`Tax Month ending 5th ${monthLabel}${periodCaption}`}
              actions={
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    onClick={() => setPdsGroup(group)}
                    className="flex items-center gap-1.5 text-xs px-2.5 py-1 transition-colors hover:bg-[var(--surface-3)]"
                    style={{
                      color: "var(--ink-2)",
                      border: "1px solid var(--border)",
                    }}
                    title="View Payment & Deduction Statements (PDS)"
                  >
                    <FileText strokeWidth={1.5} className="w-3.5 h-3.5" /> PDS
                  </button>
                  <button
                    onClick={() => onExportMonth(month)}
                    className="flex items-center gap-1.5 text-xs px-2.5 py-1 transition-colors hover:bg-[var(--surface-3)]"
                    style={{
                      color: "var(--accent)",
                      border: "1px solid var(--border)",
                    }}
                    title="Download CIS300 CSV for HMRC submission"
                  >
                    <FileDown strokeWidth={1.5} className="w-3.5 h-3.5" />{" "}
                    CIS300
                  </button>
                  {submitted ? (
                    <span
                      className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 "
                      style={{
                        backgroundColor: "rgba(42,110,69,0.1)",
                        color: GREEN,
                      }}
                    >
                      Submitted{hmrcReceiptRef ? ` · ${hmrcReceiptRef}` : ""}
                    </span>
                  ) : (
                    onSubmitMonth && (
                      <button
                        type="button"
                        disabled={submittingMonth === month}
                        onClick={() => {
                          setReceiptRef("");
                          setSubmitModalGroup(group);
                        }}
                        className="flex items-center gap-1.5 text-xs px-2.5 py-1 transition-colors hover:opacity-90 disabled:opacity-50"
                        style={{
                          backgroundColor: "var(--accent)",
                          color: "#ffffff",
                        }}
                      >
                        <CheckCircle2
                          strokeWidth={1.5}
                          className="w-3.5 h-3.5"
                        />
                        Mark Submitted
                      </button>
                    )
                  )}
                </div>
              }
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr
                      style={{
                        borderBottom: "1px solid var(--border)",
                        backgroundColor: "var(--surface)",
                      }}
                    >
                      <th
                        className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest"
                        style={{ color: "var(--muted)" }}
                      >
                        Subcontractor
                      </th>
                      <th
                        className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest"
                        style={{ color: "var(--muted)" }}
                      >
                        UTR / Verification
                      </th>
                      <th
                        className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest text-right"
                        style={{ color: "var(--muted)" }}
                      >
                        Rate
                      </th>
                      <th
                        className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest text-right"
                        style={{ color: "var(--muted)" }}
                      >
                        Gross
                      </th>
                      <th
                        className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest text-right"
                        style={{ color: "var(--muted)" }}
                      >
                        Materials
                      </th>
                      <th
                        className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest text-right"
                        style={{ color: "var(--muted)" }}
                      >
                        Deduction
                      </th>
                      <th
                        className="py-2.5 px-4 text-[10px] font-bold uppercase tracking-widest text-right"
                        style={{ color: "var(--muted)" }}
                      >
                        Net
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {returns.map((r, i) => (
                      <tr
                        key={r.id}
                        className="transition-colors hover:bg-[var(--surface-2)] group"
                        style={{
                          borderBottom:
                            i < returns.length - 1
                              ? "1px solid var(--surface-3)"
                              : "none",
                        }}
                      >
                        <td
                          className="py-3 px-4 text-sm font-medium"
                          style={{ color: "var(--ink)" }}
                        >
                          {r.subcontractor_name}
                        </td>
                        <td
                          className="py-3 px-4 text-xs font-mono tnum"
                          style={{ color: "var(--muted)" }}
                        >
                          <div>{r.utr || "—"}</div>
                          {r.cis_verification_number && (
                            <div className="text-[11px]">
                              Ref: {r.cis_verification_number}
                            </div>
                          )}
                        </td>
                        <td
                          className="py-3 px-4 text-sm font-mono tnum text-right"
                          style={{ color: "var(--muted)" }}
                        >
                          {r.deduction_rate}%
                        </td>
                        <td
                          className="py-3 px-4 text-sm font-mono tnum text-right"
                          style={{ color: "var(--ink)" }}
                        >
                          {formatCurrency(r.gross_payment)}
                        </td>
                        <td
                          className="py-3 px-4 text-sm font-mono tnum text-right"
                          style={{ color: "var(--muted)" }}
                        >
                          {formatCurrency(r.materials_cost ?? 0)}
                        </td>
                        <td
                          className="py-3 px-4 text-sm font-mono tnum text-right"
                          style={{ color: "var(--danger)" }}
                        >
                          -{formatCurrency(r.deduction_amount)}
                        </td>
                        <td
                          className="py-3 px-4 text-sm font-mono tnum font-bold text-right"
                          style={{ color: "var(--ink)" }}
                        >
                          {formatCurrency(r.net_payment)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr
                      style={{
                        borderTop: "1px solid var(--border)",
                        backgroundColor: "var(--surface)",
                      }}
                    >
                      <td
                        colSpan={3}
                        className="py-3 px-4 text-xs font-bold uppercase tracking-widest text-right"
                        style={{ color: "var(--muted)" }}
                      >
                        Total
                      </td>
                      <td
                        className="py-3 px-4 text-sm font-mono tnum font-bold text-right"
                        style={{ color: "var(--ink)" }}
                      >
                        {formatCurrency(
                          returns.reduce((s, r) => s + r.gross_payment, 0),
                        )}
                      </td>
                      <td
                        className="py-3 px-4 text-sm font-mono tnum font-bold text-right"
                        style={{ color: "var(--muted)" }}
                      >
                        {formatCurrency(
                          returns.reduce(
                            (s, r) => s + (r.materials_cost ?? 0),
                            0,
                          ),
                        )}
                      </td>
                      <td
                        className="py-3 px-4 text-sm font-mono tnum font-bold text-right"
                        style={{ color: "var(--danger)" }}
                      >
                        -
                        {formatCurrency(
                          returns.reduce((s, r) => s + r.deduction_amount, 0),
                        )}
                      </td>
                      <td
                        className="py-3 px-4 text-sm font-mono tnum font-bold text-right"
                        style={{ color: "var(--ink)" }}
                      >
                        {formatCurrency(
                          returns.reduce((s, r) => s + r.net_payment, 0),
                        )}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Panel>
          );
        })}
      </div>

      <Modal
        open={!!submitModalGroup}
        onClose={() => setSubmitModalGroup(null)}
        title={`Confirm CIS300 Filing — ${submitModalGroup?.monthLabel ?? ""}`}
      >
        <div className="space-y-4">
          <p className="text-sm" style={{ color: "var(--ink-2)" }}>
            Record this tax month ({submitModalGroup?.month}) as submitted to
            HMRC. All subcontractor deduction rows for this period will be
            marked as filed.
          </p>
          <Field
            label="HMRC Submission Receipt / Reference (optional)"
            hint="e.g. Gateway IRmark or HMRC confirmation reference"
          >
            <Input
              value={receiptRef}
              onChange={(e) => setReceiptRef(e.target.value)}
              placeholder="HMRC-CIS300-..."
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="outline" onClick={() => setSubmitModalGroup(null)}>
              Cancel
            </Btn>
            <Btn
              loading={submittingMonth === submitModalGroup?.month}
              onClick={confirmSubmit}
            >
              Confirm Submitted
            </Btn>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!pdsGroup}
        onClose={() => setPdsGroup(null)}
        title={`CIS Payment & Deduction Statements — ${pdsGroup?.monthLabel ?? ""}`}
        wide
      >
        {pdsGroup && (
          <div className="space-y-4">
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Statutory CIS PDS summary for tax month {pdsGroup.month}
              {pdsGroup.periodStart && pdsGroup.periodEnd
                ? ` (${formatDate(pdsGroup.periodStart)} – ${formatDate(pdsGroup.periodEnd)})`
                : ""}
              . Issue to subcontractors within 14 days of tax month end.
            </p>
            <div className="space-y-3">
              {pdsGroup.returns.map((r) => (
                <div
                  key={r.id}
                  className="p-3.5 text-sm space-y-1.5"
                  style={{
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--surface-2)",
                  }}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span style={{ color: "var(--ink)" }}>
                      {r.subcontractor_name}
                    </span>
                    <span
                      className="font-mono text-xs"
                      style={{ color: "var(--muted)" }}
                    >
                      UTR: {r.utr || "Missing"}
                      {r.cis_verification_number
                        ? ` · Ver: ${r.cis_verification_number}`
                        : ""}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-xs font-mono tnum pt-1">
                    <div>
                      <span className="block" style={{ color: "var(--muted)" }}>
                        Gross
                      </span>
                      {formatCurrency(r.gross_payment)}
                    </div>
                    <div>
                      <span className="block" style={{ color: "var(--muted)" }}>
                        Materials
                      </span>
                      {formatCurrency(r.materials_cost ?? 0)}
                    </div>
                    <div>
                      <span className="block" style={{ color: "var(--muted)" }}>
                        CIS ({r.deduction_rate}%)
                      </span>
                      <span style={{ color: "var(--danger)" }}>
                        -{formatCurrency(r.deduction_amount)}
                      </span>
                    </div>
                    <div>
                      <span className="block" style={{ color: "var(--muted)" }}>
                        Net Paid
                      </span>
                      <strong>{formatCurrency(r.net_payment)}</strong>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Btn
                variant="outline"
                onClick={() => onExportMonth(pdsGroup.month)}
              >
                <FileDown className="w-3.5 h-3.5" /> Export CIS300 CSV
              </Btn>
              <Btn variant="outline" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" /> Print
              </Btn>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
