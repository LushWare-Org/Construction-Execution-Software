import { describe, expect, it } from "vitest";
import { calculateCriticalPath } from "./cpm.js";

describe("critical path", () => {
  const activities = [
    { id: "dig", start: "2027-01-01", finish: "2027-01-05" },
    { id: "pour", start: "2027-01-01", finish: "2027-01-03" },
    { id: "rebar", start: "2027-01-01", finish: "2027-01-02" },
    { id: "cure", start: "2027-01-01", finish: "2027-01-07" }
  ];

  it("pushes successors after predecessors and finds the critical chain", () => {
    const result = calculateCriticalPath(activities, [
      { predecessorId: "dig", successorId: "pour" },
      { predecessorId: "rebar", successorId: "pour" },
      { predecessorId: "pour", successorId: "cure" }
    ]);
    const byId = Object.fromEntries(result.activities.map((item) => [item.id, item]));
    expect(byId.pour.earlyStart).toBe("2027-01-06");
    expect(byId.pour.earlyFinish).toBe("2027-01-08");
    expect(byId.cure.earlyFinish).toBe("2027-01-15");
    expect(result.projectFinish).toBe("2027-01-15");
    expect(byId.dig.critical && byId.pour.critical && byId.cure.critical).toBe(true);
    expect(byId.rebar.critical).toBe(false);
    expect(byId.rebar.totalFloat).toBe(3);
  });

  it("applies lag between activities", () => {
    const result = calculateCriticalPath(activities.slice(0, 2), [{ predecessorId: "dig", successorId: "pour", lagDays: 2 }]);
    expect(result.activities.find((item) => item.id === "pour")?.earlyStart).toBe("2027-01-08");
  });

  it("rejects loops", () => {
    expect(() => calculateCriticalPath(activities.slice(0, 2), [
      { predecessorId: "dig", successorId: "pour" },
      { predecessorId: "pour", successorId: "dig" }
    ])).toThrow("loop");
  });

  it("handles an empty schedule", () => {
    expect(calculateCriticalPath([], [])).toEqual({ activities: [], projectFinish: null });
  });
});
