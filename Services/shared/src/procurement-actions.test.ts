import { describe, expect, it } from "vitest";
import { buildProcurementActions, escalationLevel, planAutoDrafts, shouldSendDigest, snoozeLimit, type ActionLine, type DigestItem, type OpenProcurementDocument } from "./procurement-actions.js";

const rules = { approval_days: 2, quote_days: 3, escalate_pm_days: 2, escalate_director_days: 5 };
const line = (id: string, status: ActionLine["status"], extra: Partial<ActionLine> = {}): ActionLine => ({
  id, material_id: "steel", material_name: "Rebar 16mm", unit_code: "t", short_qty: 4, status,
  request_by: "2027-01-17", approve_by: "2027-01-19", order_by: "2027-01-22", need_by: "2027-02-15", owner_id: "nimal", ...extra
});
const doc = (kind: OpenProcurementDocument["kind"], status: string, extra: Partial<OpenProcurementDocument> = {}): OpenProcurementDocument => ({
  kind, id: `${kind}-${status}`, number: "REQ-0001", status, person_id: "buyer", opened_on: "2027-01-10", required_date: null, supplier: null, materials: "Rebar 16mm", material_ids: ["steel"], ...extra
});
const build = (today: string, input: { lines?: ActionLine[]; documents?: OpenProcurementDocument[]; drafts?: Map<string, string> }) =>
  buildProcurementActions({ today, rules, lines: input.lines ?? [], reorders: [], documents: input.documents ?? [], drafts: input.drafts ?? new Map() });

describe("procurement actions", () => {
  it("asks the line owner to raise a request, due on the request date, and only once the line is close", () => {
    const actions = build("2027-01-12", { lines: [line("soon", "Order soon"), line("later", "Not due yet"), line("covered", "Covered", { short_qty: 0 })] });
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ stage: "raise", subject_id: "soon", due_on: "2027-01-17", owner_ids: ["nimal"], escalates: true });
  });

  it("falls back to everyone who can raise requests when a line has no owner, and points at an automatic draft", () => {
    const [action] = build("2027-01-12", { lines: [line("a", "Order now", { owner_id: null })], drafts: new Map([["a", "draft-1"]]) });
    expect(action).toMatchObject({ owner_ids: [], permission: "requisitions.create", document_id: "draft-1" });
  });

  it("gives each open document the deadline of the stage it is stuck at", () => {
    const requested = [line("r", "Requested", { short_qty: 0 })];
    const actions = build("2027-01-12", { lines: requested, documents: [doc("requisition", "Submitted"), doc("requisition", "Approved"), doc("purchase_order", "Requested")] });
    expect(actions.map((action) => [action.stage, action.due_on, action.permission])).toEqual([
      ["approve_request", "2027-01-19", "requisitions.approve"],
      ["create_po", "2027-01-22", "purchase_orders.create"],
      ["approve_po", "2027-01-22", "purchase_orders.approve"]
    ]);
    expect(actions[1].owner_ids).toEqual(["nimal"]);
  });

  it("uses approval days when a request is not tied to any planned need", () => {
    const [action] = build("2027-01-12", { documents: [doc("requisition", "Submitted", { material_ids: ["cement"] })] });
    expect(action).toMatchObject({ stage: "approve_request", due_on: "2027-01-12" });
  });

  it("reminds the buyer two days before delivery and chases once the date passes", () => {
    const ordered = doc("purchase_order", "Ordered", { required_date: "2027-01-20", supplier: "Lanka Steel" });
    expect(build("2027-01-17", { documents: [ordered] })).toEqual([]);
    expect(build("2027-01-18", { documents: [ordered] })[0]).toMatchObject({ stage: "confirm_delivery", escalates: false, owner_ids: ["buyer"] });
    expect(build("2027-01-21", { documents: [ordered] })[0]).toMatchObject({ stage: "delivery_overdue", due_on: "2027-01-20", escalates: true });
  });

  it("tells the project manager, then the director, as days late pass the set limits", () => {
    expect(escalationLevel("2027-01-17", "2027-01-17", rules)).toBe(0);
    expect(escalationLevel("2027-01-17", "2027-01-18", rules)).toBe(0);
    expect(escalationLevel("2027-01-17", "2027-01-19", rules)).toBe(1);
    expect(escalationLevel("2027-01-17", "2027-01-22", rules)).toBe(2);
    expect(escalationLevel("2027-01-17", "2027-01-30", rules, false)).toBe(0);
  });

  it("lets a reminder be put off only up to its deadline, or two days once late", () => {
    expect(snoozeLimit("2027-01-17", "2027-01-12")).toBe("2027-01-17");
    expect(snoozeLimit("2027-01-17", "2027-01-20")).toBe("2027-01-22");
  });

  it("emails a digest only when something is due, late or new", () => {
    const item = (days_late: number, is_new: boolean) => ({ days_late, is_new }) as DigestItem;
    expect(shouldSendDigest([item(-3, false)])).toBe(false);
    expect(shouldSendDigest([item(-3, true)])).toBe(true);
    expect(shouldSendDigest([item(-3, false), item(0, false)])).toBe(true);
  });

  it("drafts one request per owner for lines that need raising and have no draft yet", () => {
    const lines = [line("a", "Order soon"), line("b", "Overdue"), line("c", "Order now", { owner_id: "kamal" }), line("d", "Not due yet"), line("e", "Order now", { owner_id: null }), line("f", "Order now")];
    const { create, keep } = planAutoDrafts(lines, new Set(["f"]));
    expect([...create.entries()].map(([owner, list]) => [owner, list.map((item) => item.id)])).toEqual([["nimal", ["a", "b"]], ["kamal", ["c"]]]);
    expect([...keep].sort()).toEqual(["a", "b", "c", "f"]);
  });
});
