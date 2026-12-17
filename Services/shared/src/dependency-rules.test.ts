import { describe, expect, it } from "vitest";
import { finishBlockers, gapEnds, startBlockers, type PredecessorState } from "./dependency-rules.js";

const pred = (type: PredecessorState["type"], status: string, started = false): PredecessorState => ({ type, title: "Excavation", status, started });

describe("dependency rules", () => {
  it("blocks a start until finish-to-start predecessors are complete", () => {
    expect(startBlockers([pred("FS", "In progress", true)], [])).toHaveLength(1);
    expect(startBlockers([pred("FS", "Completed", true)], [])).toEqual([]);
    expect(startBlockers([pred("FS", "Cancelled")], [])).toEqual([]);
  });

  it("only needs start-to-start predecessors to have started", () => {
    expect(startBlockers([pred("SS", "Not started")], [])).toHaveLength(1);
    expect(startBlockers([pred("SS", "In progress", true)], [])).toEqual([]);
  });

  it("does not block a start for finish-to-finish or start-to-finish links", () => {
    expect(startBlockers([pred("FF", "Not started"), pred("SF", "Not started")], [])).toEqual([]);
  });

  it("blocks a start while hold points are open", () => {
    expect(startBlockers([], [{ type: "Inspection", description: "Rebar inspection" }])).toEqual(["Inspection not cleared: Rebar inspection"]);
  });

  it("blocks a finish until finish-to-finish predecessors finish and start-to-finish predecessors start", () => {
    expect(finishBlockers([pred("FF", "In progress", true)])).toHaveLength(1);
    expect(finishBlockers([pred("FF", "Completed", true)])).toEqual([]);
    expect(finishBlockers([pred("SF", "Not started")])).toHaveLength(1);
    expect(finishBlockers([pred("SF", "In progress", true)])).toEqual([]);
    expect(finishBlockers([pred("FS", "Not started")])).toEqual([]);
  });

  it("blocks a finish while finish hold points are open", () => {
    expect(finishBlockers([], [{ type: "Inspection", description: "Final inspection" }])).toEqual(["Inspection not cleared: Final inspection"]);
  });
});

describe("gap (lag) after a link", () => {
  const done = (type: PredecessorState["type"], lagDays: number, actualStart: string, actualFinish: string | null = null): PredecessorState =>
    ({ type, title: "Pour", status: actualFinish ? "Completed" : "In progress", started: true, lagDays, actualStart, actualFinish });

  it("counts a finish-to-start gap in working days after the predecessor finishes", () => {
    expect(gapEnds(done("FS", 2, "2027-01-01", "2027-01-04"))).toBe("2027-01-07");
    expect(startBlockers([done("FS", 2, "2027-01-01", "2027-01-04")], [], { on: "2027-01-06" })).toEqual(["Pour + 2 working day gap: not before 2027-01-07"]);
    expect(startBlockers([done("FS", 2, "2027-01-01", "2027-01-04")], [], { on: "2027-01-07" })).toEqual([]);
  });

  it("skips non-working days", () => {
    expect(gapEnds(done("FS", 1, "2027-01-04", "2027-01-08"), [1, 2, 3, 4, 5])).toBe("2027-01-12");
  });

  it("counts a start-to-start gap from the predecessor's actual start", () => {
    expect(gapEnds(done("SS", 2, "2027-01-04"))).toBe("2027-01-06");
    expect(startBlockers([done("SS", 2, "2027-01-04")], [], { on: "2027-01-05" })).toHaveLength(1);
  });

  it("applies finish-to-finish gaps to the finish", () => {
    expect(finishBlockers([done("FF", 1, "2027-01-01", "2027-01-04")], [], { on: "2027-01-04" })).toHaveLength(1);
    expect(finishBlockers([done("FF", 1, "2027-01-01", "2027-01-04")], [], { on: "2027-01-05" })).toEqual([]);
  });

  it("ignores zero and negative gaps, and cancelled predecessors", () => {
    expect(gapEnds(done("FS", 0, "2027-01-01", "2027-01-04"))).toBeNull();
    expect(gapEnds(done("FS", -2, "2027-01-01", "2027-01-04"))).toBeNull();
    expect(gapEnds({ ...done("FS", 3, "2027-01-01", "2027-01-04"), status: "Cancelled" })).toBeNull();
  });

  it("does not check gaps when no date is given", () => {
    expect(startBlockers([done("FS", 5, "2027-01-01", "2027-01-04")], [])).toEqual([]);
  });
});
