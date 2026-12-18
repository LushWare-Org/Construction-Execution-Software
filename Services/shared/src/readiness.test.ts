import { describe, expect, it } from "vitest";
import { activityReadiness, recentlyUnblocked, sequenceOrder, type ReadinessLink } from "./readiness.js";

const link = (predecessor_id: string, successor_id: string, predecessor_status: string, extra: Partial<ReadinessLink> = {}): ReadinessLink =>
  ({ predecessor_id, successor_id, predecessor_title: predecessor_id, predecessor_status, ...extra });
const today = "2027-01-06";

describe("recently unblocked", () => {
  const ready = (...ids: string[]) => new Map(ids.map((id) => [id, { readiness: "Ready to start" as const }]));
  const options = { since: "2026-12-31", today, workDays: [1, 2, 3, 4, 5] };

  it("reports the last thing a ready activity was waiting for", () => {
    const result = recentlyUnblocked(ready("b"), [
      link("a", "b", "Completed", { predecessor_actual_start: "2026-12-20", predecessor_actual_finish: "2027-01-04" }),
      link("c", "b", "Completed", { predecessor_actual_start: "2026-12-20", predecessor_actual_finish: "2026-12-28" })
    ], [{ activity_id: "b", on: "2027-01-05", text: "Inspection cleared: rebar" }], options);
    expect(result.get("b")).toEqual({ on: "2027-01-05", because: "Inspection cleared: rebar" });
  });

  it("uses the end of the waiting time and the start for start-to-start links", () => {
    const result = recentlyUnblocked(ready("b", "d"), [
      link("a", "b", "Completed", { predecessor_actual_start: "2026-12-28", predecessor_actual_finish: "2026-12-30", lag_days: 2 }),
      link("c", "d", "In progress", { link_type: "SS", predecessor_started: true, predecessor_actual_start: "2027-01-04" })
    ], [], options);
    expect(result.get("b")).toEqual({ on: "2027-01-04", because: "Waiting time after a ended" });
    expect(result.get("d")).toEqual({ on: "2027-01-04", because: "c started" });
  });

  it("ignores old events, future events, activities that are not ready and finish-only links", () => {
    const result = recentlyUnblocked(new Map([["b", { readiness: "Ready to start" as const }], ["e", { readiness: "Waiting for material" as const }], ["f", { readiness: "Ready to start" as const }]]), [
      link("a", "b", "Completed", { predecessor_actual_finish: "2026-12-01" }),
      link("a", "e", "Completed", { predecessor_actual_finish: "2027-01-05" }),
      link("a", "f", "Completed", { link_type: "FF", predecessor_actual_finish: "2027-01-05" })
    ], [{ activity_id: "b", on: "2027-01-09", text: "future" }], options);
    expect([...result.keys()]).toEqual([]);
  });
});

describe("activity readiness", () => {
  it("reports settled states without blockers", () => {
    const result = activityReadiness([
      { id: "a", status: "Completed" }, { id: "b", status: "Cancelled" }, { id: "c", status: "On hold" }, { id: "d", status: "In progress" }
    ], [link("x", "a", "Not started")], [], { today });
    expect([...result.values()].map((row) => row.readiness)).toEqual(["Done", "Cancelled", "On hold", "In execution"]);
    expect(result.get("a")!.blockers).toEqual([]);
  });

  it("waits for an unfinished predecessor before an open approval", () => {
    const result = activityReadiness([{ id: "b", status: "Not started" }], [link("a", "b", "In progress")], [{ activity_id: "b", type: "Inspection", description: "Rebar" }], { today });
    expect(result.get("b")!.readiness).toBe("Waiting for predecessor");
    expect(result.get("b")!.blockers.map((row) => row.kind)).toEqual(["predecessor", "approval"]);
  });

  it("waits for approval once predecessors are done, ignoring finish-only holds", () => {
    const holds = [{ activity_id: "b", type: "Inspection", description: "Rebar" }, { activity_id: "b", type: "Inspection", description: "Final", required_for: "finish" }];
    const result = activityReadiness([{ id: "b", status: "Not started" }], [link("a", "b", "Completed")], holds, { today });
    expect(result.get("b")!.readiness).toBe("Waiting for approval");
    expect(result.get("b")!.waiting_on).toEqual(["Inspection not cleared: Rebar"]);
  });

  it("waits out a gap and says when it ends", () => {
    const gap = link("a", "b", "Completed", { lag_days: 2, predecessor_actual_start: "2027-01-01", predecessor_actual_finish: new Date("2027-01-04T00:00:00Z") });
    const result = activityReadiness([{ id: "b", status: "Not started" }], [gap], [], { today });
    expect(result.get("b")).toMatchObject({ readiness: "Waiting for predecessor", ready_from: "2027-01-07" });
    expect(activityReadiness([{ id: "b", status: "Not started" }], [gap], [], { today: "2027-01-07" }).get("b")!.readiness).toBe("Ready to start");
  });

  it("waits for material after predecessors are done and before approvals", () => {
    const materials = new Map([["b", [{ kind: "material" as const, text: "Rebar: short 4 t — order now" }]]]);
    const result = activityReadiness([{ id: "b", status: "Not started" }], [link("a", "b", "Completed")], [{ activity_id: "b", type: "Inspection", description: "Rebar" }], { today, materials });
    expect(result.get("b")!.readiness).toBe("Waiting for material");
    expect(result.get("b")!.blockers.map((row) => row.kind)).toEqual(["material", "approval"]);
    expect(activityReadiness([{ id: "b", status: "Not started" }], [link("a", "b", "In progress")], [], { today, materials }).get("b")!.readiness).toBe("Waiting for predecessor");
  });

  it("gives a ready-from date when only deliveries and gaps remain", () => {
    const onOrder = new Map([["b", [{ kind: "material" as const, text: "Rebar: on order", until: "2027-01-12" }]]]);
    const gap = link("a", "b", "Completed", { lag_days: 2, predecessor_actual_start: "2027-01-01", predecessor_actual_finish: "2027-01-04" });
    expect(activityReadiness([{ id: "b", status: "Not started" }], [gap], [], { today, materials: onOrder }).get("b")!.ready_from).toBe("2027-01-12");
    const short = new Map([["b", [{ kind: "material" as const, text: "Rebar: short" }]]]);
    expect(activityReadiness([{ id: "b", status: "Not started" }], [gap], [], { today, materials: short }).get("b")!.ready_from).toBeNull();
  });

  it("is ready when nothing blocks", () => {
    expect(activityReadiness([{ id: "b", status: "Not started" }], [link("a", "b", "Cancelled")], [], { today }).get("b")!.readiness).toBe("Ready to start");
  });
});

describe("sequence order", () => {
  const item = (id: string, start: string) => ({ id, code: id.toUpperCase(), start });
  const order = (result: Map<string, { sequence_rank: number }>) => [...result.entries()].sort((a, b) => a[1].sequence_rank - b[1].sequence_rank).map(([id]) => id);

  it("numbers steps by links, marks parallel work and lists what comes before", () => {
    const items = [item("pour", "2027-01-01"), item("rebar", "2027-01-10"), item("formwork", "2027-01-09"), item("blinding", "2027-01-08"), item("excavation", "2027-01-05")];
    const links = [["excavation", "blinding"], ["blinding", "rebar"], ["blinding", "formwork"], ["rebar", "pour"], ["formwork", "pour"]].map(([predecessor_id, successor_id]) => ({ predecessor_id, successor_id }));
    const result = sequenceOrder(items, links);
    expect(order(result)).toEqual(["excavation", "blinding", "formwork", "rebar", "pour"]);
    expect(result.get("formwork")!.sequence_no).toBe("3a");
    expect(result.get("rebar")!.sequence_no).toBe("3b");
    expect(result.get("pour")).toMatchObject({ sequence_no: "4", after: ["3a", "3b"] });
  });

  it("uses the longest chain when a step has predecessors at different depths", () => {
    const links = [["a", "b"], ["b", "c"], ["a", "c"]].map(([predecessor_id, successor_id]) => ({ predecessor_id, successor_id }));
    expect(sequenceOrder([item("a", "2027-01-01"), item("b", "2027-01-02"), item("c", "2027-01-03")], links).get("c")!.sequence_no).toBe("3");
  });

  it("puts unlinked activities last without a number and ignores links leaving the scope", () => {
    const result = sequenceOrder([item("loose", "2027-01-01"), item("a", "2027-01-05"), item("b", "2027-01-06")],
      [{ predecessor_id: "a", successor_id: "b" }, { predecessor_id: "outside", successor_id: "a" }]);
    expect(order(result)).toEqual(["a", "b", "loose"]);
    expect(result.get("loose")).toMatchObject({ sequence_no: null, after: [] });
    expect(result.get("a")!.sequence_no).toBe("1");
  });

  it("leaves activities caught in a loop unnumbered", () => {
    const links = [["a", "b"], ["b", "a"]].map(([predecessor_id, successor_id]) => ({ predecessor_id, successor_id }));
    expect([...sequenceOrder([item("a", "2027-01-01"), item("b", "2027-01-02")], links).values()].map((row) => row.sequence_no)).toEqual([null, null]);
  });
});
