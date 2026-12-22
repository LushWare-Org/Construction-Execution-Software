import { describe, expect, it } from "vitest";
import { creditQty, planSupplierReturn, type ReturnableLine } from "./supplier-return.js";

const cement: ReturnableLine = { id: "c", material_id: "m-cement", material: "Cement", unit: "bag", rate: 9.5, kept: 300, awaiting_replacement: 0, billed: 0, credited: 0, on_hand: 120 };

describe("return to supplier", () => {
  it("waits for a replacement and asks for no credit when the supplier will send new goods", () => {
    const plan = planSupplierReturn([{ ...cement, billed: 300 }], [{ purchase_order_line_id: "c", qty: 20 }], "Replace");
    expect(plan.problems).toEqual([]);
    expect(plan.status).toBe("Replacement due");
    expect(plan.credit_expected).toBe(0);
  });

  it("needs no credit note when the returned goods were not billed yet", () => {
    const plan = planSupplierReturn([{ ...cement, billed: 200 }], [{ purchase_order_line_id: "c", qty: 50 }], "Credit");
    expect(plan.status).toBe("Closed");
    expect(plan.lines[0].credit_qty).toBe(0);
  });

  it("expects a credit for the part already billed", () => {
    const plan = planSupplierReturn([{ ...cement, billed: 280 }], [{ purchase_order_line_id: "c", qty: 50 }], "Credit");
    expect(plan.status).toBe("Credit due");
    expect(plan.lines[0].credit_qty).toBe(30);
    expect(plan.credit_expected).toBe(285);
  });

  it("does not ask twice for credit already expected, and counts goods still to be replaced as kept", () => {
    expect(creditQty({ kept: 250, awaiting_replacement: 0, billed: 300, credited: 50 }, 30)).toBe(30);
    expect(creditQty({ kept: 250, awaiting_replacement: 50, billed: 260, credited: 0 }, 10)).toBe(0);
  });

  it("refuses more than was kept from the order or is left in the store", () => {
    expect(planSupplierReturn([cement], [{ purchase_order_line_id: "c", qty: 301 }], "Credit").problems).toEqual([
      "Cement: only 300 bag was delivered and kept on this order",
      "Cement: only 120 bag is left in this store"
    ]);
    expect(planSupplierReturn([cement], [{ purchase_order_line_id: "x", qty: 1 }], "Credit").problems).toEqual(["A line is not on this purchase order"]);
  });

  it("checks the store balance across two order lines for the same material", () => {
    const second = { ...cement, id: "c2" };
    const plan = planSupplierReturn([cement, second], [{ purchase_order_line_id: "c", qty: 80 }, { purchase_order_line_id: "c2", qty: 50 }], "Replace");
    expect(plan.problems).toEqual(["Cement: only 120 bag is left in this store"]);
  });
});
