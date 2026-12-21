import { z } from "zod";
import { activityReadiness, blockersFor, finishBlockers, finishFromDuration, nextWorkingDay, Prisma, recentlyUnblocked, startBlockers, URGENT_MATERIAL_ALERTS, type ClearedEvent, type LinkType, type Service } from "@cems/shared";
import { ACTIVITY_STATUSES, activityProgress, isDone, projectMaterialBlockers, projectReadinessInputs, projectWorkDays, sequenceByPackage } from "./activity-data.js";

type Tx = Prisma.TransactionClient;
type Client = Tx | Service["db"];

const idParamsSchema = z.object({ projectId: z.uuid(), id: z.uuid() });
const listQuerySchema = z.object({ wbs_node_id: z.uuid().optional() });
const isoDate = z.iso.date();

const resourceSchema = z.object({
  resource_type: z.enum(["labour", "equipment", "material"]),
  resource_id: z.uuid().nullable().optional(),
  description: z.string().trim().max(200).optional(),
  quantity: z.number().finite().min(0).max(1e9),
  unit: z.string().trim().max(30).nullable().optional()
}).refine((value) => value.resource_id || value.description, "Choose a resource or describe it");

const baseSchema = z.object({
  activity_code: z.string().trim().regex(/^[A-Za-z0-9._-]{1,40}$/, "Activity ID may use letters, numbers, . _ -").or(z.literal("")).optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).optional(),
  wbs_node_id: z.uuid({ error: "Choose a WBS work package" }),
  location_id: z.uuid().nullable().optional(),
  start_date: isoDate,
  duration_days: z.number().int().min(0).max(3650),
  actual_start: isoDate.nullable().optional(),
  actual_finish: isoDate.nullable().optional(),
  percent_complete: z.number().min(0).max(100).optional(),
  responsible_user_id: z.uuid().nullable().optional(),
  status: z.enum(ACTIVITY_STATUSES).optional(),
  resources: z.array(resourceSchema).max(100).optional()
});
const patchSchema = baseSchema.partial().extend({ override_reason: z.string().trim().min(5).max(500).optional() })
  .refine((value) => Object.keys(value).some((key) => key !== "override_reason"), "Provide at least one field to update");
type ActivityInput = z.infer<typeof baseSchema>;

class ActivityError extends Error {
  constructor(readonly status: number, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}

async function dependencyBlockers(client: Client, projectId: string, activityId: string, stage: "start" | "finish", on: string, workDays: readonly number[]) {
  const predecessors = await client.$queryRaw<Array<{ type: LinkType; title: string; status: string; started: boolean; lagDays: number; actualStart: string | null; actualFinish: string | null }>>(Prisma.sql`
    select dep.link_type as type, concat_ws(' ', pred.activity_code, pred.title) as title, pred.status, pred.actual_start is not null as started,
      dep.lag_days as "lagDays", pred.actual_start::text as "actualStart", pred.actual_finish::text as "actualFinish"
    from public.schedule_dependencies dep join public.schedule_activities pred on pred.id = dep.predecessor_id
    where dep.successor_id = ${activityId}::uuid`);
  const holds = await client.$queryRaw<Array<{ type: string; description: string }>>(Prisma.sql`
    select type, description from public.work_order_constraints
    where activity_id = ${activityId}::uuid and status = 'Open' and required_for = ${stage}`);
  if (stage === "finish") return finishBlockers(predecessors, holds, { on, workDays });
  const materials = (await projectMaterialBlockers(client, projectId)).get(activityId) ?? [];
  return [...startBlockers(predecessors, holds, { on, workDays }), ...materials.map((blocker) => `Material not on site: ${blocker.text}`)];
}

const day = (value: Date | string | null | undefined) => value ? new Date(value).toISOString().slice(0, 10) : null;
const todayIso = () => new Date().toISOString().slice(0, 10);
const shiftDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

interface Lifecycle { status: string; actual_start: string | null; actual_finish: string | null; start_date: string }

export function applyLifecycle(next: Lifecycle, previousStatus: string | null, today = todayIso()): Lifecycle {
  const result = { ...next };
  if (result.actual_start && result.actual_start > today) throw new ActivityError(400, "Actual start cannot be in the future");
  if (result.actual_finish && result.actual_finish > today) throw new ActivityError(400, "Actual finish cannot be in the future");
  if (result.actual_finish && !result.actual_start) throw new ActivityError(400, "Enter the actual start before the actual finish");
  if (result.actual_start && result.actual_finish && result.actual_finish < result.actual_start) throw new ActivityError(400, "Actual finish must be on or after actual start");
  const statusChanged = result.status !== previousStatus;
  if (statusChanged && result.status === "In progress" && !result.actual_start) result.actual_start = today;
  if (statusChanged && result.status === "Completed") {
    result.actual_start ??= result.start_date <= today ? result.start_date : today;
    result.actual_finish ??= today;
  }
  if (result.status === "Not started" && (result.actual_start || result.actual_finish)) {
    if (statusChanged) throw new ActivityError(400, "Clear the actual dates before setting the activity back to Not started");
    result.status = result.actual_finish ? "Completed" : "In progress";
  }
  if (result.actual_finish && result.status !== "Completed" && result.status !== "Cancelled") result.status = "Completed";
  if ((result.status === "In progress" || result.status === "Completed") && !result.actual_start) result.actual_start = result.start_date <= today ? result.start_date : today;
  if (result.status === "Completed" && !result.actual_finish) result.actual_finish = today;
  return result;
}

async function checkWbsAndLocation(client: Client, projectId: string, wbsNodeId: string | null, locationId: string | null, newLink: boolean) {
  if (wbsNodeId) {
    const rows = await client.$queryRaw<Array<{ status: string; type: string }>>(Prisma.sql`select status, type from public.wbs_nodes where id = ${wbsNodeId}::uuid and project_id = ${projectId}::uuid`);
    if (!rows[0]) throw new ActivityError(400, "WBS item not found in this project");
    if (newLink && rows[0].type === "phase") throw new ActivityError(400, "Activities belong to a work package, not a phase. Choose (or add) a package under this phase.");
    if (newLink && rows[0].status === "Cancelled") throw new ActivityError(400, "This WBS item is cancelled; new activities cannot be added to it");
  }
  if (!locationId) return;
  const location = await client.$queryRaw<Array<{ id: string }>>(Prisma.sql`select id from public.locations where id = ${locationId}::uuid and project_id = ${projectId}::uuid`);
  if (!location[0]) throw new ActivityError(400, "Location not found in this project");
  if (!wbsNodeId) return;
  const coverage = await client.$queryRaw<Array<{ restricted: boolean; covered: boolean }>>(Prisma.sql`
    select exists(select 1 from public.wbs_node_locations where wbs_node_id = ${wbsNodeId}::uuid) as restricted,
      exists(
        select 1 from public.wbs_node_locations link
        join public.locations covered on covered.id = link.location_id
        join public.locations chosen on chosen.id = ${locationId}::uuid
        where link.wbs_node_id = ${wbsNodeId}::uuid and chosen.path operator(public.<@) covered.path
      ) as covered`);
  if (coverage[0]?.restricted && !coverage[0].covered) throw new ActivityError(400, "Choose a location covered by the activity's WBS package (or a zone inside one)");
}

async function checkResources(client: Client, resources: ActivityInput["resources"]) {
  for (const resource of resources ?? []) {
    if (!resource.resource_id) continue;
    const table = resource.resource_type === "labour" ? "trades" : resource.resource_type === "equipment" ? "company_equipment" : "materials";
    const rows = await client.$queryRaw<Array<{ ok: boolean }>>(Prisma.sql`select exists(select 1 from ${Prisma.raw(`public.${table}`)} where id = ${resource.resource_id}::uuid) as ok`);
    if (!rows[0]?.ok) throw new ActivityError(400, `A ${resource.resource_type} resource was not found`);
  }
}

async function saveResources(tx: Tx, projectId: string, activityId: string, resources: NonNullable<ActivityInput["resources"]>) {
  await tx.$executeRaw(Prisma.sql`delete from public.activity_resources where activity_id = ${activityId}::uuid`);
  for (const resource of resources) {
    await tx.$executeRaw(Prisma.sql`
      insert into public.activity_resources (project_id, activity_id, resource_type, resource_id, description, quantity, unit)
      values (${projectId}::uuid, ${activityId}::uuid, ${resource.resource_type}, ${resource.resource_id ?? null}::uuid, ${resource.description ?? ""}, ${resource.quantity}, ${resource.unit || null})`);
  }
  await tx.$executeRaw(Prisma.sql`delete from public.material_requirements where activity_id = ${activityId}::uuid and from_schedule`);
  await tx.$executeRaw(Prisma.sql`
    insert into public.material_requirements (project_id, activity_id, material_id, qty, from_schedule)
    select ${projectId}::uuid, ${activityId}::uuid, resource.resource_id, sum(resource.quantity), true
    from public.activity_resources resource
    where resource.activity_id = ${activityId}::uuid and resource.resource_type = 'material' and resource.resource_id is not null
      and not exists (select 1 from public.material_requirements manual where manual.activity_id = ${activityId}::uuid and manual.material_id = resource.resource_id)
    group by resource.resource_id`);
}

const auditKeys = ["activity_code", "title", "description", "wbs_node_id", "location_id", "start_date", "finish_date", "duration_days", "actual_start", "actual_finish", "percent_complete", "responsible_user_id", "status"] as const;

async function snapshot(client: Client, id: string) {
  const rows = await client.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    select activity_code, title, description, wbs_node_id, location_id, start_date::text, finish_date::text, duration_days,
      actual_start::text, actual_finish::text, percent_complete::float8 as percent_complete, responsible_user_id, status, project_id,
      (select count(*)::int from public.activity_resources where activity_id = ${id}::uuid) as resources
    from public.schedule_activities where id = ${id}::uuid`);
  return rows[0] ?? null;
}

async function audit(tx: Tx, projectId: string, id: string, label: string, eventType: string, changes: object, actorId: string) {
  await tx.auditEvent.create({ data: { project_id: projectId, entity: "schedule_activities", entity_id: id, entity_label: label, event_type: eventType, changes: changes as Prisma.InputJsonValue, actor_id: actorId } });
}

function registerSelect(projectId: string, filter: Prisma.Sql = Prisma.empty) {
  return Prisma.sql`
    with act as (${activityProgress(projectId)})
    select activity.id, activity.activity_code, activity.title, activity.description, activity.wbs_node_id, wbs.code as wbs_code, wbs.name as wbs_name,
      activity.location_id, location.code as location_code, location.name as location_name,
      activity.start_date, activity.finish_date, activity.duration_days, activity.actual_start, activity.actual_finish, activity.status,
      coalesce(act.percent, 0) as percent, coalesce(act.work_orders, 0) as work_orders, activity.percent_complete::float8 as percent_complete,
      activity.responsible_user_id, coalesce(nullif(person.full_name, ''), person.email, activity.responsible) as responsible_name,
      (select count(*)::int from public.activity_resources resource where resource.activity_id = activity.id) as resources
    from public.schedule_activities activity
    left join act on act.id = activity.id
    left join public.wbs_nodes wbs on wbs.id = activity.wbs_node_id
    left join public.locations location on location.id = activity.location_id
    left join public.users person on person.id = activity.responsible_user_id
    where activity.project_id = ${projectId}::uuid ${filter}
    order by activity.start_date, activity.activity_code`;
}

type RegisterRow = { id: string; status: string; start_date: Date; finish_date: Date; actual_start: Date | null; actual_finish: Date | null } & Record<string, unknown>;

async function withReadiness(client: Client, projectId: string, rows: RegisterRow[]) {
  const { links, holds, activities, workDays, materials } = await projectReadinessInputs(client, projectId);
  const today = todayIso();
  const readiness = activityReadiness(rows, links, holds, { today, workDays, materials });
  const sequence = sequenceByPackage(activities, links);
  return rows.map((row) => {
    const start = day(row.start_date)!;
    const finish = day(row.finish_date)!;
    const open = !isDone(row.status) && row.status !== "Cancelled";
    return {
      ...row,
      start_date: start, finish_date: finish, actual_start: day(row.actual_start), actual_finish: day(row.actual_finish),
      late: open && (finish < today || (!row.actual_start && start < today)),
      ...readiness.get(row.id)!,
      ...sequence.get(row.id)
    };
  });
}

export function registerActivityRoutes(service: Service) {
  const { app, db, projectContext } = service;

  async function inTransaction<T>(reply: { code: (status: number) => { send: (body: unknown) => unknown } }, work: (tx: Tx) => Promise<T>) {
    try {
      return await db.$transaction(work);
    } catch (error) {
      if (error instanceof ActivityError) { reply.code(error.status).send({ error: error.message, ...error.extra }); return undefined; }
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || JSON.stringify(error.meta ?? {}).includes("23505"))) {
        reply.code(409).send({ error: "That activity ID is already used in this project" }); return undefined;
      }
      throw error;
    }
  }

  app.get("/projects/:projectId/activities", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.view");
    if (!context) return;
    const query = listQuerySchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: "Invalid activity filter" });
    const filter = query.data.wbs_node_id
      ? Prisma.sql`and activity.wbs_node_id in (
          select below.id from public.wbs_nodes below join public.wbs_nodes root on root.id = ${query.data.wbs_node_id}::uuid
          where below.project_id = ${context.projectId}::uuid and below.path operator(public.<@) root.path)`
      : Prisma.empty;
    const rows = await db.$queryRaw<RegisterRow[]>(registerSelect(context.projectId, filter));
    return withReadiness(db, context.projectId, rows);
  });

  app.get("/projects/:projectId/readiness-summary", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.view");
    if (!context) return;
    const today = todayIso();
    const since = shiftDays(today, -7);
    const weekEnd = shiftDays(today, 7);
    const [inputs, rows, holdsCleared, deliveries] = await Promise.all([
      projectReadinessInputs(db, context.projectId),
      db.$queryRaw<Array<{ id: string; code: string; title: string; status: string; start: string; wbs_code: string | null }>>(Prisma.sql`
        select activity.id, activity.activity_code as code, activity.title, activity.status, activity.start_date::text as start, wbs.code as wbs_code
        from public.schedule_activities activity left join public.wbs_nodes wbs on wbs.id = activity.wbs_node_id
        where activity.project_id = ${context.projectId}::uuid`),
      db.$queryRaw<ClearedEvent[]>(Prisma.sql`
        select coalesce(con.activity_id, wo.activity_id) as activity_id, con.updated_at as "on", con.type || ' cleared: ' || con.description as text
        from public.work_order_constraints con left join public.work_orders wo on wo.id = con.work_order_id
        where con.project_id = ${context.projectId}::uuid and con.status = 'Cleared' and con.required_for = 'start'
          and coalesce(con.activity_id, wo.activity_id) is not null and con.updated_at >= ${since}::date`),
      db.$queryRaw<ClearedEvent[]>(Prisma.sql`
        select distinct req.activity_id, receipt.posted_at as "on", material.name || ' delivered' as text
        from public.goods_receipts receipt
        join public.goods_receipt_lines line on line.receipt_id = receipt.id
        join public.purchase_order_lines po_line on po_line.id = line.purchase_order_line_id
        join public.material_requirements req on req.project_id = receipt.project_id and req.material_id = po_line.material_id and req.activity_id is not null
        join public.materials material on material.id = req.material_id
        where receipt.project_id = ${context.projectId}::uuid and receipt.status = 'Posted' and receipt.posted_at >= ${since}::date`)
    ]);
    const readiness = activityReadiness(rows, inputs.links, inputs.holds, { today, workDays: inputs.workDays, materials: inputs.materials });
    const unblocked = recentlyUnblocked(readiness, inputs.links, [...holdsCleared, ...deliveries], { since, today, workDays: inputs.workDays });
    const item = (row: typeof rows[number]) => ({ id: row.id, code: row.code, title: row.title, wbs_code: row.wbs_code, start: row.start });
    const byStart = (a: typeof rows[number], b: typeof rows[number]) => a.start.localeCompare(b.start) || a.code.localeCompare(b.code, undefined, { numeric: true });
    const stateOf = (row: typeof rows[number]) => readiness.get(row.id)!;
    const readyThisWeek = rows.filter((row) => stateOf(row).readiness === "Ready to start" && row.start <= weekEnd).sort(byStart);
    const blockedThisWeek = rows.filter((row) => stateOf(row).readiness.startsWith("Waiting") && row.start <= weekEnd).sort(byStart);
    const recent = rows.filter((row) => unblocked.has(row.id)).sort((a, b) => unblocked.get(b.id)!.on.localeCompare(unblocked.get(a.id)!.on));
    const count = (state: string) => rows.filter((row) => stateOf(row).readiness === state).length;
    const alerts = (statuses: readonly string[]) => inputs.plan.lines.filter((line) => statuses.includes(line.status)).length;
    return {
      today,
      counts: { ready: count("Ready to start"), waiting_predecessor: count("Waiting for predecessor"), waiting_material: count("Waiting for material"), waiting_approval: count("Waiting for approval"), in_execution: count("In execution") },
      ready_this_week: { total: readyThisWeek.length, items: readyThisWeek.slice(0, 10).map(item) },
      blocked_this_week: { total: blockedThisWeek.length, items: blockedThisWeek.slice(0, 10).map((row) => ({ ...item(row), readiness: stateOf(row).readiness, reason: stateOf(row).blockers[0]?.text ?? null, ready_from: stateOf(row).ready_from })) },
      recently_unblocked: { total: recent.length, items: recent.slice(0, 10).map((row) => ({ ...item(row), ...unblocked.get(row.id)! })) },
      materials: { order_now: alerts(["Too late", "Order now"]), delivery_late: alerts(["Delivery late"]), order_soon: alerts(["Order soon"]), no_date: alerts(["No date"]), to_order: alerts(URGENT_MATERIAL_ALERTS) }
    };
  });

  app.get("/projects/:projectId/activities/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.view");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid activity" });
    const rows = await db.$queryRaw<RegisterRow[]>(registerSelect(context.projectId, Prisma.sql`and activity.id = ${params.data.id}::uuid`));
    if (!rows[0]) return reply.code(404).send({ error: "Activity not found" });
    const [activity] = await withReadiness(db, context.projectId, rows);
    const resources = await db.$queryRaw(Prisma.sql`
      select resource.id, resource.resource_type, resource.resource_id, resource.description, resource.quantity::float8 as quantity, resource.unit,
        coalesce(trade.name, equipment.name, material.name) as resource_name
      from public.activity_resources resource
      left join public.trades trade on resource.resource_type = 'labour' and trade.id = resource.resource_id
      left join public.company_equipment equipment on resource.resource_type = 'equipment' and equipment.id = resource.resource_id
      left join public.materials material on resource.resource_type = 'material' and material.id = resource.resource_id
      where resource.activity_id = ${params.data.id}::uuid
      order by resource.resource_type, resource.created_at`);
    const linkRows = await db.$queryRaw<Array<{ id: string; link_type: LinkType; lag_days: number; direction: "predecessor" | "successor"; activity_label: string; activity_status: string; actual_start: string | null; actual_finish: string | null } & Record<string, unknown>>>(Prisma.sql`
      select dep.id, dep.link_type, dep.lag_days, location.name as location_name,
        case when dep.successor_id = ${params.data.id}::uuid then 'predecessor' else 'successor' end as direction,
        other.id as activity_id, concat_ws(' ', other.activity_code, other.title) as activity_label, other.status as activity_status,
        other.actual_start::text as actual_start, other.actual_finish::text as actual_finish
      from public.schedule_dependencies dep
      join public.schedule_activities other on other.id = case when dep.successor_id = ${params.data.id}::uuid then dep.predecessor_id else dep.successor_id end
      left join public.locations location on location.id = dep.location_id
      where dep.successor_id = ${params.data.id}::uuid or dep.predecessor_id = ${params.data.id}::uuid
      order by direction, other.start_date`);
    const days = await projectWorkDays(db, context.projectId);
    const links = linkRows.map(({ actual_start, actual_finish, ...link }) => {
      if (link.direction !== "predecessor") return { ...link, waiting: null };
      const predecessor = { type: link.link_type, title: link.activity_label, status: link.activity_status, started: Boolean(actual_start), lagDays: link.lag_days, actualStart: actual_start, actualFinish: actual_finish };
      const blocker = blockersFor(link.link_type === "FF" || link.link_type === "SF" ? "finish" : "start", [predecessor], [], { on: todayIso(), workDays: days })[0];
      return { ...link, waiting: blocker?.text ?? null };
    });
    const holdPoints = await db.$queryRaw(Prisma.sql`
      select con.id, con.type, con.description, con.required_for, con.due_date::text as due_date, con.status, con.source_entity,
        coalesce(inspection.title, issue.title) as source_title, con.work_order_id, wo.code as work_order_code
      from public.work_order_constraints con
      left join public.work_orders wo on wo.id = con.work_order_id
      left join public.inspections inspection on con.source_entity = 'inspections' and inspection.id = con.source_id
      left join public.site_issues issue on con.source_entity = 'site_issues' and issue.id = con.source_id
      where con.activity_id = ${params.data.id}::uuid or wo.activity_id = ${params.data.id}::uuid
      order by (con.status = 'Open') desc, con.due_date nulls last, con.created_at`);
    return { ...activity, resource_lines: resources, links, hold_points: holdPoints };
  });

  app.post("/projects/:projectId/activities", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.create");
    if (!context) return;
    const parsed = baseSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid activity" });
    const input = parsed.data;
    const id = await inTransaction(reply, async (tx) => {
      await checkWbsAndLocation(tx, context.projectId, input.wbs_node_id ?? null, input.location_id ?? null, true);
      await checkResources(tx, input.resources);
      const days = await projectWorkDays(tx, context.projectId);
      const start = nextWorkingDay(input.start_date, days);
      const finish = finishFromDuration(start, input.duration_days, days);
      const life = applyLifecycle({ status: input.status ?? "Not started", actual_start: input.actual_start ?? null, actual_finish: input.actual_finish ?? null, start_date: start }, null);
      const rows = await tx.$queryRaw<Array<{ id: string; activity_code: string }>>(Prisma.sql`
        insert into public.schedule_activities (project_id, activity_code, title, description, wbs_node_id, location_id, start_date, finish_date, duration_days,
          actual_start, actual_finish, percent_complete, responsible_user_id, status, created_by, updated_by)
        values (${context.projectId}::uuid, ${input.activity_code || null}, ${input.title}, ${input.description ?? ""}, ${input.wbs_node_id ?? null}::uuid, ${input.location_id ?? null}::uuid,
          ${start}::date, ${finish}::date, ${input.duration_days}, ${life.actual_start}::date, ${life.actual_finish}::date,
          ${life.status === "Completed" ? 100 : input.percent_complete ?? 0}, ${input.responsible_user_id ?? null}::uuid, ${life.status}, ${context.userId}::uuid, ${context.userId}::uuid)
        returning id, activity_code`);
      await saveResources(tx, context.projectId, rows[0].id, input.resources ?? []);
      await audit(tx, context.projectId, rows[0].id, `${rows[0].activity_code} ${input.title}`, "created", (await snapshot(tx, rows[0].id)) ?? {}, context.userId);
      return rows[0].id;
    });
    if (!id) return;
    const rows = await db.$queryRaw<RegisterRow[]>(registerSelect(context.projectId, Prisma.sql`and activity.id = ${id}::uuid`));
    return reply.code(201).send((await withReadiness(db, context.projectId, rows))[0]);
  });

  app.patch("/projects/:projectId/activities/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.edit");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    const parsed = patchSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: parsed.success ? "Invalid activity" : parsed.error.issues[0]?.message ?? "Invalid activity" });
    const input = parsed.data;
    const done = await inTransaction(reply, async (tx) => {
      await tx.$queryRaw(Prisma.sql`select 1 from public.schedule_activities where id = ${params.data.id}::uuid for update`);
      const before = await snapshot(tx, params.data.id);
      if (!before || before.project_id !== context.projectId) throw new ActivityError(404, "Activity not found");
      const wbsNodeId = input.wbs_node_id !== undefined ? input.wbs_node_id : before.wbs_node_id as string | null;
      const locationId = input.location_id !== undefined ? input.location_id : before.location_id as string | null;
      if (input.wbs_node_id !== undefined || input.location_id !== undefined) await checkWbsAndLocation(tx, context.projectId, wbsNodeId, locationId, input.wbs_node_id !== undefined && input.wbs_node_id !== before.wbs_node_id);
      if (input.resources) await checkResources(tx, input.resources);
      const days = await projectWorkDays(tx, context.projectId);
      const start = input.start_date ? nextWorkingDay(input.start_date, days) : String(before.start_date);
      const duration = input.duration_days ?? Number(before.duration_days);
      const finish = input.start_date !== undefined || input.duration_days !== undefined ? finishFromDuration(start, duration, days) : String(before.finish_date);
      const life = applyLifecycle({
        status: input.status ?? String(before.status),
        actual_start: input.actual_start !== undefined ? input.actual_start : before.actual_start as string | null,
        actual_finish: input.actual_finish !== undefined ? input.actual_finish : before.actual_finish as string | null,
        start_date: start
      }, String(before.status));
      const blockers = [
        ...(!before.actual_start && life.actual_start && !["In progress", "Completed"].includes(String(before.status)) ? await dependencyBlockers(tx, context.projectId, params.data.id, "start", life.actual_start, days) : []),
        ...(!before.actual_finish && life.actual_finish && before.status !== "Completed" ? await dependencyBlockers(tx, context.projectId, params.data.id, "finish", life.actual_finish, days) : [])
      ];
      if (blockers.length > 0) {
        const canOverride = context.companyAdmin || context.permissions.includes("schedule_activities.approve");
        if (!input.override_reason || !canOverride) {
          throw new ActivityError(409, `This activity is blocked: ${blockers.join("; ")}`, {
            blockers, can_override: canOverride, ...(input.override_reason && !canOverride ? { error: "Only users with schedule approval rights can override a blocked activity" } : {})
          });
        }
      }
      const workOrders = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`select count(*)::int as count from public.work_orders where activity_id = ${params.data.id}::uuid`);
      const percent = workOrders[0].count > 0 ? before.percent_complete : life.status === "Completed" ? 100 : input.percent_complete ?? before.percent_complete;
      await tx.$executeRaw(Prisma.sql`
        update public.schedule_activities set
          activity_code = ${input.activity_code || String(before.activity_code)}, title = ${input.title ?? String(before.title)},
          description = ${input.description ?? String(before.description ?? "")}, wbs_node_id = ${wbsNodeId}::uuid, location_id = ${locationId}::uuid,
          start_date = ${start}::date, finish_date = ${finish}::date, duration_days = ${duration},
          actual_start = ${life.actual_start}::date, actual_finish = ${life.actual_finish}::date, percent_complete = ${percent as number | null},
          responsible_user_id = ${input.responsible_user_id !== undefined ? input.responsible_user_id : before.responsible_user_id as string | null}::uuid,
          status = ${life.status}, updated_by = ${context.userId}::uuid, updated_at = now()
        where id = ${params.data.id}::uuid`);
      if (input.resources) await saveResources(tx, context.projectId, params.data.id, input.resources);
      const after = (await snapshot(tx, params.data.id))!;
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const key of [...auditKeys, "resources"] as const) {
        if (JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)) changes[key] = { from: before[key] ?? null, to: after[key] ?? null };
      }
      if (Object.keys(changes).length > 0) {
        const eventType = changes.status ? `status_${String(after.status).toLowerCase().replaceAll(" ", "_")}` : "updated";
        await audit(tx, context.projectId, params.data.id, `${String(after.activity_code)} ${String(after.title)}`, eventType, changes, context.userId);
      }
      if (blockers.length > 0) {
        await audit(tx, context.projectId, params.data.id, `${String(after.activity_code)} ${String(after.title)}`, "dependency_override", { blockers, reason: input.override_reason }, context.userId);
      }
      return true;
    });
    if (!done) return;
    const rows = await db.$queryRaw<RegisterRow[]>(registerSelect(context.projectId, Prisma.sql`and activity.id = ${params.data.id}::uuid`));
    return (await withReadiness(db, context.projectId, rows))[0];
  });

  app.delete("/projects/:projectId/activities/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.delete");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid activity" });
    const before = await snapshot(db, params.data.id);
    if (!before || before.project_id !== context.projectId) return reply.code(404).send({ error: "Activity not found" });
    const linked = await db.$queryRaw<Array<{ work_orders: number; constraints: number }>>(Prisma.sql`
      select (select count(*)::int from public.work_orders where activity_id = ${params.data.id}::uuid) as work_orders,
        (select count(*)::int from public.work_order_constraints where activity_id = ${params.data.id}::uuid) as constraints`);
    const { work_orders: workOrders, constraints } = linked[0];
    if (workOrders > 0 || constraints > 0) {
      const parts = [workOrders ? `${workOrders} work order${workOrders === 1 ? "" : "s"}` : "", constraints ? `${constraints} hold point${constraints === 1 ? "" : "s"}` : ""].filter(Boolean);
      return reply.code(409).send({ error: `This activity is used by ${parts.join(" and ")}. Set it to Cancelled instead.` });
    }
    const done = await inTransaction(reply, async (tx) => {
      await audit(tx, context.projectId, params.data.id, `${String(before.activity_code)} ${String(before.title)}`, "deleted", before, context.userId);
      await tx.$executeRaw(Prisma.sql`delete from public.schedule_activities where id = ${params.data.id}::uuid`);
      return true;
    });
    if (!done) return;
    return reply.code(204).send();
  });
}
