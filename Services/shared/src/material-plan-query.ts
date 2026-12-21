import { Prisma } from "./generated/prisma/client.js";
import { planMaterials, planReorders, URGENT_MATERIAL_ALERTS, type MaterialAlert, type MaterialPlanLine, type ReorderLine } from "./material-planning.js";

type Client = { $queryRaw: <T>(query: Prisma.Sql) => Promise<T> };

export interface MaterialPlanRow extends MaterialPlanLine {
  material_id: string;
  material_code: string;
  material_name: string;
  unit_code: string | null;
  lead_time_days: number;
  supplier_name: string | null;
  qty: number;
  activity_id: string | null;
  activity_code: string | null;
  activity_title: string | null;
  activity_status: string | null;
  boq_item_id: string | null;
  boq_item_no: string | null;
  category: string;
  owner_id: string | null;
  owner_name: string | null;
  owner_source: "line" | "category" | "project" | null;
}

export interface ProcurementRules {
  buffer_days: number;
  approval_days: number;
  quote_days: number;
  escalate_pm_days: number;
  escalate_director_days: number;
  procurement_owner_id: string | null;
  auto_draft_requisitions: boolean;
  receipt_tolerance_pct: number;
}

export const DEFAULT_PROCUREMENT_RULES: ProcurementRules = {
  buffer_days: 3, approval_days: 2, quote_days: 3, escalate_pm_days: 2, escalate_director_days: 5,
  procurement_owner_id: null, auto_draft_requisitions: true, receipt_tolerance_pct: 0
};

export async function loadProcurementRules(client: Client, projectId: string): Promise<ProcurementRules> {
  const rows = await client.$queryRaw<ProcurementRules[]>(Prisma.sql`
    select material_buffer_days::int as buffer_days, approval_days::int as approval_days, quote_days::int as quote_days,
      escalate_pm_days::int as escalate_pm_days, escalate_director_days::int as escalate_director_days,
      procurement_owner_id::text as procurement_owner_id, auto_draft_requisitions, receipt_tolerance_pct::int as receipt_tolerance_pct
    from public.project_settings where project_id = ${projectId}::uuid`);
  return rows[0] ?? DEFAULT_PROCUREMENT_RULES;
}

const ownerOf = (requirementOwner: Prisma.Sql, projectId: Prisma.Sql, category: Prisma.Sql) => Prisma.sql`
  left join lateral (
    select candidate.user_id::text as owner_id, coalesce(nullif(person.full_name, ''), person.email) as owner_name, candidate.source as owner_source
    from (values
      (1, ${requirementOwner}, 'line'),
      (2, (select owner.user_id from public.procurement_owners owner where owner.project_id = ${projectId} and owner.category = ${category}), 'category'),
      (3, (select settings.procurement_owner_id from public.project_settings settings where settings.project_id = ${projectId}), 'project')
    ) candidate (rank, user_id, source)
    join public.project_memberships membership on membership.user_id = candidate.user_id and membership.project_id = ${projectId}
    join public.users person on person.id = candidate.user_id and person.is_active
    order by candidate.rank limit 1
  ) owner on true`;

export interface ReorderRow extends ReorderLine {
  material_code: string;
  material_name: string;
  unit_code: string | null;
  lead_time_days: number;
  supplier_name: string | null;
  alerted_at: string | null;
  category: string;
  owner_id: string | null;
  owner_name: string | null;
}

const leadTime = Prisma.sql`
  left join lateral (
    select link.lead_time_days, supplier.name from public.supplier_materials link
    join public.company_suppliers supplier on supplier.id = link.supplier_id and supplier.active
    where link.material_id = material.id and link.preferred limit 1
  ) preferred on true`;

export async function loadMaterialPlan(client: Client, projectId: string, today = new Date().toISOString().slice(0, 10)) {
  const project = Prisma.sql`${projectId}::uuid`;
  const [requirements, stock, orders, pending, levels, rules] = await Promise.all([
    client.$queryRaw<Array<Omit<MaterialPlanRow, keyof MaterialPlanLine> & { id: string; need_by: string | null }>>(Prisma.sql`
      select mr.id, mr.material_id, mr.qty::float8 as qty, mr.activity_id, mr.boq_item_id,
        (case when activity.id is null then mr.need_by when activity.actual_start is not null then activity.actual_start else activity.start_date end)::text as need_by,
        activity.activity_code, activity.title as activity_title, activity.status as activity_status,
        material.code as material_code, material.name as material_name, coalesce(preferred.lead_time_days, material.lead_time_days)::int as lead_time_days,
        preferred.name as supplier_name, unit.code as unit_code, boq.item_no as boq_item_no, material.category,
        owner.owner_id, owner.owner_name, owner.owner_source
      from public.material_requirements mr
      join public.materials material on material.id = mr.material_id
      ${leadTime}
      ${ownerOf(Prisma.sql`mr.owner_id`, project, Prisma.sql`material.category`)}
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
    client.$queryRaw<Array<{ material_id: string; qty: number }>>(Prisma.sql`
      select material_id, sum(qty)::float8 as qty from (
        select line.material_id, line.qty from public.requisition_lines line
        join public.requisitions requisition on requisition.id = line.requisition_id
        where line.project_id = ${projectId}::uuid and line.material_id is not null and requisition.status in ('Submitted', 'Approved')
        union all
        select line.material_id, line.qty from public.purchase_order_lines line
        join public.purchase_orders po on po.id = line.purchase_order_id
        where line.project_id = ${projectId}::uuid and line.material_id is not null and po.status = 'Requested'
      ) open_requests group by material_id`),
    client.$queryRaw<Array<{ material_id: string; min_qty: number; reorder_qty: number | null; alerted_at: string | null; material_code: string; material_name: string; unit_code: string | null; lead_time_days: number; supplier_name: string | null; category: string; owner_id: string | null; owner_name: string | null }>>(Prisma.sql`
      select level.material_id, level.min_qty::float8 as min_qty, level.reorder_qty::float8 as reorder_qty, level.alerted_at::text as alerted_at,
        material.code as material_code, material.name as material_name, unit.code as unit_code, material.category,
        coalesce(preferred.lead_time_days, material.lead_time_days)::int as lead_time_days, preferred.name as supplier_name,
        owner.owner_id, owner.owner_name
      from public.stock_reorder_levels level
      join public.materials material on material.id = level.material_id
      ${leadTime}
      ${ownerOf(Prisma.sql`null::uuid`, project, Prisma.sql`material.category`)}
      left join public.units unit on unit.id = material.unit_id
      where level.project_id = ${projectId}::uuid
      order by material.code`),
    loadProcurementRules(client, projectId)
  ]);
  const bufferDays = rules.buffer_days;
  const onHand = new Map(stock.map((row) => [row.material_id, row.qty]));
  const leadTimeDays = new Map([...requirements, ...levels].map((row) => [row.material_id, row.lead_time_days]));
  const plan = planMaterials(requirements, onHand, orders, { today, bufferDays, approvalDays: rules.approval_days, quoteDays: rules.quote_days, leadTimeDays, pending });
  const urgency = (status: MaterialAlert) => { const index = URGENT_MATERIAL_ALERTS.indexOf(status); return index === -1 ? URGENT_MATERIAL_ALERTS.length : index; };
  const lines: MaterialPlanRow[] = requirements.map((row) => ({ ...row, ...plan.get(row.id)! }))
    .sort((a, b) => urgency(a.status) - urgency(b.status) || (a.order_by ?? "9999").localeCompare(b.order_by ?? "9999"));

  const incoming = new Map<string, number>();
  for (const row of [...orders, ...pending]) incoming.set(row.material_id, (incoming.get(row.material_id) ?? 0) + row.qty);
  const reorderLines = planReorders(levels, onHand, incoming, requirements, { today, bufferDays, leadTimeDays });
  const reorders: ReorderRow[] = levels.map((level, index) => ({ ...reorderLines[index], material_code: level.material_code, material_name: level.material_name, unit_code: level.unit_code, lead_time_days: level.lead_time_days, supplier_name: level.supplier_name, alerted_at: level.alerted_at, category: level.category, owner_id: level.owner_id, owner_name: level.owner_name }));
  return { today, buffer_days: bufferDays, approval_days: rules.approval_days, quote_days: rules.quote_days, rules, lines, reorders };
}
