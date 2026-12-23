export interface OrderLineBalance { id: string; material_name: string; unit_code: string | null; qty: number; rate: number; received: number }
export interface IncomingReceiptLine { purchase_order_line_id?: string | null; qty_received: number; qty_rejected?: number; unit_cost: number; price_note?: string | null }

const EPSILON = 1e-6;
const show = (value: number, unit: string | null) => `${+value.toFixed(3)}${unit ? ` ${unit}` : ""}`;

export function checkReceiptAgainstOrder(order: readonly OrderLineBalance[], incoming: readonly IncomingReceiptLine[], options: { tolerancePct: number; checkPrice: boolean; canChangePrice: boolean }): string | null {
  const byId = new Map(order.map((line) => [line.id, line]));
  const accepted = new Map<string, number>();
  for (const line of incoming) {
    if (!line.purchase_order_line_id) continue;
    const ordered = byId.get(line.purchase_order_line_id);
    if (!ordered) return "A line does not belong to this purchase order";
    accepted.set(ordered.id, (accepted.get(ordered.id) ?? 0) + line.qty_received - (line.qty_rejected ?? 0));
    if (options.checkPrice && Math.abs(line.unit_cost - ordered.rate) > EPSILON) {
      if (!options.canChangePrice) return `${ordered.material_name}: the price on the order is ${ordered.rate}. Only someone who can approve deliveries can record a different price.`;
      if (!line.price_note?.trim()) return `${ordered.material_name}: say why the price differs from the order (${ordered.rate}).`;
    }
  }
  for (const [id, qty] of accepted) {
    const ordered = byId.get(id)!;
    const allowed = ordered.qty * (1 + options.tolerancePct / 100) - ordered.received;
    if (qty > allowed + EPSILON) {
      const left = Math.max(ordered.qty - ordered.received, 0);
      return `${ordered.material_name}: only ${show(left, ordered.unit_code)} is still to come on this order (ordered ${show(ordered.qty, ordered.unit_code)}, already received ${show(ordered.received, ordered.unit_code)}). Record the extra as a delivery without an order, or ask the buyer for a new order.`;
    }
  }
  return null;
}
