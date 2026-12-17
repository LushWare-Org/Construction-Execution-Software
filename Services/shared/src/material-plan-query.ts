import { Prisma } from "./generated/prisma/client.js";
import { planMaterials, URGENT_MATERIAL_ALERTS, type MaterialAlert, type MaterialPlanLine } from "./material-planning.js";

type Client = { $queryRaw: <T>(query: Prisma.Sql) => Promise<T> };

export interface MaterialPlanRow extends MaterialPlanLine {
  material_id: string;
  material_code: string;
  material_name: string;
  unit_code: string | null;
  lead_time_days: number;
  qty: number;
  activity_id: string | null;
  activity_code: string | null;
  activity_title: string | null;
  activity_status: string | null;
  boq_item_id: string | null;
  boq_item_no: string | null;
}

export async function loadMaterialPlan(client: Client, projectId: string, today = new Date().toISOString().slice(0, 10)) {
  const [requirements, stock, orders, settings] = await Promise.all([
    client.$queryRaw<Array<Omit<MaterialPlanRow, keyof MaterialPlanLine> & { id: string; need_by: string | null }>>(Prisma.sql`
      select mr.id, mr.material_id, mr.qty::float8 as qty, mr.activity_id, mr.boq_item_id,
        (case when activity.id is null then mr.need_by when activity.actual_start is not null then activity.actual_start else activity.start_date end)::text as need_by,
        activity.activity_code, activity.title as activity_title, activity.status as activity_status,
        material.code as material_code, material.name as material_name, material.lead_time_days, unit.code as unit_code, boq.item_no as boq_item_no
      from public.material_requirements mr
      join public.materials material on material.id = mr.material_id
      left join public.units unit on unit.id = material.unit_id
      left join public.schedule_activities activity on activity.id = mr.activity_id
      left join public.boq_items boq on boq.id = mr.boq_item_id
      where mr.project_id = ${projectId}::uuid and coalesce(activity.status, '') not in ('Completed', 'Complete', 'Cancelled')`),
    client.$queryRaw<Array<{ material_id: string; qty: number }>>(Prisma.sql`
      select material_id, sum(qty)::float8 as qty from public.stock_balances where project_id = ${projectId}::uuid group by material_id`),
    client.$queryRaw<Array<{ material_id: string; qty: number; arrives: string | null }>>(Prisma.sql`
      select line.material_id, greatest(line.qty - coalesce(received.qty, 0), 0)::float8 as qty, po.required_date::text as arrives
      from public.purchase_order_lines line
      join public.purchase_orders po on po.id = line.purchase_order_id
      left join (
        select receipt_line.purchase_order_line_id, sum(receipt_line.qty_received) as qty
        from public.goods_receipt_lines receipt_line
        join public.goods_receipts receipt on receipt.id = receipt_line.receipt_id and receipt.status = 'Posted'
        group by receipt_line.purchase_order_line_id
      ) received on received.purchase_order_line_id = line.id
      where line.project_id = ${projectId}::uuid and line.material_id is not null and po.status in ('Ordered', 'In transit')`),
    client.$queryRaw<Array<{ material_buffer_days: number }>>(Prisma.sql`select material_buffer_days from public.project_settings where project_id = ${projectId}::uuid`)
  ]);
  const bufferDays = settings[0]?.material_buffer_days ?? 3;
  const plan = planMaterials(requirements, new Map(stock.map((row) => [row.material_id, row.qty])), orders, {
    today, bufferDays, leadTimeDays: new Map(requirements.map((row) => [row.material_id, row.lead_time_days]))
  });
  const urgency = (status: MaterialAlert) => { const index = URGENT_MATERIAL_ALERTS.indexOf(status); return index === -1 ? URGENT_MATERIAL_ALERTS.length : index; };
  const lines: MaterialPlanRow[] = requirements.map((row) => ({ ...row, ...plan.get(row.id)! }))
    .sort((a, b) => urgency(a.status) - urgency(b.status) || (a.order_by ?? "9999").localeCompare(b.order_by ?? "9999"));
  return { today, buffer_days: bufferDays, lines };
}
