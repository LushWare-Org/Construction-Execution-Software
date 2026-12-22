import { describe, expect, it } from "vitest";
import { approvalReasons, assessPoApproval, isPriceRise, type BudgetCodeInput } from "./po-approval.js";
import { buildProcurementActions } from "./procurement-actions.js";

const concrete: BudgetCodeInput = { cost_code_id: "cc1", code: "03-CON", name: "Concrete", budget: 100_000, committed: 30_000, actual: 50_000, this_po: 15_000 };
const base = { total: 15_000, limit: null, has_budget: true, codes: [concrete], prices: [] };

describe("purchase order approval", () => {
  it("lets the project manager approve within budget and limit", () => {
    const check = assessPoApproval({ ...base, limit: 20_000 });
    expect(check.needs_director).toBe(false);
    expect(check.codes[0]).toMatchObject({ left: 20_000, left_after: 5_000, over: false });
  });

  it("needs the director above the approval limit", () => {
    const check = assessPoApproval({ ...base, limit: 10_000 });
    expect(check).toMatchObject({ over_limit: true, over_budget: false, needs_director: true });
    expect(approvalReasons(check)[0]).toContain("limit of 10000");
  });

  it("needs the director when a cost code goes over budget, counting committed and spent", () => {
    const check = assessPoApproval({ ...base, codes: [{ ...concrete, this_po: 25_000 }], total: 25_000 });
    expect(check).toMatchObject({ over_budget: true, needs_director: true });
    expect(check.codes[0].left_after).toBe(-5_000);
    expect(approvalReasons(check)[0]).toContain("03-CON Concrete goes over budget by 5000");
  });

  it("treats lines without a cost code as over budget once the project has a budget", () => {
    const noCode = { ...concrete, cost_code_id: null, code: null, name: null, budget: 0, committed: 0, actual: 0 };
    expect(assessPoApproval({ ...base, codes: [noCode] }).needs_director).toBe(true);
    expect(assessPoApproval({ ...base, has_budget: false, codes: [noCode] }).needs_director).toBe(false);
  });

  it("flags prices above the agreed price only", () => {
    expect(isPriceRise(10, 9.5)).toBe(true);
    expect(isPriceRise(9.5, 9.5)).toBe(false);
    expect(isPriceRise(9, 9.5)).toBe(false);
    expect(isPriceRise(12, null)).toBe(false);
    const check = assessPoApproval({ ...base, prices: [
      { line_id: "a", material: "Cement", rate: 10, agreed_rate: 9.5, price_note: "New year price" },
      { line_id: "b", material: "Sand", rate: 28, agreed_rate: 28, price_note: "" }
    ] });
    expect(check.price_rises.map((line) => line.material)).toEqual(["Cement"]);
  });

  it("sends the approval reminder to the director when the order needs it", () => {
    const rules = { approval_days: 2, quote_days: 3, escalate_pm_days: 2, escalate_director_days: 5 };
    const doc = { kind: "purchase_order" as const, id: "po", number: "PO-1", status: "Requested", person_id: null, opened_on: "2027-01-10", required_date: null, supplier: null, materials: "Cement", material_ids: [] };
    const build = (needs_director: boolean) => buildProcurementActions({ today: "2027-01-10", rules, lines: [], reorders: [], documents: [{ ...doc, needs_director }], drafts: new Map() })[0];
    expect(build(false).permission).toBe("purchase_orders.approve");
    expect(build(true).permission).toBe("company_admin");
  });
});
