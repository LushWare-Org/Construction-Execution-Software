import { describe, expect, it } from "vitest";
import { calculateCriticalPath, findLoop } from "./cpm.js";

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

  describe("relationship types", () => {
    const pair = [
      { id: "a", start: "2027-01-01", finish: "2027-01-01", durationDays: 5 },
      { id: "b", start: "2027-01-01", finish: "2027-01-01", durationDays: 3 }
    ];
    const run = (type: "FS" | "SS" | "FF" | "SF", lagDays = 0) =>
      Object.fromEntries(calculateCriticalPath(pair, [{ predecessorId: "a", successorId: "b", type, lagDays }]).activities.map((item) => [item.id, item]));

    it("start-to-start lets the successor start a lag after the predecessor starts", () => {
      expect(run("SS", 2).b.earlyStart).toBe("2027-01-03");
    });

    it("finish-to-finish holds the successor's finish until the predecessor finishes", () => {
      const result = run("FF");
      expect(result.b.earlyFinish).toBe("2027-01-05");
      expect(result.b.earlyStart).toBe("2027-01-03");
    });

    it("start-to-finish ties the successor's finish to the predecessor's start", () => {
      expect(run("SF", 4).b.earlyFinish).toBe("2027-01-04");
    });

    it("a negative lag (lead) overlaps finish-to-start work", () => {
      expect(run("FS", -2).b.earlyStart).toBe("2027-01-04");
    });

    it("computes float correctly through a start-to-start link", () => {
      const result = run("SS", 1);
      expect(result.a.critical).toBe(true);
      expect(result.b.totalFloat).toBe(1);
    });
  });

  it("counts durations and lags in working days only", () => {
    const result = calculateCriticalPath([
      { id: "a", start: "2027-01-04", finish: "2027-01-04", durationDays: 5 },
      { id: "b", start: "2027-01-04", finish: "2027-01-04", durationDays: 2 }
    ], [{ predecessorId: "a", successorId: "b", lagDays: 1 }], { workDays: [1, 2, 3, 4, 5] });
    const byId = Object.fromEntries(result.activities.map((item) => [item.id, item]));
    expect(byId.a.earlyFinish).toBe("2027-01-08");
    expect(byId.b.earlyStart).toBe("2027-01-12");
    expect(result.projectFinish).toBe("2027-01-13");
  });

  it("treats a zero-duration activity as a milestone", () => {
    const result = calculateCriticalPath([
      { id: "pour", start: "2027-01-04", finish: "2027-01-04", durationDays: 2 },
      { id: "handover", start: "2027-01-04", finish: "2027-01-04", durationDays: 0 }
    ], [{ predecessorId: "pour", successorId: "handover" }]);
    const handover = result.activities.find((item) => item.id === "handover")!;
    expect(handover.earlyStart).toBe("2027-01-06");
    expect(handover.earlyFinish).toBe("2027-01-06");
  });

  it("names the activities in a loop", () => {
    expect(findLoop(["a", "b", "c"], [
      { predecessorId: "a", successorId: "b" },
      { predecessorId: "b", successorId: "c" },
      { predecessorId: "c", successorId: "a" }
    ])).toEqual(["a", "b", "c", "a"]);
    expect(findLoop(["a", "b"], [{ predecessorId: "a", successorId: "b" }])).toBeNull();
  });
});
