import { DEFAULT_WORK_DAYS, loadMaterialPlan, materialBlockers, Prisma, sequenceOrder, type ReadinessHold, type ReadinessLink, type SequenceItem } from "@cems/shared";

export const ACTIVITY_STATUSES = ["Not started", "In progress", "On hold", "Completed", "Cancelled"] as const;
export type ActivityStatus = typeof ACTIVITY_STATUSES[number];

export const activityProgress = (projectId: string) => Prisma.sql`
  select activity.id, activity.wbs_node_id, greatest(activity.finish_date - activity.start_date + 1, 1) as weight,
    (case
      when activity.status = 'Completed' and count(wo.id) = 0 then 100
      when count(wo.id) > 0
      then avg(case when wo.status = 'completed' then 1 when coalesce(wo.planned_quantity, 0) > 0 then least(1, wo.actual_quantity / wo.planned_quantity) else 0 end) * 100
      else coalesce(activity.percent_complete, 0) end)::float8 as percent,
    count(wo.id)::int as work_orders
  from public.schedule_activities activity
  left join public.work_orders wo on wo.activity_id = activity.id
  where activity.project_id = ${projectId}::uuid and activity.status <> 'Cancelled'
  group by activity.id`;

export const isDone = (status: string) => status === "Completed" || status === "Complete";

type Client = { $queryRaw: <T>(query: Prisma.Sql) => Promise<T> };

export async function projectWorkDays(client: Client, projectId: string) {
  const rows = await client.$queryRaw<Array<{ work_days: number[] }>>(Prisma.sql`select work_days from public.project_settings where project_id = ${projectId}::uuid`);
  return rows[0]?.work_days?.length ? rows[0].work_days : DEFAULT_WORK_DAYS;
}

export async function projectMaterialBlockers(client: Client, projectId: string) {
  return materialBlockers((await loadMaterialPlan(client, projectId)).lines);
}

export async function projectReadinessInputs(client: Client, projectId: string) {
  const [links, holds, activities, workDays, plan] = await Promise.all([
    client.$queryRaw<ReadinessLink[]>(Prisma.sql`
      select dep.predecessor_id, dep.successor_id, pred.activity_code || ' ' || pred.title as predecessor_title, pred.status as predecessor_status,
        pred.actual_start is not null as predecessor_started, pred.actual_start as predecessor_actual_start, pred.actual_finish as predecessor_actual_finish,
        dep.link_type, dep.lag_days
      from public.schedule_dependencies dep join public.schedule_activities pred on pred.id = dep.predecessor_id
      where dep.project_id = ${projectId}::uuid`),
    client.$queryRaw<ReadinessHold[]>(Prisma.sql`
      select coalesce(con.activity_id, wo.activity_id) as activity_id, con.type, con.description, con.required_for
      from public.work_order_constraints con left join public.work_orders wo on wo.id = con.work_order_id
      where con.project_id = ${projectId}::uuid and con.status = 'Open'`),
    client.$queryRaw<Array<{ id: string; code: string; start: Date; wbs_node_id: string | null }>>(Prisma.sql`
      select id, activity_code as code, start_date as start, wbs_node_id from public.schedule_activities where project_id = ${projectId}::uuid`),
    projectWorkDays(client, projectId),
    loadMaterialPlan(client, projectId)
  ]);
  return { links, holds, activities, workDays, materials: materialBlockers(plan.lines), plan };
}

export function sequenceByPackage(activities: ReadonlyArray<SequenceItem & { wbs_node_id: string | null }>, links: ReadonlyArray<{ predecessor_id: string; successor_id: string }>) {
  const packages = new Map<string, SequenceItem[]>();
  for (const activity of activities) {
    const key = activity.wbs_node_id ?? "";
    packages.set(key, [...(packages.get(key) ?? []), activity]);
  }
  return new Map([...packages.values()].flatMap((group) => [...sequenceOrder(group, links)]));
}
