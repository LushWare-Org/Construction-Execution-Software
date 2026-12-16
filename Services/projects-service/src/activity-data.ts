import { Prisma, startBlockers, type LinkType } from "@cems/shared";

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

export interface ReadinessLink {
  predecessor_id: string;
  successor_id: string;
  predecessor_title: string;
  predecessor_status: string;
  predecessor_started?: boolean;
  link_type?: LinkType;
}
export interface ReadinessHold { activity_id: string | null; type?: string; description?: string; required_for?: string }

export function readinessOf(
  activities: Array<{ id: string; status: string }>,
  links: ReadinessLink[],
  holds: ReadinessHold[]
) {
  const predecessorsOf = new Map<string, ReadinessLink[]>();
  for (const link of links) predecessorsOf.set(link.successor_id, [...(predecessorsOf.get(link.successor_id) ?? []), link]);
  const startHolds = new Map<string, ReadinessHold[]>();
  for (const hold of holds) {
    if (!hold.activity_id || (hold.required_for ?? "start") !== "start") continue;
    startHolds.set(hold.activity_id, [...(startHolds.get(hold.activity_id) ?? []), hold]);
  }
  return new Map(activities.map((activity) => {
    const predecessors = predecessorsOf.get(activity.id) ?? [];
    const waitingOn = startBlockers(predecessors.map((link) => ({
      type: link.link_type ?? "FS", title: link.predecessor_title, status: link.predecessor_status, started: Boolean(link.predecessor_started)
    })), []).map((text) => text.replace(/ must (finish|start) first \((FS|SS)\)$/, ""));
    const held = (startHolds.get(activity.id) ?? []).length > 0;
    const state = activity.status === "Cancelled" ? "Cancelled"
      : isDone(activity.status) ? "Done"
      : activity.status === "On hold" ? "On hold"
      : activity.status === "In progress" ? "In execution"
      : waitingOn.length > 0 ? "Waiting for predecessor"
      : held ? "Waiting for approval"
      : "Ready to start";
    return [activity.id, { readiness: state, waiting_on: waitingOn }];
  }));
}

export async function projectReadinessInputs(client: { $queryRaw: <T>(query: Prisma.Sql) => Promise<T> }, projectId: string) {
  const links = await client.$queryRaw<ReadinessLink[]>(Prisma.sql`
    select dep.predecessor_id, dep.successor_id, pred.activity_code || ' ' || pred.title as predecessor_title, pred.status as predecessor_status,
      pred.actual_start is not null as predecessor_started, dep.link_type
    from public.schedule_dependencies dep join public.schedule_activities pred on pred.id = dep.predecessor_id
    where dep.project_id = ${projectId}::uuid`);
  const holds = await client.$queryRaw<ReadinessHold[]>(Prisma.sql`
    select coalesce(con.activity_id, wo.activity_id) as activity_id, con.type, con.description, con.required_for
    from public.work_order_constraints con left join public.work_orders wo on wo.id = con.work_order_id
    where con.project_id = ${projectId}::uuid and con.status = 'Open'`);
  return { links, holds };
}
