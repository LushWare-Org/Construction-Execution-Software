import { describe, expect, it } from "vitest";
import { calculateEac, calculateEquipmentCost, calculateLabourCost, selectEffectiveRate } from "./cost-calculations.js";

describe("cost calculations", () => {
  it("calculates regular and overtime labour cost", () => {
    expect(calculateLabourCost(8, 2, { regular: 25, overtime: 37.5 })).toBe(275);
  });

  it("calculates worked and idle equipment cost", () => {
    expect(calculateEquipmentCost(6, 2, { hourly: 80, idleHourly: 20 })).toBe(520);
  });

  it("selects the latest effective rate on or before the log date", () => {
    const rates = [
      { effectiveFrom: "2026-01-01", regular: 20 },
      { effectiveFrom: "2026-06-01", regular: 25 }
    ];
    expect(selectEffectiveRate(rates, "2026-07-15")?.regular).toBe(25);
    expect(selectEffectiveRate(rates, "2026-03-15")?.regular).toBe(20);
  });

  it("calculates EAC and protects against a zero CPI", () => {
    expect(calculateEac(60, 100, 40, 0.6666666667)).toBeCloseTo(150, 0);
    expect(calculateEac(60, 100, 40, 0)).toBe(60);
  });
});
