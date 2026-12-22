export type ReturnRemedy = "Replace" | "Credit";
export type ReturnStatus = "Replacement due" | "Replaced" | "Credit due" | "Credited" | "Closed";
export interface ReturnableLine { id: string; material_id: string; material: string; unit: string | null; rate: number; kept: number; awaiting_replacement: number; billed: number; credited: number; on_hand: number }
export interface ReturnLineInput { purchase_order_line_id: string; qty: number }

const EPSILON = 0.0005;
const show = (value: number, unit: string | null) => `${+value.toFixed(3)}${unit ? ` ${unit}` : ""}`;

export function creditQty(line: Pick<ReturnableLine, "kept" | "awaiting_replacement" | "billed" | "credited">, qty: number) {
  const overBilled = line.billed - line.credited - (line.kept + line.awaiting_replacement - qty);
  return Math.min(Math.max(overBilled, 0), qty);
}

export function planSupplierReturn(order: readonly ReturnableLine[], input: readonly ReturnLineInput[], remedy: ReturnRemedy) {
  const byId = new Map(order.map((line) => [line.id, line]));
  const problems: string[] = [];
  const seen = new Set<string>();
  const perMaterial = new Map<string, { qty: number; line: ReturnableLine }>();
  for (const item of input) {
    const line = byId.get(item.purchase_order_line_id);
    if (!line) { problems.push("A line is not on this purchase order"); continue; }
    if (seen.has(line.id)) problems.push(`${line.material} is listed twice`);
    seen.add(line.id);
    if (item.qty - line.kept > EPSILON) {
      problems.push(line.kept <= EPSILON
        ? `${line.material}: nothing from this order is in stock to send back`
        : `${line.material}: only ${show(line.kept, line.unit)} was delivered and kept on this order`);
    }
    const total = perMaterial.get(line.material_id);
    perMaterial.set(line.material_id, { qty: (total?.qty ?? 0) + item.qty, line });
  }
  for (const { qty, line } of perMaterial.values()) {
    if (qty - line.on_hand > EPSILON) problems.push(`${line.material}: only ${show(Math.max(line.on_hand, 0), line.unit)} is left in this store`);
  }
  const lines = input.map((item) => {
    const line = byId.get(item.purchase_order_line_id);
    return { ...item, credit_qty: remedy === "Credit" && line ? +creditQty(line, item.qty).toFixed(3) : 0, rate: line?.rate ?? 0 };
  });
  const creditExpected = +lines.reduce((sum, line) => sum + line.credit_qty * line.rate, 0).toFixed(2);
  const status: ReturnStatus = remedy === "Replace" ? "Replacement due" : creditExpected > 0 ? "Credit due" : "Closed";
  return { problems, lines, credit_expected: creditExpected, status };
}
