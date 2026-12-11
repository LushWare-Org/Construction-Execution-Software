import { describe, expect, it } from "vitest";
import { formatNumberingPattern } from "./entity-routes.js";

describe("numbering patterns", () => {
  it("formats date and padded sequence tokens", () => {
    const date = new Date("2026-12-11T00:00:00.000Z");
    expect(formatNumberingPattern("WO-{YYYY}-{MM}-{DD}-{0000}", 42, date)).toBe("WO-2026-12-11-0042");
  });

  it("supports two-digit year tokens", () => {
    const date = new Date("2026-12-11T00:00:00.000Z");
    expect(formatNumberingPattern("PO-{YY}-{000}", 7, date)).toBe("PO-26-007");
  });
});
