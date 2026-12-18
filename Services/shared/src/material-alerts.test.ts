import { describe, expect, it } from "vitest";
import { materialAlertMessage, pickMaterialAlerts, type AlertLine } from "./material-alerts.js";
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

  it("writes one summary with the most urgent lines first", () => {
    const { title, message } = materialAlertMessage("Block B", [line("a", "Order soon", { material_name: "Cement" }), line("b", "Too late"), line("c", "Delivery late", { material_name: "Sand", arrives: "2026-12-28", short_qty: 0 })]);
    expect(title).toBe("Materials to order on Block B: 1 too late, 1 delivery late, 1 order soon");
    const rows = message.split("\n");
    expect(rows[0]).toBe("• Rebar 16mm: short 2.4 t — Too late (order by 15 Dec 2026, needed 21 Dec 2026 for A-130 Footing rebar)");
    expect(rows[1]).toBe("• Sand: on order but arrives 28 Dec 2026 — Delivery late (needed 21 Dec 2026 for A-130 Footing rebar)");
    expect(rows[2]).toContain("• Cement: short 2.4 t — Order soon");
  });
});
