import { describe, expect, it } from "vitest";
import { planMove, type MoveActivity, type MoveLink } from "./schedule-move.js";

const WEEKDAYS = [1, 2, 3, 4, 5];
const activity = (id: string, start: string, finish: string, durationDays: number, extra: Partial<MoveActivity> = {}): MoveActivity =>
  ({ id, start, finish, durationDays, status: "Not started", started: false, ...extra });
const fs = (predecessorId: string, successorId: string, lagDays = 0): MoveLink => ({ predecessorId, successorId, type: "FS", lagDays });
const chain = (overrides: Partial<Record<"a" | "b" | "c", Partial<MoveActivity>>> = {}) => [
  activity("a", "2027-01-04", "2027-01-06", 3, overrides.a),
  activity("b", "2027-01-07", "2027-01-08", 2, overrides.b),
  activity("c", "2027-01-11", "2027-01-11", 1, overrides.c)
];
const moves = (plan: ReturnType<typeof planMove>) => plan.changes.map((change) => [change.id, change.toStart, change.toFinish]);

describe("planMove", () => {
  it("pushes the work that follows when an activity moves later, skipping weekends", () => {
    const plan = planMove(chain(), [fs("a", "b"), fs("b", "c")], { id: "a", start: "2027-01-06", durationDays: 3 }, WEEKDAYS);
    expect(moves(plan)).toEqual([["a", "2027-01-06", "2027-01-08"], ["b", "2027-01-11", "2027-01-12"], ["c", "2027-01-13", "2027-01-13"]]);
    expect(plan.changes.map((change) => change.pushed)).toEqual([false, true, true]);
    expect([plan.finishBefore, plan.finishAfter]).toEqual(["2027-01-11", "2027-01-13"]);
  });

  it("only pushes as far as needed, so work with spare time stays put", () => {
    const plan = planMove(chain({ c: { start: "2027-01-20", finish: "2027-01-20" } }), [fs("a", "b"), fs("b", "c")], { id: "a", start: "2027-01-06", durationDays: 3 }, WEEKDAYS);
    expect(moves(plan)).toEqual([["a", "2027-01-06", "2027-01-08"], ["b", "2027-01-11", "2027-01-12"]]);
  });

  it("does not pull later work earlier when an activity moves earlier", () => {
    const plan = planMove(chain(), [fs("a", "b"), fs("b", "c")], { id: "a", start: "2027-01-01", durationDays: 3 }, WEEKDAYS);
    expect(moves(plan)).toEqual([["a", "2027-01-01", "2027-01-05"]]);
  });

  it("never moves started or finished work, and reports it instead", () => {
    const plan = planMove(chain({ b: { status: "In progress", started: true } }), [fs("a", "b"), fs("b", "c")], { id: "a", start: "2027-01-06", durationDays: 3 }, WEEKDAYS);
    expect(moves(plan)).toEqual([["a", "2027-01-06", "2027-01-08"]]);
    expect(plan.held).toEqual([{ id: "b", neededStart: "2027-01-11" }]);
  });

  it("warns when an activity is moved earlier than the work before it allows", () => {
    const plan = planMove(chain(), [fs("a", "b"), fs("b", "c")], { id: "b", start: "2027-01-05", durationDays: 2 }, WEEKDAYS);
    expect(plan.tooEarly).toEqual([{ predecessorId: "a", type: "FS" }]);
    expect(moves(plan)).toEqual([["b", "2027-01-05", "2027-01-06"]]);
  });

  it("respects start-to-start links with a waiting time in working days", () => {
    const plan = planMove(
      [activity("a", "2027-01-04", "2027-01-08", 5), activity("b", "2027-01-06", "2027-01-06", 1)],
      [{ predecessorId: "a", successorId: "b", type: "SS", lagDays: 2 }],
      { id: "a", start: "2027-01-07", durationDays: 5 }, WEEKDAYS);
    expect(moves(plan)).toEqual([["a", "2027-01-07", "2027-01-13"], ["b", "2027-01-11", "2027-01-11"]]);
  });

  it("pushes later work when an activity is made longer", () => {
    const plan = planMove(chain(), [fs("a", "b"), fs("b", "c")], { id: "a", start: "2027-01-04", durationDays: 5 }, WEEKDAYS);
    expect(moves(plan)).toEqual([["a", "2027-01-04", "2027-01-08"], ["b", "2027-01-11", "2027-01-12"], ["c", "2027-01-13", "2027-01-13"]]);
  });

  it("leaves activities outside the moved chain alone even if their dates are already inconsistent", () => {
    const plan = planMove(
      [...chain(), activity("x", "2027-01-04", "2027-01-08", 5), activity("y", "2027-01-05", "2027-01-05", 1)],
      [fs("a", "b"), fs("x", "y")],
      { id: "a", start: "2027-01-05", durationDays: 3 }, WEEKDAYS);
    expect(plan.changes.map((change) => change.id)).toEqual(["a", "b"]);
  });
});
