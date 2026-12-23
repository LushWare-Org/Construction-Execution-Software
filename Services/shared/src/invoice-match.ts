export interface InvoiceOrderLine { id: string; material: string; unit: string | null; ordered: number; rate: number; received: number; billed_before: number }
export interface InvoiceLineInput { purchase_order_line_id: string; qty: number; rate: number }
export type InvoiceStatus = "Matched" | "On hold" | "Approved" | "Paid" | "Rejected";

const EPSILON = 0.0005;
const show = (value: number) => `${+value.toFixed(3)}`;

export function matchInvoiceLine(order: InvoiceOrderLine | undefined, line: InvoiceLineInput) {
  if (!order) return ["Not on this purchase order"];
  const problems: string[] = [];
  const unit = order.unit ? ` ${order.unit}` : "";
  const open = Math.max(order.received - order.billed_before, 0);
  if (line.qty - open > EPSILON) {
    problems.push(open <= EPSILON
      ? `Billed for ${show(line.qty)}${unit} but nothing delivered is left to bill`
      : `Billed for ${show(line.qty)}${unit} but only ${show(open)}${unit} delivered and not yet billed`);
  }
  if (line.rate - order.rate > EPSILON / 10) problems.push(`Price ${line.rate} is above the order price ${order.rate}`);
  return problems;
}

export function matchInvoice(orderLines: readonly InvoiceOrderLine[], lines: readonly InvoiceLineInput[]) {
  const byId = new Map(orderLines.map((line) => [line.id, line]));
  const seen = new Set<string>();
  const results = lines.map((line) => {
    const problems = matchInvoiceLine(byId.get(line.purchase_order_line_id), line);
    if (seen.has(line.purchase_order_line_id)) problems.push("The same order line is billed twice on this invoice");
    seen.add(line.purchase_order_line_id);
    return { ...line, problems };
  });
  const status: InvoiceStatus = results.every((line) => line.problems.length === 0) ? "Matched" : "On hold";
  return { status, lines: results };
}

export function openToBill(order: InvoiceOrderLine) {
  return Math.max(order.received - order.billed_before, 0);
}
