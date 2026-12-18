import { describe, expect, it } from "vitest";
import { rollupWbsProgress, type ProgressActivity, type ProgressNode } from "./wbs-progress.js";

const nodes: ProgressNode[] = [
  { id: "phase", parentId: null, storedStatus: "Not started" },
  { id: "excavation", parentId: "phase", storedStatus: "Not started", budget: 40_000, manualWeight: 40 },
  { id: "foundations", parentId: "phase", storedStatus: "Not started", budget: 60_000, manualWeight: 60 }
];
const activity = (id: string, nodeId: string, percent: number, durationDays: number, status = "In progress"): ProgressActivity =>
  ({ id, nodeId, percent, durationDays, status, started: status !== "Not started" });

describe("rollupWbsProgress", () => {
  const activities = [activity("a1", "excavation", 19, 10), activity("a2", "foundations", 47, 10)];

  it("weights packages by approved budget", () => {
    const phase = rollupWbsProgress(nodes, activities, "budget").get("phase")!;
    expect(phase.progress).toBe(35.8);
    expect(phase.basis).toBe("budget");
    expect(phase.contributors.map((item) => item.share)).toEqual([40, 60]);
  });

  it("weights packages by configured weights", () => {
    expect(rollupWbsProgress(nodes, activities, "manual").get("phase")!.progress).toBe(35.8);
  });

  it("falls back to planned duration when a package has no weight", () => {
    const withoutBudget = nodes.map((node) => node.id === "foundations" ? { ...node, budget: 0 } : node);
    const phase = rollupWbsProgress(withoutBudget, [activity("a1", "excavation", 20, 30), activity("a2", "foundations", 60, 10)], "budget").get("phase")!;
    expect(phase.basis).toBe("duration");
    expect(phase.progress).toBe(30);
  });

  it("derives status from the work", () => {
    const result = rollupWbsProgress(nodes, [activity("a1", "excavation", 100, 5, "Completed"), activity("a2", "foundations", 0, 5, "Not started")]);
    expect(result.get("excavation")!.status).toBe("Completed");
    expect(result.get("foundations")!.status).toBe("Not started");
    expect(result.get("phase")!.status).toBe("In progress");
  });

  it("keeps a package in progress while hold points are open", () => {
    const held = nodes.map((node) => node.id === "excavation" ? { ...node, openHoldPoints: 1 } : node);
    expect(rollupWbsProgress(held, [activity("a1", "excavation", 100, 5, "Completed")]).get("excavation")!.status).toBe("In progress");
  });

  it("respects On hold and Cancelled", () => {
    const paused = nodes.map((node) => node.id === "foundations" ? { ...node, storedStatus: "On hold" } : node);
    expect(rollupWbsProgress(paused, activities).get("foundations")!.status).toBe("On hold");
  });

  it("counts each activity once and skips cancelled ones", () => {
    const result = rollupWbsProgress(nodes, [...activities, activity("a3", "foundations", 100, 2, "Completed"), activity("a4", "foundations", 0, 2, "Cancelled")]);
    expect(result.get("phase")).toMatchObject({ activities: 3, completed: 1, open: 2 });
    expect(result.get("foundations")).toMatchObject({ activities: 2 });
  });
});
