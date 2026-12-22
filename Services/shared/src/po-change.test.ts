import { describe, expect, it } from "vitest";
import { planPoCancel, planPoChange, type ChangeableLine } from "./po-change.js";
import { scoreSupplier } from "./supplier-scorecard.js";

const cement: ChangeableLine = { id: "c", material: "Cement", unit: "bag", qty: 600, rate: 9.5, agreed_rate: 9.5, kept: 400, cancelled: 0, returned_for_credit: 0 };
const sand: ChangeableLine = { id: "s", material: "Sand", unit: "m3", qty: 50, rate: 28, agreed_rate: null, kept: 0, cancelled: 0, returned_for_credit: 0 };

describe("changing an approved purchase order", () => {
  it("applies a cut in quantity without new approval", () => {
    const plan = planPoChange([cement], [{ id: "c", qty: 500, rate: 9.5 }]);
    expect(plan.problems).toEqual([]);
    expect(plan.needs_approval).toBe(false);
  });

  it("sends more quantity or a higher price back for approval and flags rises over the agreed price", () => {
    const plan = planPoChange([cement, sand], [{ id: "c", qty: 600, rate: 10 }, { id: "s", qty: 60, rate: 28 }]);
    expect(plan.needs_approval).toBe(true);
    expect(plan.price_rises).toEqual(["Cement"]);
  });

  it("refuses an order smaller than what was delivered, and a change that changes nothing", () => {
    expect(planPoChange([cement], [{ id: "c", qty: 399, rate: 9.5 }]).problems[0]).toContain("400 bag is already delivered");
    expect(planPoChange([cement], [{ id: "c", qty: 600, rate: 9.5 }]).problems).toEqual(["Nothing was changed"]);
    expect(planPoChange([cement], [{ id: "c", qty: 600, rate: 9.5 }], true).problems).toEqual([]);
  });
});

describe("cancelling a purchase order", () => {
  it("cancels only what is still to come and closes a part-delivered order as delivered", () => {
    const plan = planPoCancel([cement, sand]);
    expect(plan.cancels.map((line) => [line.id, line.cancel])).toEqual([["c", 200], ["s", 50]]);
    expect(plan.status).toBe("Delivered");
    expect(planPoCancel([sand]).status).toBe("Cancelled");
    expect(planPoCancel([{ ...cement, kept: 600 }]).problems).toHaveLength(1);
  });
});

describe("supplier report card", () => {
  it("scores on-time delivery, quality and billing", () => {
    const good = scoreSupplier({ deliveries: 10, on_time: 10, received_qty: 1000, refused_qty: 0, accepted_qty: 1000, returned_qty: 0, invoices: 5, invoice_problems: 0 });
    expect(good).toMatchObject({ score: 100, grade: "Good" });
    const late = scoreSupplier({ deliveries: 10, on_time: 4, received_qty: 1000, refused_qty: 50, accepted_qty: 950, returned_qty: 0, invoices: 4, invoice_problems: 2 });
    expect(late.grade).toBe("Poor");
    expect(scoreSupplier({ deliveries: 0, on_time: 0, received_qty: 0, refused_qty: 0, accepted_qty: 0, returned_qty: 0, invoices: 0, invoice_problems: 0 }).grade).toBe("New");
  });
});
