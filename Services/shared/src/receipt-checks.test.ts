import { describe, expect, it } from "vitest";
import { checkReceiptAgainstOrder, type OrderLineBalance } from "./receipt-checks.js";

const order: OrderLineBalance[] = [{ id: "pol", material_name: "Cement", unit_code: "bag", qty: 100, rate: 2500, received: 60 }];
const strict = { tolerancePct: 0, checkPrice: true, canChangePrice: false };

describe("delivery checks against the purchase order", () => {
  it("accepts what is still to come, counting refused items as not received", () => {
    expect(checkReceiptAgainstOrder(order, [{ purchase_order_line_id: "pol", qty_received: 40, unit_cost: 2500 }], strict)).toBeNull();
    expect(checkReceiptAgainstOrder(order, [{ purchase_order_line_id: "pol", qty_received: 45, qty_rejected: 5, unit_cost: 2500 }], strict)).toBeNull();
  });

  it("blocks receiving more than ordered, allowing the set tolerance", () => {
    expect(checkReceiptAgainstOrder(order, [{ purchase_order_line_id: "pol", qty_received: 41, unit_cost: 2500 }], strict)).toContain("only 40 bag is still to come");
    expect(checkReceiptAgainstOrder(order, [{ purchase_order_line_id: "pol", qty_received: 45, unit_cost: 2500 }], { ...strict, tolerancePct: 5 })).toBeNull();
    expect(checkReceiptAgainstOrder(order, [{ purchase_order_line_id: "pol", qty_received: 25, unit_cost: 2500 }, { purchase_order_line_id: "pol", qty_received: 25, unit_cost: 2500 }], strict)).not.toBeNull();
  });

  it("keeps the order price unless an approver gives a reason", () => {
    const line = { purchase_order_line_id: "pol", qty_received: 10, unit_cost: 2600 };
    expect(checkReceiptAgainstOrder(order, [line], strict)).toContain("Only someone who can approve deliveries");
    expect(checkReceiptAgainstOrder(order, [line], { ...strict, canChangePrice: true })).toContain("say why");
    expect(checkReceiptAgainstOrder(order, [{ ...line, price_note: "Supplier price rise, agreed by PM" }], { ...strict, canChangePrice: true })).toBeNull();
    expect(checkReceiptAgainstOrder(order, [line], { ...strict, checkPrice: false })).toBeNull();
  });

  it("refuses lines from another order", () => {
    expect(checkReceiptAgainstOrder(order, [{ purchase_order_line_id: "other", qty_received: 1, unit_cost: 2500 }], strict)).toBe("A line does not belong to this purchase order");
  });
});
