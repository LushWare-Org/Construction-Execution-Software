import { describe, expect, it } from "vitest";
import { materialBlockers, planMaterials, planReorders, type MaterialPlanLine, type PlanOrder, type PlanRequirement } from "./material-planning.js";

const steel = "steel";
const need = (id: string, qty: number, need_by: string | null): PlanRequirement => ({ id, material_id: steel, qty, need_by });
const options = (today: string) => ({ today, leadTimeDays: new Map([[steel, 21]]), bufferDays: 3 });
const plan = (requirements: PlanRequirement[], stock: number, orders: PlanOrder[], today = "2027-01-10") =>
  planMaterials(requirements, new Map([[steel, stock]]), orders, options(today));

describe("material planning", () => {
  it("covers the earliest need first and dates the order for the later one", () => {
    const result = plan([need("blockB", 15, "2027-04-15"), need("blockA", 15, "2027-02-15")], 20, []);
    expect(result.get("blockA")).toMatchObject({ status: "Covered", short_qty: 0 });
    expect(result.get("blockB")).toMatchObject({ status: "Not due yet", short_qty: 10, covered_qty: 5, order_by: "2027-03-22" });
  });

  it("moves from not due, to order soon, to overdue, to too late", () => {
    const requirement = [need("rebar", 12, "2027-02-15")];
    expect(plan(requirement, 0, [], "2027-01-10").get("rebar")).toMatchObject({ status: "Not due yet", order_by: "2027-01-22", request_by: "2027-01-22" });
    expect(plan(requirement, 0, [], "2027-01-16").get("rebar")!.status).toBe("Order soon");
    expect(plan(requirement, 0, [], "2027-01-22").get("rebar")!.status).toBe("Overdue");
    expect(plan(requirement, 0, [], "2027-01-25").get("rebar")!.status).toBe("Overdue");
    expect(plan(requirement, 0, [], "2027-01-26").get("rebar")!.status).toBe("Too late");
  });

  it("works back from the order date through quotes and approval to the day the request must be raised", () => {
    const requirement = [need("rebar", 12, "2027-02-15")];
    const at = (today: string) => planMaterials(requirement, new Map([[steel, 0]]), [], { ...options(today), approvalDays: 2, quoteDays: 3 }).get("rebar")!;
    expect(at("2027-01-05")).toMatchObject({ status: "Not due yet", order_by: "2027-01-22", approve_by: "2027-01-19", request_by: "2027-01-17" });
    expect(at("2027-01-10")!.status).toBe("Order soon");
    expect(at("2027-01-17")!.status).toBe("Order now");
    expect(at("2027-01-21")!.status).toBe("Order now");
    expect(at("2027-01-22")!.status).toBe("Overdue");
    expect(at("2027-01-26")!.status).toBe("Too late");
  });

  it("uses open orders by delivery date and flags deliveries after the need-by date", () => {
    expect(plan([need("rebar", 12, "2027-02-15")], 0, [{ material_id: steel, qty: 12, arrives: "2027-02-10" }]).get("rebar"))
      .toMatchObject({ status: "On order", arrives: "2027-02-10", short_qty: 0 });
    expect(plan([need("rebar", 12, "2027-02-15")], 0, [{ material_id: steel, qty: 12, arrives: "2027-02-20" }]).get("rebar")!.status).toBe("Delivery late");
    expect(plan([need("rebar", 12, "2027-02-15")], 0, [{ material_id: steel, qty: 12, arrives: null }]).get("rebar")).toMatchObject({ status: "On order", arrives: "2027-01-10" });
  });

  it("splits supply across stock and orders, earliest delivery first", () => {
    const orders = [{ material_id: steel, qty: 5, arrives: "2027-03-01" }, { material_id: steel, qty: 5, arrives: "2027-02-01" }];
    const result = plan([need("first", 8, "2027-02-10"), need("second", 8, "2027-03-20")], 4, orders);
    expect(result.get("first")).toMatchObject({ status: "On order", arrives: "2027-02-01", short_qty: 0 });
    expect(result.get("second")).toMatchObject({ covered_qty: 6, short_qty: 2, arrives: "2027-03-01" });
  });

  it("turns uncovered lines into activity blockers, with the delivery date when ordered", () => {
    const line = (id: string, activity_id: string | null, status: MaterialPlanLine["status"], extra: Partial<MaterialPlanLine> = {}) =>
      ({ id, activity_id, status, material_name: "Rebar", unit_code: "t", need_by: "2027-02-15", order_by: "2027-01-22", approve_by: "2027-01-19", request_by: "2027-01-17", covered_qty: 0, requested_qty: 0, short_qty: 4, arrives: null, ...extra });
    const result = materialBlockers([
      line("1", "pour", "Covered"), line("2", null, "Order now"), line("3", "pour", "Order now"), line("6", "pour", "Overdue"),
      line("4", "rebar", "On order", { arrives: "2027-02-10", short_qty: 0 }), line("5", "rebar", "Delivery late", { arrives: "2027-02-20", short_qty: 0 })
    ]);
    expect(result.get("pour")).toEqual([
      { kind: "material", text: "Rebar: short 4 t — order now, request by 2027-01-17" },
      { kind: "material", text: "Rebar: short 4 t — overdue, order by 2027-01-22" }
    ]);
    expect(result.get("rebar")).toEqual([
      { kind: "material", text: "Rebar: on order, arrives 2027-02-10", until: "2027-02-10" },
      { kind: "material", text: "Rebar: on order but arrives 2027-02-20, after it is needed (2027-02-15)" }
    ]);
  });

  it("treats open requests as requested, not ordered, and only after stock and orders are used", () => {
    const pending = [{ material_id: steel, qty: 6 }];
    const result = planMaterials([need("first", 8, "2027-02-10"), need("second", 8, "2027-03-20")], new Map([[steel, 4]]), [], { ...options("2027-01-10"), pending });
    expect(result.get("first")).toMatchObject({ status: "Requested", covered_qty: 4, requested_qty: 4, short_qty: 0 });
    expect(result.get("second")).toMatchObject({ status: "Not due yet", requested_qty: 2, short_qty: 6 });
  });

  it("asks for a top-up when stock plus incoming, less use due within the delivery time, falls below the minimum", () => {
    const leadTimeDays = new Map([[steel, 21]]);
    const opts = { today: "2027-01-10", leadTimeDays, bufferDays: 3 };
    const needs = [need("soon", 30, "2027-01-25"), need("later", 500, "2027-06-01")];
    const [below] = planReorders([{ material_id: steel, min_qty: 50, reorder_qty: null }], new Map([[steel, 60]]), new Map([[steel, 10]]), needs, opts);
    expect(below).toMatchObject({ due_use: 30, projected: 40, below: true, suggested_qty: 10 });
    const [bigger] = planReorders([{ material_id: steel, min_qty: 50, reorder_qty: 100 }], new Map([[steel, 60]]), new Map(), needs, opts);
    expect(bigger).toMatchObject({ projected: 30, suggested_qty: 100 });
    const [fine] = planReorders([{ material_id: steel, min_qty: 20, reorder_qty: null }], new Map([[steel, 60]]), new Map(), needs, opts);
    expect(fine).toMatchObject({ below: false, suggested_qty: 0 });
  });

  it("does not ask the minimum to cover a shortage the schedule plan already shows", () => {
    const [line] = planReorders([{ material_id: steel, min_qty: 20, reorder_qty: null }], new Map([[steel, 10]]), new Map(), [need("pour", 40, "2027-01-20")], options("2027-01-10"));
    expect(line).toMatchObject({ projected: -30, below: true, suggested_qty: 20 });
  });

  it("flags shortages without a need-by date and ignores other materials' supply", () => {
    const result = planMaterials([need("undated", 5, null)], new Map([["cement", 100]]), [{ material_id: "cement", qty: 50, arrives: null }], options("2027-01-10"));
    expect(result.get("undated")).toMatchObject({ status: "No date", short_qty: 5, order_by: null });
  });
});
