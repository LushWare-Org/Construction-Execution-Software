import { describe, expect, it } from "vitest";
import { matchInvoice, openToBill, type InvoiceOrderLine } from "./invoice-match.js";

const cement: InvoiceOrderLine = { id: "c", material: "Cement", unit: "bag", ordered: 600, rate: 9.5, received: 400, billed_before: 100 };
const sand: InvoiceOrderLine = { id: "s", material: "Sand", unit: "m3", ordered: 50, rate: 28, received: 50, billed_before: 0 };

describe("3-way match of a supplier invoice", () => {
  it("matches when billed quantity is delivered and not yet billed, at the order price or lower", () => {
    const result = matchInvoice([cement, sand], [{ purchase_order_line_id: "c", qty: 300, rate: 9.5 }, { purchase_order_line_id: "s", qty: 50, rate: 27 }]);
    expect(result.status).toBe("Matched");
    expect(openToBill(cement)).toBe(300);
  });

  it("holds an invoice billing more than was delivered, counting earlier invoices", () => {
    const result = matchInvoice([cement], [{ purchase_order_line_id: "c", qty: 301, rate: 9.5 }]);
    expect(result.status).toBe("On hold");
    expect(result.lines[0].problems[0]).toBe("Billed for 301 bag but only 300 bag delivered and not yet billed");
  });

  it("holds goods billed before anything is left to bill", () => {
    const result = matchInvoice([{ ...sand, billed_before: 50 }], [{ purchase_order_line_id: "s", qty: 5, rate: 28 }]);
    expect(result.lines[0].problems[0]).toContain("nothing delivered is left to bill");
  });

  it("holds a price above the order price", () => {
    const result = matchInvoice([sand], [{ purchase_order_line_id: "s", qty: 10, rate: 29 }]);
    expect(result.status).toBe("On hold");
    expect(result.lines[0].problems).toEqual(["Price 29 is above the order price 28"]);
  });

  it("holds lines that are not on the order or billed twice", () => {
    const result = matchInvoice([sand], [{ purchase_order_line_id: "x", qty: 1, rate: 1 }, { purchase_order_line_id: "s", qty: 10, rate: 28 }, { purchase_order_line_id: "s", qty: 10, rate: 28 }]);
    expect(result.lines[0].problems).toEqual(["Not on this purchase order"]);
    expect(result.lines[2].problems).toContain("The same order line is billed twice on this invoice");
    expect(result.status).toBe("On hold");
  });
});
