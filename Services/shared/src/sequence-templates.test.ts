import { describe, expect, it } from "vitest";
import { planSequence, type SequenceStep } from "./sequence-templates.js";

const MON_FRI = [1, 2, 3, 4, 5];
const steps: SequenceStep[] = [
  { title: "Rebar", duration_days: 2, link_type: "FS", lag_days: 0 },
  { title: "Formwork", duration_days: 1, link_type: "FS", lag_days: 0, hold: "Rebar inspection" },
  { title: "Pour", duration_days: 1, link_type: "FS", lag_days: 0 },
  { title: "Strip", duration_days: 1, link_type: "FS", lag_days: 7 }
];

describe("planSequence", () => {
  it("creates every step in an empty package and dates them one after another", () => {
    const plan = planSequence(steps, [], [], { start: "2027-01-04", workDays: MON_FRI });
    expect(plan.create).toBe(4);
    expect(plan.new_links).toBe(3);
    expect(plan.steps.map((step) => [step.start, step.finish])).toEqual([
      ["2027-01-04", "2027-01-05"],
      ["2027-01-06", "2027-01-06"],
      ["2027-01-07", "2027-01-07"],
      ["2027-01-19", "2027-01-19"]
    ]);
    expect(plan.steps[1].hold).toBe("Rebar inspection");
  });

  it("moves a start date that falls on a non-working day", () => {
    const plan = planSequence(steps.slice(0, 1), [], [], { start: "2027-01-02", workDays: MON_FRI });
    expect(plan.steps[0].start).toBe("2027-01-04");
  });

  it("starts a start-to-start step from the previous start plus the gap", () => {
    const plan = planSequence([
      { title: "Excavate", duration_days: 5, link_type: "FS", lag_days: 0 },
      { title: "Blinding", duration_days: 2, link_type: "SS", lag_days: 2 }
    ], [], [], { start: "2027-01-04", workDays: MON_FRI });
    expect(plan.steps[1].start).toBe("2027-01-06");
  });

  it("reuses existing activities by name (ignoring case and spaces) and keeps their dates", () => {
    const plan = planSequence(steps, [
      { id: "a", title: "  rebar ", start: "2027-02-01", finish: "2027-02-03", status: "Completed" },
      { id: "b", title: "Pour", start: "2027-03-01", finish: "2027-03-01", status: "Not started" }
    ], [], { start: "2027-01-04", workDays: MON_FRI });
    expect(plan.reuse).toBe(2);
    expect(plan.steps[0]).toMatchObject({ existing_id: "a", start: "2027-02-01" });
    expect(plan.steps[1]).toMatchObject({ existing_id: null, start: "2027-02-04" });
    expect(plan.steps[2]).toMatchObject({ existing_id: "b", start: "2027-03-01" });
  });

  it("does not reuse cancelled activities", () => {
    const plan = planSequence(steps.slice(0, 1), [{ id: "a", title: "Rebar", start: "2027-01-04", finish: "2027-01-05", status: "Cancelled" }], [], { start: "2027-01-04", workDays: MON_FRI });
    expect(plan.create).toBe(1);
  });

  it("marks links that already exist in either direction", () => {
    const plan = planSequence(steps.slice(0, 2), [
      { id: "a", title: "Rebar", start: "2027-01-04", finish: "2027-01-05", status: "Not started" },
      { id: "b", title: "Formwork", start: "2027-01-06", finish: "2027-01-06", status: "Not started" }
    ], [{ predecessor_id: "a", successor_id: "b" }], { start: "2027-01-04", workDays: MON_FRI });
    expect(plan.links).toEqual([expect.objectContaining({ from: 0, to: 1, status: "exists" })]);
    expect(plan.new_links).toBe(0);
  });

  it("skips a link that would make a loop through other work", () => {
    const plan = planSequence(steps.slice(0, 2), [
      { id: "a", title: "Rebar", start: "2027-01-04", finish: "2027-01-05", status: "Not started" },
      { id: "b", title: "Formwork", start: "2027-01-06", finish: "2027-01-06", status: "Not started" }
    ], [{ predecessor_id: "b", successor_id: "x" }, { predecessor_id: "x", successor_id: "a" }], { start: "2027-01-04", workDays: MON_FRI });
    expect(plan.links[0].status).toBe("loop");
  });
});
