/**
 * Shared UK electrical contracting & HMRC CIS/VAT compliance helpers.
 */

export const TEST_INSTRUMENT_CATEGORIES = new Set([
  "mft_tester",
  "pat_tester",
  "loop_tester",
  "rcd_tester",
  "insulation_tester",
  "earth_tester",
  // Legacy / generic test equipment fallback
  "test_equipment",
]);

export const INACTIVE_EQUIPMENT_STATUSES = new Set([
  "disposed",
  "faulty",
  "calibration_due",
  "lost",
  "decommissioned",
]);

/** Normalize a UK 10-digit HMRC Unique Taxpayer Reference (UTR). */
export function normalizeUkUtr(raw: string): string | null {
  const digits = raw.replace(/\s+/g, "");
  if (!/^\d{10}$/.test(digits)) return null;
  return digits;
}

/**
 * Derive the HMRC CIS tax month key ("YYYY-MM") and inclusive period bounds
 * (6th of previous calendar month to 5th of tax month) from a payment date.
 *
 * Example:
 *  - Payment on 2026-05-05 -> tax month ending 2026-05-05 -> "2026-05" (2026-04-06..2026-05-05)
 *  - Payment on 2026-05-06 -> tax month ending 2026-06-05 -> "2026-06" (2026-05-06..2026-06-05)
 */
export function getCisTaxMonth(dateInput: Date | string): {
  taxMonth: string;
  periodStart: string;
  periodEnd: string;
} {
  const iso =
    dateInput instanceof Date
      ? dateInput.toISOString().slice(0, 10)
      : String(dateInput).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) {
    const fallback = new Date().toISOString().slice(0, 10);
    return getCisTaxMonth(fallback);
  }
  const year = Number(match[1]);
  const month = Number(match[2]); // 1..12
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    const fallback = new Date().toISOString().slice(0, 10);
    return getCisTaxMonth(fallback);
  }

  // Tax month ending on the 5th of `endMonth`:
  let endYear = year;
  let endMonth = month;
  if (day >= 6) {
    endMonth += 1;
    if (endMonth > 12) {
      endMonth = 1;
      endYear += 1;
    }
  }

  let startYear = endYear;
  let startMonth = endMonth - 1;
  if (startMonth < 1) {
    startMonth = 12;
    startYear -= 1;
  }

  const taxMonth = `${endYear}-${String(endMonth).padStart(2, "0")}`;
  const periodStart = `${startYear}-${String(startMonth).padStart(2, "0")}-06`;
  const periodEnd = `${taxMonth}-05`;
  return { taxMonth, periodStart, periodEnd };
}

/** Given "YYYY-MM", return inclusive 6th-to-5th period bounds. */
export function getCisTaxMonthBounds(taxMonth: string): {
  periodStart: string;
  periodEnd: string;
} {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(taxMonth)) {
    throw new Error(
      `Invalid CIS tax month "${taxMonth}" (expected YYYY-01..12)`,
    );
  }
  const [yStr, mStr] = taxMonth.split("-");
  const endYear = Number(yStr);
  const endMonth = Number(mStr);
  let startYear = endYear;
  let startMonth = endMonth - 1;
  if (startMonth < 1) {
    startMonth = 12;
    startYear -= 1;
  }
  return {
    periodStart: `${startYear}-${String(startMonth).padStart(2, "0")}-06`,
    periodEnd: `${taxMonth}-05`,
  };
}

/**
 * Validate whether an equipment register item may legally be cited on an issued
 * BS 7671 / BS 5266 / BS 5839 / PAT certificate.
 */
export function validateCertificateInstrument(
  equip: {
    name: string;
    category: string;
    status: string;
    calibrationDue: string | null;
  },
  inspectionDate?: string | null,
): string | null {
  if (INACTIVE_EQUIPMENT_STATUSES.has(equip.status)) {
    return `Test instrument "${equip.name}" is marked "${equip.status}" and cannot be used to issue a certificate.`;
  }
  if (!TEST_INSTRUMENT_CATEGORIES.has(equip.category)) {
    return `Equipment "${equip.name}" (${equip.category}) is not a calibrated electrical test instrument (select an MFT, PAT, loop, RCD, IR, or earth tester).`;
  }
  const refDate =
    inspectionDate && /^\d{4}-\d{2}-\d{2}$/.test(inspectionDate)
      ? inspectionDate
      : new Date().toISOString().slice(0, 10);
  if (!equip.calibrationDue) {
    return `Test instrument "${equip.name}" has no UKAS calibration due date recorded. Record a valid calibration date before issuing.`;
  }
  if (equip.calibrationDue < refDate) {
    return `Test instrument "${equip.name}" UKAS calibration expired on ${equip.calibrationDue} (prior to inspection date ${refDate}). Calibrate or select a valid instrument before issuing.`;
  }
  return null;
}

/**
 * Compute statutory CIS deduction using HMRC rules:
 *  - Gross status: 0%
 *  - Net / Verified Net: 20% (or configured rate)
 *  - Unverified / Unmatched: 30%
 * Deduction applies ONLY to labour (excluding materials & VAT).
 */
export function computeCisDeductionAmount(opts: {
  subtotal: number;
  labourAmount?: number | null;
  materialsAmount?: number | null;
  cisStatus: string;
  cisDeductionRate: number;
}): number {
  const {
    subtotal,
    labourAmount,
    materialsAmount,
    cisStatus,
    cisDeductionRate,
  } = opts;
  const rawBase =
    labourAmount != null
      ? Math.max(0, labourAmount)
      : materialsAmount != null
        ? Math.max(0, subtotal - materialsAmount)
        : Math.max(0, subtotal);
  const deductibleBase = Math.min(Math.max(0, subtotal), rawBase);

  let effectiveRate = cisDeductionRate;
  if (cisStatus === "gross") {
    effectiveRate = 0;
  } else if (cisStatus === "unverified" || cisStatus === "unmatched") {
    // HMRC mandates 30% for unverified/unmatched subcontractors regardless of local override.
    effectiveRate = 30;
  } else if (cisStatus === "net" || cisStatus === "verified_net") {
    effectiveRate = cisDeductionRate > 0 ? cisDeductionRate : 20;
  }
  return Math.round(deductibleBase * (effectiveRate / 100) * 100) / 100;
}
