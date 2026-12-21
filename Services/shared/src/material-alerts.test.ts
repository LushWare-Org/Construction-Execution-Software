import { describe, expect, it } from "vitest";
import { approvalAlertMessages, materialAlertMessage, pickApprovalAlerts, pickMaterialAlerts, pickReorderAlerts, type AlertLine } from "./material-alerts.js";
import type { MaterialAlert } from "./material-planning.js";

const line = (id: string, status: MaterialAlert, extra: Partial<AlertLine> = {}): AlertLine => ({
  id, status, material_name: "Rebar 16mm", unit_code: "t", short_qty: 2.4, order_by: "2026-12-15", need_by: "2026-12-21", arrives: null, activity_code: "A-130", activity_title: "Footing rebar", ...extra
});

describe("material order alerts", () => {
  it("alerts only on lines that need ordering or chasing", () => {
    const lines = [line("a", "Order now"), line("b", "Covered"), line("c", "On order"), line("d", "Not due yet"), line("e", "No date"), line("f", "Order soon")];
    expect(pickMaterialAlerts(lines, new Map()).fresh.map((item) => item.id)).toEqual(["a", "f"]);
  });

  it("does not repeat an alert that was already sent at the same urgency", () => {
    const result = pickMaterialAlerts([line("a", "Order now")], new Map([["a", "Order now"]]));
    expect(result.fresh).toEqual([]);
    expect(result.alerting.map((item) => item.id)).toEqual(["a"]);
  });

  it("alerts again when a line becomes more urgent, but not when it becomes less urgent", () => {
    expect(pickMaterialAlerts([line("a", "Order now")], new Map([["a", "Order soon"]])).fresh).toHaveLength(1);
    expect(pickMaterialAlerts([line("a", "Too late")], new Map([["a", "Order now"]])).fresh).toHaveLength(1);
    expect(pickMaterialAlerts([line("a", "Order soon")], new Map([["a", "Order now"]])).fresh).toHaveLength(0);
  });

  it("flags requested lines once their order date has passed, once each", () => {
    const lines = [line("late", "Requested", { order_by: "2026-12-15" }), line("today", "Requested", { order_by: "2026-12-18" }), line("early", "Requested", { order_by: "2026-12-30" }), line("short", "Order now")];
    const result = pickApprovalAlerts(lines, "2026-12-18", new Map([["late", "Approval overdue"]]));
    expect(result.stuck.map((item) => item.id)).toEqual(["late", "today"]);
    expect(result.fresh.map((item) => item.id)).toEqual(["today"]);
    expect(pickMaterialAlerts([line("late", "Order now")], new Map([["late", "Approval overdue"]])).fresh).toHaveLength(1);
  });

  it("tells whoever holds up each request or purchase order, naming it and its late materials", () => {
    const stuck = [
      { material_id: "cement", material_name: "Cement", order_by: "2026-12-15", need_by: "2026-12-21" },
      { material_id: "sand", material_name: "Sand", order_by: "2026-12-16", need_by: null }
    ];
    const alerts = approvalAlertMessages("Block B", stuck, [
      { stage: "requisition_submitted", number: "REQ-0004", material_id: "cement" },
      { stage: "requisition_submitted", number: "REQ-0004", material_id: "sand" },
      { stage: "purchase_order_requested", number: "PO-0002", material_id: "sand" },
      { stage: "requisition_approved", number: "REQ-0001", material_id: "steel" }
    ]);
    expect(alerts.map((alert) => alert.permission)).toEqual(["requisitions.approve", "purchase_orders.approve"]);
    expect(alerts[0].title).toBe("1 request holding up materials on Block B");
    expect(alerts[0].message.split("\n")[0]).toBe("• REQ-0004 — waiting for approval: Cement (should have been ordered by 15 Dec 2026, needed 21 Dec 2026); Sand (should have been ordered by 16 Dec 2026)");
    expect(alerts[1].title).toBe("1 purchase order holding up materials on Block B");
  });

  it("alerts once when stock drops below the minimum, and resets when it recovers", () => {
    const result = pickReorderAlerts([
      { id: "new", below: true, alerted_at: null }, { id: "told", below: true, alerted_at: "2026-12-10" },
      { id: "back", below: false, alerted_at: "2026-12-10" }, { id: "ok", below: false, alerted_at: null }
    ]);
    expect(result.fresh.map((line) => line.id)).toEqual(["new"]);
    expect(result.cleared.map((line) => line.id)).toEqual(["back"]);
    const { title, message } = materialAlertMessage("Block B", [], [{ material_name: "Cement", unit_code: "bag", min_qty: 50, projected: -5, suggested_qty: 100 }]);
    expect(title).toBe("Materials to order on Block B: 1 below minimum stock");
    expect(message.split("\n")[0]).toBe("• Cement: will drop to 0 bag, minimum 50 bag — order 100 bag");
  });

  it("writes one summary with the most urgent lines first", () => {
    const { title, message } = materialAlertMessage("Block B", [line("a", "Order soon", { material_name: "Cement" }), line("b", "Too late"), line("c", "Delivery late", { material_name: "Sand", arrives: "2026-12-28", short_qty: 0 })]);
    expect(title).toBe("Materials to order on Block B: 1 too late, 1 delivery late, 1 order soon");
    const rows = message.split("\n");
    expect(rows[0]).toBe("• Rebar 16mm: short 2.4 t — Too late (order by 15 Dec 2026, needed 21 Dec 2026 for A-130 Footing rebar)");
    expect(rows[1]).toBe("• Sand: on order but arrives 28 Dec 2026 — Delivery late (needed 21 Dec 2026 for A-130 Footing rebar)");
    expect(rows[2]).toContain("• Cement: short 2.4 t — Order soon");
  });
});
