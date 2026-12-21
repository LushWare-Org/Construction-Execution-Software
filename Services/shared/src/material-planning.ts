export type MaterialAlert = "Covered" | "On order" | "Requested" | "Delivery late" | "Not due yet" | "Order soon" | "Order now" | "Overdue" | "Too late" | "No date";

export const URGENT_MATERIAL_ALERTS: readonly MaterialAlert[] = ["Too late", "Overdue", "Order now", "Delivery late", "Order soon", "No date"];

export interface PlanRequirement { id: string; material_id: string; qty: number; need_by: string | null }
export interface PlanOrder { material_id: string; qty: number; arrives: string | null }
export interface PlanPending { material_id: string; qty: number }
export interface MaterialPlanOptions {
  today: string;
  leadTimeDays: ReadonlyMap<string, number>;
  bufferDays: number;
  approvalDays?: number;
  quoteDays?: number;
  soonDays?: number;
  pending?: readonly PlanPending[];
}
export interface MaterialPlanLine {
  id: string;
  need_by: string | null;
  order_by: string | null;
  approve_by: string | null;
  request_by: string | null;
  covered_qty: number;
  requested_qty: number;
  short_qty: number;
  arrives: string | null;
  status: MaterialAlert;
}

export interface MaterialBlocker { kind: "material"; text: string; until?: string }

const REQUEST_STAGE: ReadonlySet<MaterialAlert> = new Set(["Not due yet", "Order soon", "Order now"]);

function deadlineText(line: Pick<MaterialPlanLine, "status" | "order_by" | "request_by">) {
  if (REQUEST_STAGE.has(line.status) && line.request_by) return `, request by ${line.request_by}`;
  return line.order_by ? `, order by ${line.order_by}` : "";
}

export function materialBlockers(lines: ReadonlyArray<MaterialPlanLine & { activity_id: string | null; material_name: string; unit_code?: string | null }>): Map<string, MaterialBlocker[]> {
  const result = new Map<string, MaterialBlocker[]>();
  for (const line of lines) {
    if (!line.activity_id || line.status === "Covered") continue;
    const unit = line.unit_code ? ` ${line.unit_code}` : "";
    const blocker: MaterialBlocker = line.status === "On order"
      ? { kind: "material", text: `${line.material_name}: on order, arrives ${line.arrives}`, until: line.arrives ?? undefined }
      : line.status === "Requested"
        ? { kind: "material", text: `${line.material_name}: ${+line.requested_qty.toFixed(3)}${unit} requested, not ordered yet${line.order_by ? ` — order by ${line.order_by}` : ""}` }
      : line.status === "Delivery late"
        ? { kind: "material", text: `${line.material_name}: on order but arrives ${line.arrives}, after it is needed (${line.need_by})` }
        : { kind: "material", text: `${line.material_name}: short ${+line.short_qty.toFixed(3)}${unit} — ${line.status.toLowerCase()}${deadlineText(line)}` };
    result.set(line.activity_id, [...(result.get(line.activity_id) ?? []), blocker]);
  }
  return result;
}

const EPSILON = 1e-9;
const addDays = (date: string, days: number) => new Date(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function planMaterials(
  requirements: readonly PlanRequirement[],
  onHand: ReadonlyMap<string, number>,
  orders: readonly PlanOrder[],
  options: MaterialPlanOptions
): Map<string, MaterialPlanLine> {
  const soonDays = options.soonDays ?? 7;
  const approvalDays = Math.max(0, options.approvalDays ?? 0);
  const quoteDays = Math.max(0, options.quoteDays ?? 0);
  const result = new Map<string, MaterialPlanLine>();
  const byMaterial = new Map<string, PlanRequirement[]>();
  for (const requirement of requirements) byMaterial.set(requirement.material_id, [...(byMaterial.get(requirement.material_id) ?? []), requirement]);
  const pendingLeft = new Map<string, number>();
  for (const item of options.pending ?? []) if (item.qty > EPSILON) pendingLeft.set(item.material_id, (pendingLeft.get(item.material_id) ?? 0) + item.qty);

  for (const [materialId, needs] of byMaterial) {
    const pool: Array<{ qty: number; arrives: string | null }> = [
      { qty: Math.max(0, onHand.get(materialId) ?? 0), arrives: null },
      ...orders.filter((order) => order.material_id === materialId && order.qty > EPSILON)
        .map((order) => ({ qty: order.qty, arrives: order.arrives?.slice(0, 10) ?? options.today }))
        .sort((a, b) => a.arrives.localeCompare(b.arrives))
    ];
    const lead = options.leadTimeDays.get(materialId) ?? 0;
    const sorted = [...needs].sort((a, b) => (a.need_by ?? "9999").localeCompare(b.need_by ?? "9999"));
    for (const need of sorted) {
      const needBy = need.need_by?.slice(0, 10) ?? null;
      let remaining = Math.max(0, need.qty);
      let arrives: string | null = null;
      while (remaining > EPSILON && pool.length > 0) {
        const supply = pool[0];
        const used = Math.min(remaining, supply.qty);
        remaining -= used;
        supply.qty -= used;
        if (used > EPSILON && supply.arrives && (!arrives || supply.arrives > arrives)) arrives = supply.arrives;
        if (supply.qty <= EPSILON) pool.shift();
      }
      const requested = Math.min(remaining, pendingLeft.get(materialId) ?? 0);
      if (requested > EPSILON) { pendingLeft.set(materialId, (pendingLeft.get(materialId) ?? 0) - requested); remaining -= requested; }
      const short = remaining > EPSILON ? remaining : 0;
      const requestedQty = requested > EPSILON ? requested : 0;
      const orderBy = needBy ? addDays(needBy, -(lead + options.bufferDays)) : null;
      const approveBy = orderBy ? addDays(orderBy, -quoteDays) : null;
      const requestBy = approveBy ? addDays(approveBy, -approvalDays) : null;
      const status: MaterialAlert = short > 0
        ? !needBy ? "No date"
          : addDays(options.today, lead) > needBy ? "Too late"
          : options.today >= orderBy! ? "Overdue"
          : options.today >= requestBy! ? "Order now"
          : requestBy! <= addDays(options.today, soonDays) ? "Order soon"
          : "Not due yet"
        : requestedQty > 0 ? "Requested"
        : arrives ? (needBy && arrives > needBy ? "Delivery late" : "On order")
        : "Covered";
      result.set(need.id, { id: need.id, need_by: needBy, order_by: orderBy, approve_by: approveBy, request_by: requestBy, covered_qty: Math.max(0, need.qty) - short - requestedQty, requested_qty: requestedQty, short_qty: short, arrives, status });
    }
  }
  return result;
}

export interface ReorderLevel { material_id: string; min_qty: number; reorder_qty: number | null }
export interface ReorderLine {
  material_id: string;
  min_qty: number;
  reorder_qty: number | null;
  on_hand: number;
  incoming: number;
  due_use: number;
  projected: number;
  suggested_qty: number;
  below: boolean;
}

export function planReorders(
  levels: readonly ReorderLevel[],
  onHand: ReadonlyMap<string, number>,
  incoming: ReadonlyMap<string, number>,
  requirements: readonly PlanRequirement[],
  options: Pick<MaterialPlanOptions, "today" | "leadTimeDays" | "bufferDays">
): ReorderLine[] {
  return levels.map((level) => {
    const horizon = addDays(options.today, (options.leadTimeDays.get(level.material_id) ?? 0) + options.bufferDays);
    const dueUse = requirements.filter((need) => need.material_id === level.material_id && need.need_by && need.need_by.slice(0, 10) <= horizon)
      .reduce((sum, need) => sum + Math.max(0, need.qty), 0);
    const stock = onHand.get(level.material_id) ?? 0;
    const coming = incoming.get(level.material_id) ?? 0;
    const projected = stock + coming - dueUse;
    const below = projected < level.min_qty - EPSILON;
    const gap = level.min_qty - Math.max(projected, 0);
    return { material_id: level.material_id, min_qty: level.min_qty, reorder_qty: level.reorder_qty, on_hand: stock, incoming: coming, due_use: dueUse, projected, below, suggested_qty: below ? Math.max(level.reorder_qty ?? 0, gap) : 0 };
  });
}
