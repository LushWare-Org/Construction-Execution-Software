import { describe, expect, it } from "vitest";
import { finishBlockers, startBlockers, type PredecessorState } from "./dependency-rules.js";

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
