import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type { RateBookEntry } from "../../types";
import { useRateBookData } from "./useRateBookData";

function makeRate(overrides: Partial<RateBookEntry> = {}): RateBookEntry {
  return {
    id: "rate_1",
    category: "Containment",
    description: "150mm cable tray",
    unit: "m",
    labour_rate: 10,
    material_rate: 5,
    equipment_rate: 2,
    total_rate: 17,
    notes: null,
    ...overrides,
  };
}

describe("useRateBookData", () => {
  it("includes 'all' plus every distinct category", () => {
    const rateBook = [
      makeRate({ id: "1", category: "Containment" }),
      makeRate({ id: "2", category: "Switchgear" }),
      makeRate({ id: "3", category: "Containment" }),
    ];
    const { result } = renderHook(() => useRateBookData(rateBook, "all"));

    expect(result.current.categories).toEqual([
      "all",
      "Containment",
      "Switchgear",
    ]);
  });

  it("filters rates to the selected category", () => {
    const rateBook = [
      makeRate({ id: "1", category: "Containment" }),
      makeRate({ id: "2", category: "Switchgear" }),
    ];
    const { result } = renderHook(() =>
      useRateBookData(rateBook, "Switchgear"),
    );

    expect(result.current.filteredRates).toHaveLength(1);
    expect(result.current.filteredRates[0].id).toBe("2");
  });

  it("computes each category group's average total rate", () => {
    const rateBook = [
      makeRate({ id: "1", category: "Containment", total_rate: 10 }),
      makeRate({ id: "2", category: "Containment", total_rate: 20 }),
    ];
    const { result } = renderHook(() => useRateBookData(rateBook, "all"));

    expect(result.current.categoryGroups).toEqual([
      expect.objectContaining({ category: "Containment", avgTotal: 15 }),
    ]);
  });
});
