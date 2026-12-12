import { calculateEarnedValue, createService, ENTITY_KEYS, entitySummary, plannedPercent, Prisma, type EarnedValueItem } from "@cems/shared";

const service = createService("reporting", 4005);
const { app, db, projectContext } = service;

const count = (rows: Array<{ count: bigint | number }>) => Number(rows[0]?.count ?? 0);

app.get("/projects/:projectId/summary", async (request, reply) => {
  const context = await projectContext(request, reply, "projects.view");
  if (!context) return;
  const projectId = context.projectId;

  const [summaries, orders, dailyLogs, constraintRow, approvals, cost, shortages, stock] = await Promise.all([
    Promise.all(ENTITY_KEYS.map(async (key) => [key, await entitySummary(db, key, projectId)] as const)),
    db.workOrder.groupBy({ by: ["status"], where: { project_id: projectId }, _count: { _all: true } }),
    db.$queryRaw<Array<{ status: string; count: bigint }>>(Prisma.sql`
      select status, count(*)::bigint as count from public.daily_logs where project_id = ${projectId}::uuid group by status
    `),
    db.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
      select count(*)::bigint as count from public.work_order_constraints where project_id = ${projectId}::uuid and status = 'Open'
    `),
    db.$queryRaw<Array<{ daily_logs: bigint; timesheets: bigint; requisitions: bigint; purchase_orders: bigint; goods_receipts: bigint; rejected_logs: bigint }>>(Prisma.sql`
      select
        (select count(*) from public.daily_logs where project_id = ${projectId}::uuid and status = 'Submitted') as daily_logs,
        (select count(*) from public.timesheets where project_id = ${projectId}::uuid and status = 'Submitted') as timesheets,
        (select count(*) from public.requisitions where project_id = ${projectId}::uuid and status = 'Submitted') as requisitions,
        (select count(*) from public.purchase_orders po where po.project_id = ${projectId}::uuid and po.status = 'Requested'
          and exists (select 1 from public.purchase_order_lines line where line.purchase_order_id = po.id)) as purchase_orders,
        (select count(*) from public.goods_receipts where project_id = ${projectId}::uuid and status = 'Draft') as goods_receipts,
        (select count(*) from public.daily_logs where project_id = ${projectId}::uuid and status = 'Rejected') as rejected_logs
    `),
    db.$queryRaw<Array<{ budget: number; committed: number; actual: number }>>(Prisma.sql`
      select
        coalesce((select sum(amount) from public.budget_lines where project_id = ${projectId}::uuid), 0)::float8 as budget,
        coalesce((select sum(remaining) from public.commitments where project_id = ${projectId}::uuid), 0)::float8 as committed,
        coalesce((select sum(amount) from public.cost_transactions where project_id = ${projectId}::uuid), 0)::float8 as actual
    `),
    db.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
      with required as (
        select material_id, sum(qty) as qty from public.material_requirements where project_id = ${projectId}::uuid group by material_id
      ), on_hand as (
        select material_id, sum(qty) as qty from public.stock_balances where project_id = ${projectId}::uuid group by material_id
      ), on_order as (
        select line.material_id, sum(greatest(line.qty - coalesce((
          select sum(receipt_line.qty_received) from public.goods_receipt_lines receipt_line
          join public.goods_receipts receipt on receipt.id = receipt_line.receipt_id and receipt.status = 'Posted'
          where receipt_line.purchase_order_line_id = line.id), 0), 0)) as qty
        from public.purchase_order_lines line
        join public.purchase_orders po on po.id = line.purchase_order_id
        where line.project_id = ${projectId}::uuid and line.material_id is not null and po.status in ('Ordered', 'In transit')
        group by line.material_id
      )
      select count(*)::bigint as count from required left join on_hand using (material_id) left join on_order using (material_id)
      where required.qty > coalesce(on_hand.qty, 0) + coalesce(on_order.qty, 0)
    `),
    db.$queryRaw<Array<{ value: number }>>(Prisma.sql`
      select coalesce(sum(qty * weighted_average_cost), 0)::float8 as value from public.stock_balances where project_id = ${projectId}::uuid and qty > 0
    `)
  ]);

  const approvalRow = approvals[0];
  return {
    entities: Object.fromEntries(summaries),
    work_orders: Object.fromEntries(orders.map((row) => [row.status, row._count._all])),
    daily_logs: Object.fromEntries(dailyLogs.map((row) => [row.status, Number(row.count)])),
    open_constraints: count(constraintRow),
    approvals: {
      daily_logs: Number(approvalRow?.daily_logs ?? 0),
      timesheets: Number(approvalRow?.timesheets ?? 0),
      requisitions: Number(approvalRow?.requisitions ?? 0),
      purchase_orders: Number(approvalRow?.purchase_orders ?? 0),
      goods_receipts: Number(approvalRow?.goods_receipts ?? 0),
      rejected_logs: Number(approvalRow?.rejected_logs ?? 0)
    },
    cost: cost[0] ?? { budget: 0, committed: 0, actual: 0 },
    material_shortages: count(shortages),
    stock_value: stock[0]?.value ?? 0
  };
});

interface ProgressOrder {
  id: string;
  code: string;
  activity: string;
  status: string;
  unit: string | null;
  planned_quantity: number | null;
  actual_quantity: number;
  planned_start: Date | null;
  planned_finish: Date | null;
  wbs_node_id: string | null;
  wbs_code: string | null;
  wbs_name: string | null;
}

const isoDay = (value: Date | null) => value ? value.toISOString().slice(0, 10) : null;

function orderPercent(order: ProgressOrder) {
  if (order.status === "completed") return 1;
  if (!order.planned_quantity || order.planned_quantity <= 0) return 0;
  return Math.min(1, order.actual_quantity / order.planned_quantity);
}

function spread(orders: ProgressOrder[], fallback: { start: Date | null; finish: Date | null } = { start: null, finish: null }) {
  const starts = orders.map((order) => order.planned_start).filter((value): value is Date => Boolean(value)).map((value) => value.getTime());
  const finishes = orders.map((order) => order.planned_finish).filter((value): value is Date => Boolean(value)).map((value) => value.getTime());
  const start = fallback.start ?? (starts.length ? new Date(Math.min(...starts)) : null);
  const finish = fallback.finish ?? (finishes.length ? new Date(Math.max(...finishes)) : null);
  return { start: isoDay(start), finish: isoDay(finish) };
}

const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

app.get("/projects/:projectId/progress", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.view");
  if (!context) return;
  const projectId = context.projectId;
  const today = new Date().toISOString().slice(0, 10);

  const [orders, wbsNodes, budgets, actual, weekly] = await Promise.all([
    db.$queryRaw<ProgressOrder[]>(Prisma.sql`
      select wo.id, wo.code, wo.activity, wo.status, wo.unit, wo.planned_quantity::float8 as planned_quantity, wo.actual_quantity::float8 as actual_quantity,
        coalesce(wo.planned_start, activity.start_date) as planned_start, coalesce(wo.planned_finish, activity.finish_date) as planned_finish,
        coalesce(wo.wbs_node_id, activity.wbs_node_id) as wbs_node_id, wbs.code as wbs_code, wbs.name as wbs_name
      from public.work_orders wo
      left join public.schedule_activities activity on activity.id = wo.activity_id
      left join public.wbs_nodes wbs on wbs.id = coalesce(wo.wbs_node_id, activity.wbs_node_id)
      where wo.project_id = ${projectId}::uuid order by wbs.path nulls last, wo.code
    `),
    db.$queryRaw<Array<{ id: string; code: string; name: string; planned_start: Date | null; planned_finish: Date | null }>>(Prisma.sql`
      select id, code, name, planned_start, planned_finish from public.wbs_nodes where project_id = ${projectId}::uuid order by path
    `),
    db.$queryRaw<Array<{ wbs_node_id: string | null; amount: number }>>(Prisma.sql`
      select wbs_node_id, sum(amount)::float8 as amount from public.budget_lines where project_id = ${projectId}::uuid group by wbs_node_id
    `),
    db.$queryRaw<Array<{ amount: number }>>(Prisma.sql`select coalesce(sum(amount), 0)::float8 as amount from public.cost_transactions where project_id = ${projectId}::uuid`),
    db.$queryRaw<Array<{ week: Date; qty: number; labour_hours: number; logs: bigint }>>(Prisma.sql`
      with logs as (
        select dl.id, date_trunc('week', dl.log_date)::date as week
        from public.daily_logs dl
        where dl.project_id = ${projectId}::uuid and dl.status = 'Approved' and dl.log_date >= current_date - 84
      ), qty as (
        select q.daily_log_id, sum(q.qty) as qty from public.daily_log_quantities q join logs on logs.id = q.daily_log_id group by q.daily_log_id
      ), hours as (
        select l.daily_log_id, sum(l.regular_hours + l.ot_hours) as hours from public.daily_log_labour l join logs on logs.id = l.daily_log_id group by l.daily_log_id
      )
      select logs.week, coalesce(sum(qty.qty), 0)::float8 as qty, coalesce(sum(hours.hours), 0)::float8 as labour_hours, count(*)::bigint as logs
      from logs
      left join qty on qty.daily_log_id = logs.id
      left join hours on hours.daily_log_id = logs.id
      group by logs.week order by logs.week
    `)
  ]);

  const projectSpread = spread(orders);
  const projectPercent = average(orders.map(orderPercent));
  const budgetByWbs = new Map(budgets.map((row) => [row.wbs_node_id, row.amount]));

  const wbs = wbsNodes.map((node) => {
    const nodeOrders = orders.filter((order) => order.wbs_node_id === node.id);
    const dates = spread(nodeOrders, { start: node.planned_start, finish: node.planned_finish });
    return {
      id: node.id, code: node.code, name: node.name,
      work_orders: nodeOrders.length,
      percent_complete: nodeOrders.length ? average(nodeOrders.map(orderPercent)) : 0,
      planned_percent: plannedPercent(dates.start, dates.finish, today),
      budget: budgetByWbs.get(node.id) ?? 0,
      planned_start: dates.start,
      planned_finish: dates.finish
    };
  }).filter((node) => node.work_orders > 0 || node.budget > 0);

  const items: EarnedValueItem[] = wbs.filter((node) => node.budget > 0).map((node) => ({ budget: node.budget, percentComplete: node.percent_complete, plannedPercent: node.planned_percent }));
  const unallocated = budgetByWbs.get(null) ?? 0;
  if (unallocated > 0) items.push({ budget: unallocated, percentComplete: projectPercent, plannedPercent: plannedPercent(projectSpread.start, projectSpread.finish, today) });

  return {
    as_of: today,
    percent_complete: projectPercent,
    planned_percent: plannedPercent(projectSpread.start, projectSpread.finish, today),
    planned_start: projectSpread.start,
    planned_finish: projectSpread.finish,
    earned_value: calculateEarnedValue(items, actual[0]?.amount ?? 0),
    wbs,
    work_orders: orders.map((order) => ({
      ...order,
      planned_start: isoDay(order.planned_start),
      planned_finish: isoDay(order.planned_finish),
      percent_complete: orderPercent(order),
      planned_percent: plannedPercent(isoDay(order.planned_start), isoDay(order.planned_finish), today)
    })),
    weekly: weekly.map((row) => ({ week: isoDay(row.week), qty: row.qty, labour_hours: row.labour_hours, logs: Number(row.logs) }))
  };
});

await service.start();
