export type MaterialAlert = "Covered" | "On order" | "Delivery late" | "Not due yet" | "Order soon" | "Order now" | "Too late" | "No date";

export const URGENT_MATERIAL_ALERTS: readonly MaterialAlert[] = ["Too late", "Order now", "Delivery late", "Order soon", "No date"];

export interface PlanRequirement { id: string; material_id: string; qty: number; need_by: string | null }
export interface PlanOrder { material_id: string; qty: number; arrives: string | null }
export interface MaterialPlanOptions {
  today: string;
  leadTimeDays: ReadonlyMap<string, number>;
  bufferDays: number;
  soonDays?: number;
}
export interface MaterialPlanLine {
  id: string;
  need_by: string | null;
  order_by: string | null;
  covered_qty: number;
  short_qty: number;
  arrives: string | null;
  status: MaterialAlert;
}

export interface MaterialBlocker { kind: "material"; text: string; until?: string }

export function materialBlockers(lines: ReadonlyArray<MaterialPlanLine & { activity_id: string | null; material_name: string; unit_code?: string | null }>): Map<string, MaterialBlocker[]> {
  const result = new Map<string, MaterialBlocker[]>();
  for (const line of lines) {
    if (!line.activity_id || line.status === "Covered") continue;
    const unit = line.unit_code ? ` ${line.unit_code}` : "";
    const blocker: MaterialBlocker = line.status === "On order"
      ? { kind: "material", text: `${line.material_name}: on order, arrives ${line.arrives}`, until: line.arrives ?? undefined }
      : line.status === "Delivery late"
        ? { kind: "material", text: `${line.material_name}: on order but arrives ${line.arrives}, after it is needed (${line.need_by})` }
        : { kind: "material", text: `${line.material_name}: short ${+line.short_qty.toFixed(3)}${unit} — ${line.status.toLowerCase()}${line.order_by ? `, order by ${line.order_by}` : ""}` };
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
  const result = new Map<string, MaterialPlanLine>();
  const byMaterial = new Map<string, PlanRequirement[]>();
  for (const requirement of requirements) byMaterial.set(requirement.material_id, [...(byMaterial.get(requirement.material_id) ?? []), requirement]);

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
      const short = remaining > EPSILON ? remaining : 0;
      const orderBy = needBy ? addDays(needBy, -(lead + options.bufferDays)) : null;
      const status: MaterialAlert = short > 0
        ? !needBy ? "No date"
          : addDays(options.today, lead) > needBy ? "Too late"
          : options.today >= orderBy! ? "Order now"
          : orderBy! <= addDays(options.today, soonDays) ? "Order soon"
          : "Not due yet"
        : arrives ? (needBy && arrives > needBy ? "Delivery late" : "On order")
        : "Covered";
      result.set(need.id, { id: need.id, need_by: needBy, order_by: orderBy, covered_qty: Math.max(0, need.qty) - short, short_qty: short, arrives, status });
    }
  }
  return result;
}
