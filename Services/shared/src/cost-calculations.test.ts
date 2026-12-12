import { describe, expect, it } from "vitest";
import { calculateEac, calculateEarnedValue, calculateEquipmentCost, calculateLabourCost, plannedPercent, selectEffectiveRate } from "./cost-calculations.js";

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

  it("spreads planned value evenly between start and finish", () => {
    expect(plannedPercent("2027-01-01", "2027-01-10", "2026-12-31")).toBe(0);
    expect(plannedPercent("2027-01-01", "2027-01-10", "2027-01-05")).toBeCloseTo(0.5);
    expect(plannedPercent("2027-01-01", "2027-01-10", "2027-02-01")).toBe(1);
    expect(plannedPercent(null, "2027-01-10", "2027-01-05")).toBe(0);
  });

  it("calculates earned value, indices and forecast", () => {
    const result = calculateEarnedValue([
      { budget: 1000, percentComplete: 0.5, plannedPercent: 1 },
      { budget: 1000, percentComplete: 0.3, plannedPercent: 0.2 }
    ], 1000);
    expect(result.bac).toBe(2000);
    expect(result.pv).toBe(1200);
    expect(result.ev).toBe(800);
    expect(result.cv).toBe(-200);
    expect(result.cpi).toBeCloseTo(0.8);
    expect(result.spi).toBeCloseTo(0.6667, 3);
    expect(result.eac).toBeCloseTo(2500);
    expect(result.vac).toBeCloseTo(-500);
  });

  it("caps progress at 100% and avoids dividing by zero", () => {
    const result = calculateEarnedValue([{ budget: 500, percentComplete: 1.4, plannedPercent: 0 }], 0);
    expect(result.ev).toBe(500);
    expect(result.cpi).toBeNull();
    expect(result.spi).toBeNull();
    expect(result.eac).toBe(500);
  });
});
