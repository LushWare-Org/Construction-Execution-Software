import { describe, expect, it } from "vitest";
import { compareToBaseline } from "./schedule-baseline.js";

const saved = [
  { activityId: "a", start: "2027-01-04", finish: "2027-01-08" },
  { activityId: "b", start: "2027-01-11", finish: "2027-01-15" },
  { activityId: "c", start: "2027-01-18", finish: "2027-01-22" },
  { activityId: "gone", start: "2027-01-04", finish: "2027-01-05" }
];

describe("compareToBaseline", () => {
  it("measures how many days each activity moved against the saved plan", () => {
    const { lines } = compareToBaseline([
      { id: "a", start: "2027-01-04", finish: "2027-01-08", status: "Completed" },
      { id: "b", start: "2027-01-13", finish: "2027-01-19", status: "In progress" },
      { id: "c", start: "2027-01-15", finish: "2027-01-20", status: "Not started" }
    ], saved);
    expect(lines.map((line) => [line.id, line.startSlip, line.finishSlip])).toEqual([["a", 0, 0], ["b", 2, 4], ["c", -3, -2]]);
  });

  it("summarises the project finish slip and counts late, early, added and removed work", () => {
    const { summary } = compareToBaseline([
      { id: "a", start: "2027-01-04", finish: "2027-01-08", status: "Completed" },
      { id: "b", start: "2027-01-13", finish: "2027-01-19", status: "In progress" },
      { id: "c", start: "2027-01-25", finish: "2027-01-29", status: "Not started" },
      { id: "new", start: "2027-02-01", finish: "2027-02-03", status: "Not started" }
    ], saved);
    expect(summary).toEqual({ plannedFinish: "2027-01-22", forecastFinish: "2027-02-03", finishSlip: 12, late: 2, early: 0, onPlan: 1, added: 1, removed: 1 });
  });

  it("leaves cancelled work out of the forecast finish and the late count", () => {
    const { lines, summary } = compareToBaseline([
      { id: "a", start: "2027-01-04", finish: "2027-01-08", status: "Completed" },
      { id: "b", start: "2027-01-11", finish: "2027-01-15", status: "Completed" },
      { id: "c", start: "2027-03-01", finish: "2027-03-05", status: "Cancelled" }
    ], saved);
    expect(lines.find((line) => line.id === "c")?.finishSlip).toBe(42);
    expect(summary).toMatchObject({ forecastFinish: "2027-01-15", finishSlip: -7, late: 0, onPlan: 2, removed: 2 });
  });

  it("marks activities added after the baseline as having no saved dates", () => {
    const { lines } = compareToBaseline([{ id: "new", start: "2027-02-01", finish: "2027-02-03", status: "Not started" }], saved);
    expect(lines[0]).toEqual({ id: "new", baselineStart: null, baselineFinish: null, startSlip: null, finishSlip: null });
  });
});
