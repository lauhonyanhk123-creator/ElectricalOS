import type { CISReturn, RateBookEntry } from "../../types";
import type { JobPLRow } from "./usePLData";
import type { CumulativeRevenuePoint } from "./useReportsData";

/**
 * Neutralizes CSV spreadsheet formula injection (OWASP CSV Injection) while
 * preserving signed negative numeric values like "-12.5".
 */
export function escapeCSVCell(v: string | number): string {
  const raw = String(v ?? "");
  const isSignedNumber = /^-?\d+(\.\d+)?$/.test(raw);
  const safe =
    !isSignedNumber && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return safe.includes(",") ||
    safe.includes('"') ||
    safe.includes("\n") ||
    safe.includes("\r")
    ? `"${safe.replace(/"/g, '""')}"`
    : safe;
}

/**
 * Triggers a browser download of `rows` as a CSV file. Split from the
 * `buildXCSV` functions below so those pure "what goes in the file" builders
 * stay testable without a DOM (jsdom), while this one thin wrapper is the
 * only thing that touches `document`/`URL` - see the `buildXCSV` unit tests
 * in csvExport.test.ts for why that split matters.
 */
export function downloadCSV(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
) {
  const csv = [headers, ...rows]
    .map((row) => row.map(escapeCSVCell).join(","))
    .join("\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export interface CSVSpec {
  filename: string;
  headers: string[];
  rows: (string | number)[][];
}

export function buildRevenueSummaryCSV(
  cumulativeData: CumulativeRevenuePoint[],
): CSVSpec {
  return {
    filename: "revenue-summary.csv",
    headers: ["Month", "Invoiced (£)", "Collected (£)", "Cumulative (£)"],
    rows: cumulativeData.map((d) => [
      d.month,
      d.invoiced.toFixed(2),
      d.collected.toFixed(2),
      d.cumulative.toFixed(2),
    ]),
  };
}

export function buildJobPLCSV(jobRows: JobPLRow[]): CSVSpec {
  return {
    filename: `job-pl-${new Date().toISOString().slice(0, 10)}.csv`,
    headers: [
      "Job Number",
      "Title",
      "Status",
      "Contract Value (£)",
      "Invoiced (£)",
      "Collected (£)",
      "Labour Cost (£)",
      "Materials Cost (£)",
      "Total Cost (£)",
      "Margin (%)",
    ],
    rows: jobRows.map((r) => [
      r.job.job_number ?? "",
      r.job.title,
      r.job.status,
      r.contractValue.toFixed(2),
      r.invoiced.toFixed(2),
      r.collected.toFixed(2),
      r.labour.toFixed(2),
      r.materials.toFixed(2),
      r.totalCost.toFixed(2),
      // marginOnInvoiced mirrors the original page's CSV export, which used
      // the same contract-value-based `margin` figure shown in the table -
      // fall back to 0 for a zero-contract-value job rather than emitting
      // a blank cell.
      (r.margin ?? 0).toFixed(1),
    ]),
  };
}

export function buildCIS300CSV(
  returns: CISReturn[],
  filename: string,
): CSVSpec {
  return {
    filename,
    headers: [
      "Tax Month",
      "Period Start",
      "Period End",
      "Subcontractor Name",
      "UTR Number",
      "Verification No",
      "Gross Payment (£)",
      "Materials (£)",
      "Deductible Labour (£)",
      "CIS Tax Deducted (£)",
      "Net Payment (£)",
      "Deduction Rate (%)",
      "HMRC Receipt Ref",
      "Submitted",
    ],
    rows: returns.map((r) => {
      const materials = r.materials_cost ?? 0;
      const labour = r.labour_gross ?? Math.max(0, r.gross_payment - materials);
      return [
        r.tax_month,
        r.period_start ?? "",
        r.period_end ?? "",
        r.subcontractor_name,
        r.utr ?? "",
        r.cis_verification_number ?? "",
        r.gross_payment.toFixed(2),
        materials.toFixed(2),
        labour.toFixed(2),
        r.deduction_amount.toFixed(2),
        r.net_payment.toFixed(2),
        r.deduction_rate,
        r.hmrc_receipt_ref ?? "",
        r.submitted ? "Yes" : "No",
      ];
    }),
  };
}

export function buildRateBookCSV(rateBook: RateBookEntry[]): CSVSpec {
  return {
    filename: `rate-book-${new Date().toISOString().slice(0, 10)}.csv`,
    headers: [
      "Category",
      "Description",
      "Unit",
      "Labour Rate (£)",
      "Material Rate (£)",
      "Equipment Rate (£)",
      "Total Rate (£)",
      "Notes",
    ],
    rows: rateBook.map((r) => [
      r.category,
      r.description,
      r.unit,
      r.labour_rate.toFixed(2),
      r.material_rate.toFixed(2),
      r.equipment_rate.toFixed(2),
      r.total_rate.toFixed(2),
      r.notes ?? "",
    ]),
  };
}
