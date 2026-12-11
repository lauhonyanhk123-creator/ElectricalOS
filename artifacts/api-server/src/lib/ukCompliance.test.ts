import { describe, expect, it } from "vitest";
import {
  computeCisDeductionAmount,
  getCisTaxMonth,
  getCisTaxMonthBounds,
  normalizeUkUtr,
  validateCertificateInstrument,
} from "./ukCompliance";

describe("normalizeUkUtr", () => {
  it("normalizes spaced 10-digit HMRC UTRs and rejects non-10-digit strings", () => {
    expect(normalizeUkUtr("12345 67890")).toBe("1234567890");
    expect(normalizeUkUtr(" 1111 2222 33 ")).toBe("1111222233");
    expect(normalizeUkUtr("123456789")).toBeNull();
    expect(normalizeUkUtr("1111 22222 33")).toBeNull();
    expect(normalizeUkUtr("123456789A")).toBeNull();
  });
});

describe("getCisTaxMonth & getCisTaxMonthBounds", () => {
  it("assigns the 5th to the ending tax month and the 6th to the next HMRC tax month", () => {
    expect(getCisTaxMonth("2026-05-05")).toEqual({
      taxMonth: "2026-05",
      periodStart: "2026-04-06",
      periodEnd: "2026-05-05",
    });
    expect(getCisTaxMonth("2026-05-06")).toEqual({
      taxMonth: "2026-06",
      periodStart: "2026-05-06",
      periodEnd: "2026-06-05",
    });
  });

  it("handles December-to-January year rollover cleanly", () => {
    expect(getCisTaxMonth("2026-12-06")).toEqual({
      taxMonth: "2027-01",
      periodStart: "2026-12-06",
      periodEnd: "2027-01-05",
    });
    expect(getCisTaxMonthBounds("2027-01")).toEqual({
      periodStart: "2026-12-06",
      periodEnd: "2027-01-05",
    });
  });
});

describe("validateCertificateInstrument", () => {
  it("rejects non-instrument assets, inactive statuses, and expired calibration", () => {
    expect(
      validateCertificateInstrument({
        name: "Ford Transit",
        category: "van",
        status: "available",
        calibrationDue: "2028-01-01",
      }),
    ).toContain("not a calibrated electrical test instrument");

    expect(
      validateCertificateInstrument({
        name: "Megger MFT1741+",
        category: "mft_tester",
        status: "calibration_due",
        calibrationDue: "2028-01-01",
      }),
    ).toContain('marked "calibration_due"');

    expect(
      validateCertificateInstrument(
        {
          name: "Megger MFT1741+",
          category: "mft_tester",
          status: "available",
          calibrationDue: "2026-03-01",
        },
        "2026-04-01",
      ),
    ).toContain("UKAS calibration expired on 2026-03-01");

    expect(
      validateCertificateInstrument(
        {
          name: "Megger MFT1741+",
          category: "mft_tester",
          status: "available",
          calibrationDue: "2026-06-01",
        },
        "2026-04-01",
      ),
    ).toBeNull();
  });
});

describe("computeCisDeductionAmount", () => {
  it("excludes materials and enforces 0% gross / 20% verified net / 30% unverified", () => {
    expect(
      computeCisDeductionAmount({
        subtotal: 1200,
        labourAmount: 1000,
        materialsAmount: 200,
        cisStatus: "verified_net",
        cisDeductionRate: 20,
      }),
    ).toBe(200);

    expect(
      computeCisDeductionAmount({
        subtotal: 1000,
        materialsAmount: 250,
        cisStatus: "unverified",
        cisDeductionRate: 0,
      }),
    ).toBe(225);

    expect(
      computeCisDeductionAmount({
        subtotal: 1000,
        labourAmount: 1000,
        cisStatus: "gross",
        cisDeductionRate: 20,
      }),
    ).toBe(0);
  });
});
