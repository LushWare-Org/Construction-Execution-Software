import { z } from "zod";
import { activityReadiness, blockersFor, loadMaterialPlan, materialBlockers, Prisma, rollupWbsProgress, sequenceOrder, type ProgressMethod, type Service } from "@cems/shared";
import { activityProgress, projectWorkDays } from "./activity-data.js";

const projectParamsSchema = z.object({ projectId: z.uuid() });
const idParamsSchema = z.object({ projectId: z.uuid(), id: z.uuid() });
const optionalDate = z.iso.date().nullable().optional();

const locationSchema = z.object({
  parent_id: z.uuid().nullable().optional(),
  code: z.string().trim().regex(/^[A-Za-z0-9_-]+$/).max(100),
  name: z.string().trim().min(1).max(200),
  type: z.enum(["site", "building", "level", "zone"])
});
const locationPatchSchema = locationSchema.partial().refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");

const wbsCodeSchema = z.string().trim().max(100).regex(/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/, "Code may use letters, numbers, - _ and dots between parts");
const wbsBaseSchema = z.object({
  parent_id: z.uuid().nullable().optional(),
  location_ids: z.array(z.uuid()).max(100).optional(),
  responsible_user_id: z.uuid().nullable().optional(),
  responsible_department: z.string().trim().max(200).nullable().optional(),
  code: wbsCodeSchema.or(z.literal("")).optional(),
  name: z.string().trim().min(1).max(200),
  type: z.enum(["phase", "package", "subpackage", "area"]),
  description: z.string().trim().max(4000).optional(),
  priority: z.enum(["Low", "Normal", "High", "Critical"]).optional(),
  remarks: z.string().trim().max(4000).optional(),
  progress_weight: z.number().positive().max(999999).nullable().optional(),
  planned_start: optionalDate,
  planned_finish: optionalDate,
  status: z.enum(["Not started", "In progress", "On hold", "Completed", "Cancelled"]).optional()
});
const datesInOrder = (value: { planned_start?: string | null; planned_finish?: string | null }) => !value.planned_start || !value.planned_finish || value.planned_finish >= value.planned_start;
const wbsSchema = wbsBaseSchema.refine(datesInOrder, "Finish date must be on or after start date");
const wbsPatchSchema = wbsBaseSchema.partial().extend({ confirm_impact: z.boolean().optional() })
  .refine((value) => Object.keys(value).some((key) => key !== "confirm_impact"), "Provide at least one field to update")
  .refine(datesInOrder, "Finish date must be on or after start date");
const duplicateSchema = z.object({ include_children: z.boolean().optional() });

type Tx = Prisma.TransactionClient;
type WbsInput = z.infer<typeof wbsBaseSchema>;

class WbsError extends Error {
  constructor(readonly status: number, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}

export function nextWbsCode(parentCode: string | null, taken: Iterable<string>) {
  const prefix = parentCode ? `${parentCode}.` : "";
  const used = new Set(taken);
  let highest = 0;
  for (const code of used) {
    if (!code.startsWith(prefix)) continue;
    const rest = code.slice(prefix.length);
    if (/^\d+$/.test(rest)) highest = Math.max(highest, Number(rest));
  }
  let next = highest + 1;
  while (used.has(`${prefix}${next}`)) next += 1;
  return `${prefix}${next}`;
}

const wbsColumns = Prisma.sql`
  node.id, node.project_id, node.parent_id, node.location_id, node.responsible_user_id, node.responsible_department,
  node.code, node.name, node.type, node.path::text as path, node.planned_start, node.planned_finish, node.status,
  node.description, node.priority, node.remarks, node.created_at, node.updated_at,
  coalesce((select array_agg(link.location_id::text order by link.created_at) from public.wbs_node_locations link where link.wbs_node_id = node.id), '{}') as location_ids,
  (select count(*)::int from public.schedule_activities activity where activity.wbs_node_id = node.id) as activities`;

type Client = Tx | Service["db"];
type WbsRow = Record<string, unknown> & { id: string; parent_id: string | null; code: string; name: string; path: string; status: string; progress_weight: number | null };

async function progressInputs(client: Client, projectId: string) {
  const [nodes, activities, budgets, holds, settings] = await Promise.all([
    client.$queryRaw<WbsRow[]>(Prisma.sql`select ${wbsColumns}, node.progress_weight::float8 as progress_weight from public.wbs_nodes node where node.project_id = ${projectId}::uuid order by node.path`),
    client.$queryRaw<Array<{ id: string; wbs_node_id: string; percent: number; duration_days: number | null; status: string; started: boolean }>>(Prisma.sql`
      with act as (${activityProgress(projectId)})
      select activity.id, activity.wbs_node_id, coalesce(act.percent, 0) as percent, activity.duration_days, activity.status, activity.actual_start is not null as started
      from public.schedule_activities activity left join act on act.id = activity.id
      where activity.project_id = ${projectId}::uuid and activity.wbs_node_id is not null`),
    client.$queryRaw<Array<{ wbs_node_id: string; amount: number }>>(Prisma.sql`
      select line.wbs_node_id, sum(line.amount)::float8 as amount
      from public.budget_lines line
      where line.project_id = ${projectId}::uuid and line.wbs_node_id is not null and line.budget_id = (
        select id from public.budgets where project_id = ${projectId}::uuid and status = 'Approved' order by version desc limit 1)
      group by line.wbs_node_id`),
    client.$queryRaw<Array<{ wbs_node_id: string; count: number }>>(Prisma.sql`
      select coalesce(held.wbs_node_id, wo.wbs_node_id) as wbs_node_id, count(*)::int as count
      from public.work_order_constraints con
      left join public.work_orders wo on wo.id = con.work_order_id
      left join public.schedule_activities held on held.id = coalesce(con.activity_id, wo.activity_id)
      where con.project_id = ${projectId}::uuid and con.status = 'Open' and coalesce(held.wbs_node_id, wo.wbs_node_id) is not null
      group by 1`),
    client.$queryRaw<Array<{ progress_method: ProgressMethod }>>(Prisma.sql`select progress_method from public.project_settings where project_id = ${projectId}::uuid`)
  ]);
  const method = settings[0]?.progress_method ?? "duration";
  const budget = new Map(budgets.map((row) => [row.wbs_node_id, row.amount]));
  const held = new Map(holds.map((row) => [row.wbs_node_id, row.count]));
  const results = rollupWbsProgress(
    nodes.map((node) => ({ id: node.id, parentId: node.parent_id, storedStatus: node.status, budget: budget.get(node.id) ?? 0, manualWeight: node.progress_weight, openHoldPoints: held.get(node.id) ?? 0 })),
    activities.map((activity) => ({ id: activity.id, nodeId: activity.wbs_node_id, percent: Number(activity.percent), durationDays: activity.duration_days, status: activity.status, started: activity.started })),
    method
  );
  return { nodes, activities, method, budget, results };
}

async function wbsWithProgress(client: Client, projectId: string, onlyId?: string) {
  const { nodes, method, results } = await progressInputs(client, projectId);
  return nodes.filter((node) => !onlyId || node.id === onlyId).map((node) => {
    const result = results.get(node.id)!;
    return {
      ...node, status: result.status, status_set: node.status, progress_percent: result.progress, progress_basis: result.basis, progress_method: method,
      activities_total: result.activities, activities_open: result.open, activities_completed: result.completed
    };
  });
}

const linkLabels: Record<string, string> = {
  schedule_activities: "activities", work_orders: "work orders", boq_items: "BOQ items", budget_lines: "budget lines",
  commitments: "commitments", cost_transactions: "cost records", daily_log_quantities: "daily log quantities",
  purchase_order_lines: "purchase order lines", requisition_lines: "requisition lines", material_requirements: "material requirements",
  subcontracts: "subcontracts", stock_transactions: "stock transactions", goods_receipt_lines: "goods receipt lines"
};

async function linkedRecords(client: Tx | Service["db"], ids: string[]) {
  if (ids.length === 0) return [];
  const tables = await client.$queryRaw<Array<{ table_name: string }>>(Prisma.sql`
    select table_name from information_schema.columns
    where table_schema = 'public' and column_name = 'wbs_node_id' and table_name not in ('wbs_node_locations')
    order by table_name`);
  const counts = await Promise.all(tables.map(async ({ table_name }) => {
    const rows = await client.$queryRaw<Array<{ count: number }>>(Prisma.sql`select count(*)::int as count from ${Prisma.raw(`public."${table_name.replaceAll('"', "")}"`)} where wbs_node_id = any(${ids}::uuid[])`);
    return { table: table_name, label: linkLabels[table_name] ?? table_name.replaceAll("_", " "), count: rows[0]?.count ?? 0 };
  }));
  return counts.filter((row) => row.count > 0);
}

async function subtreeIds(client: Tx | Service["db"], projectId: string, path: string) {
  const rows = await client.$queryRaw<Array<{ id: string }>>(Prisma.sql`select id from public.wbs_nodes where project_id = ${projectId}::uuid and path operator(public.<@) ${path}::public.ltree`);
  return rows.map((row) => row.id);
}

const auditFields = ["code", "name", "type", "parent_id", "status", "priority", "description", "remarks", "responsible_user_id", "responsible_department", "planned_start", "planned_finish", "location_ids", "progress_weight"] as const;

async function auditSnapshot(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    select node.code, node.name, node.type, node.parent_id, node.status, node.priority, node.description, node.remarks, node.responsible_user_id, node.responsible_department,
      node.planned_start::text as planned_start, node.planned_finish::text as planned_finish, node.progress_weight::float8 as progress_weight,
      coalesce((select array_agg(link.location_id::text order by link.location_id) from public.wbs_node_locations link where link.wbs_node_id = node.id), '{}') as location_ids
    from public.wbs_nodes node where node.id = ${id}::uuid`);
  return rows[0] ?? null;
}

function diff(before: Record<string, unknown>, after: Record<string, unknown>) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of auditFields) {
    if (JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)) changes[key] = { from: before[key] ?? null, to: after[key] ?? null };
  }
  return changes;
}

async function audit(tx: Tx, projectId: string, nodeId: string, label: string, eventType: string, changes: object, actorId: string) {
  await tx.auditEvent.create({ data: { project_id: projectId, entity: "wbs_nodes", entity_id: nodeId, entity_label: label, event_type: eventType, changes: changes as Prisma.InputJsonValue, actor_id: actorId } });
}

async function lockWbs(tx: Tx, projectId: string) {
  await tx.$queryRaw(Prisma.sql`select pg_advisory_xact_lock(hashtext(${`wbs:${projectId}`}))::text`);
}

async function projectCodes(tx: Tx, projectId: string) {
  const rows = await tx.$queryRaw<Array<{ code: string }>>(Prisma.sql`select code from public.wbs_nodes where project_id = ${projectId}::uuid`);
  return new Set(rows.map((row) => row.code));
}

async function nodeInfo(tx: Tx, projectId: string, id: string) {
  const rows = await tx.$queryRaw<Array<{ id: string; parent_id: string | null; code: string; path: string; depth: number; height: number }>>(Prisma.sql`
    select node.id, node.parent_id, node.code, node.path::text as path, public.nlevel(node.path) as depth,
      (select max(public.nlevel(child.path)) from public.wbs_nodes child where child.project_id = node.project_id and child.path operator(public.<@) node.path) - public.nlevel(node.path) as height
    from public.wbs_nodes node where node.id = ${id}::uuid and node.project_id = ${projectId}::uuid
  `);
  return rows[0] ?? null;
}

async function maxDepth(tx: Tx, projectId: string) {
  const rows = await tx.$queryRaw<Array<{ depth: number }>>(Prisma.sql`select wbs_max_depth as depth from public.project_settings where project_id = ${projectId}::uuid`);
  return rows[0]?.depth ?? 5;
}

async function checkLocations(tx: Tx, projectId: string, ids: string[]) {
  if (ids.length === 0) return;
  const rows = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`select count(*)::int as count from public.locations where project_id = ${projectId}::uuid and id = any(${ids}::uuid[])`);
  if (rows[0].count !== new Set(ids).size) throw new WbsError(400, "One or more locations were not found in this project");
}

async function setLocations(tx: Tx, projectId: string, nodeId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  await tx.$executeRaw(Prisma.sql`delete from public.wbs_node_locations where wbs_node_id = ${nodeId}::uuid`);
  for (const locationId of unique) {
    await tx.$executeRaw(Prisma.sql`insert into public.wbs_node_locations (project_id, wbs_node_id, location_id) values (${projectId}::uuid, ${nodeId}::uuid, ${locationId}::uuid)`);
  }
  await tx.$executeRaw(Prisma.sql`update public.wbs_nodes set location_id = ${unique[0] ?? null}::uuid where id = ${nodeId}::uuid`);
}

async function renumberDescendants(tx: Tx, projectId: string, rootPath: string, oldCode: string, newCode: string) {
  if (oldCode === newCode) return;
  const rows = await tx.$queryRaw<Array<{ id: string; code: string }>>(Prisma.sql`
    select id, code from public.wbs_nodes
    where project_id = ${projectId}::uuid and path operator(public.<@) ${rootPath}::public.ltree and path::text <> ${rootPath}
    order by public.nlevel(path)
  `);
  for (const row of rows) {
    if (!row.code.startsWith(`${oldCode}.`)) continue;
    await tx.$executeRaw(Prisma.sql`update public.wbs_nodes set code = ${newCode + row.code.slice(oldCode.length)} where id = ${row.id}::uuid`);
  }
}

async function readWbs(tx: Tx | Service["db"], projectId: string, id: string) {
  return (await wbsWithProgress(tx, projectId, id))[0];
}

function isForeignKeyError(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2003") return true;
    return JSON.stringify(error.meta ?? {}).includes("23503") || error.message.includes("foreign key");
  }
  return error instanceof Error && error.message.includes("foreign key");
}

function isUniqueError(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return true;
    return JSON.stringify(error.meta ?? {}).includes("23505") || error.message.includes("duplicate key");
  }
  return false;
}

function wbsFields(input: Partial<WbsInput>) {
  const fields: Record<string, unknown> = {};
  for (const key of ["name", "type", "description", "priority", "remarks", "status", "responsible_user_id", "progress_weight"] as const) {
    if (input[key] !== undefined) fields[key] = input[key];
  }
  if (input.responsible_department !== undefined) fields.responsible_department = input.responsible_department || null;
  if (input.planned_start !== undefined) fields.planned_start = dateValue(input.planned_start);
  if (input.planned_finish !== undefined) fields.planned_finish = dateValue(input.planned_finish);
  return fields;
}

const assignmentSchema = z.object({
  resource_type: z.enum(["worker", "crew", "equipment", "supplier", "subcontractor", "material"]),
  resource_id: z.uuid(),
  from_date: optionalDate,
  to_date: optionalDate,
  active: z.boolean().optional()
}).refine((value) => !value.from_date || !value.to_date || value.to_date >= value.from_date, "To date must be on or after from date");

function dateValue(value: string | null | undefined) {
  return value ? new Date(`${value}T00:00:00.000Z`) : value;
}

async function resourceExists(service: Service, type: z.infer<typeof assignmentSchema>["resource_type"], id: string) {
  const { db } = service;
  switch (type) {
    case "worker": return Boolean(await db.companyWorker.findUnique({ where: { id }, select: { id: true } }));
    case "crew": return Boolean(await db.companyCrew.findUnique({ where: { id }, select: { id: true } }));
    case "equipment": return Boolean(await db.companyEquipment.findUnique({ where: { id }, select: { id: true } }));
    case "supplier": return Boolean(await db.companySupplier.findUnique({ where: { id }, select: { id: true } }));
    case "subcontractor": return Boolean(await db.subcontractor.findUnique({ where: { id }, select: { id: true } }));
    case "material": return Boolean(await db.material.findUnique({ where: { id }, select: { id: true } }));
  }
}

export function registerTreeRoutes(service: Service) {
  const { app, db, projectContext } = service;

  app.get("/projects/:projectId/locations", async (request, reply) => {
    const context = await projectContext(request, reply, "locations.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select id, project_id, parent_id, code, name, type, path::text as path, created_at, updated_at
      from public.locations where project_id = ${context.projectId}::uuid order by path
    `);
  });

  app.post("/projects/:projectId/locations", async (request, reply) => {
    const context = await projectContext(request, reply, "locations.create");
    if (!context) return;
    const parsed = locationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid location", details: z.flattenError(parsed.error) });
    const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      insert into public.locations (project_id, parent_id, code, name, type)
      values (${context.projectId}::uuid, ${parsed.data.parent_id ?? null}::uuid, ${parsed.data.code}, ${parsed.data.name}, ${parsed.data.type})
      returning id, project_id, parent_id, code, name, type, path::text as path, created_at, updated_at
    `);
    return reply.code(201).send(rows[0]);
  });

  app.patch("/projects/:projectId/locations/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "locations.edit");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    const parsed = locationPatchSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid location" });
    const existing = await db.location.findFirst({ where: { id: params.data.id, project_id: context.projectId }, select: { id: true } });
    if (!existing) return reply.code(404).send({ error: "Location not found" });
    await db.location.update({ where: { id: params.data.id }, data: parsed.data });
    const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      select id, project_id, parent_id, code, name, type, path::text as path, created_at, updated_at
      from public.locations where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
    `);
    return rows[0];
  });

  app.delete("/projects/:projectId/locations/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "locations.delete");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid location" });
    const existing = await db.location.findFirst({ where: { id: params.data.id, project_id: context.projectId }, select: { id: true } });
    if (!existing) return reply.code(404).send({ error: "Location not found" });
    const children = await db.location.count({ where: { parent_id: params.data.id, project_id: context.projectId } });
    if (children > 0) return reply.code(409).send({ error: `Delete or move the ${children} location${children === 1 ? "" : "s"} under it first` });
    try {
      await db.location.delete({ where: { id: params.data.id } });
    } catch (error) {
      if (isForeignKeyError(error)) return reply.code(409).send({ error: "This location is assigned to WBS items or other records. Remove those assignments first." });
      throw error;
    }
    return reply.code(204).send();
  });

  async function wbsTransaction<T>(reply: { code: (status: number) => { send: (body: unknown) => unknown } }, work: (tx: Tx) => Promise<T>) {
    try {
      return await db.$transaction(work);
    } catch (error) {
      if (error instanceof WbsError) { reply.code(error.status).send({ error: error.message, ...error.extra }); return undefined; }
      if (isUniqueError(error)) { reply.code(409).send({ error: "That WBS code is already used in this project" }); return undefined; }
      throw error;
    }
  }

  app.get("/projects/:projectId/wbs", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.view");
    if (!context) return;
    return wbsWithProgress(db, context.projectId);
  });

  app.get("/projects/:projectId/wbs/:id/impact", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.view");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid WBS item" });
    const node = await db.wbsNode.findFirst({ where: { id: params.data.id, project_id: context.projectId }, select: { id: true } });
    if (!node) return reply.code(404).send({ error: "WBS item not found" });
    const children = await db.wbsNode.count({ where: { parent_id: node.id, project_id: context.projectId } });
    return { children, links: await linkedRecords(db, [node.id]) };
  });

  app.get("/projects/:projectId/wbs/:id/progress", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.view");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid WBS item" });
    const { nodes, method, budget, results } = await progressInputs(db, context.projectId);
    const node = nodes.find((row) => row.id === params.data.id);
    if (!node) return reply.code(404).send({ error: "WBS item not found" });
    const result = results.get(node.id)!;
    const activityIds = result.contributors.filter((item) => item.kind === "activity").map((item) => item.id);
    const [activities, workOrders] = activityIds.length ? await Promise.all([
      db.$queryRaw<Array<{ id: string; activity_code: string; title: string; status: string; duration_days: number | null; percent_complete: number | null; actual_start: string | null; actual_finish: string | null }>>(Prisma.sql`
        select id, activity_code, title, status, duration_days, percent_complete::float8 as percent_complete, actual_start::text as actual_start, actual_finish::text as actual_finish
        from public.schedule_activities where id = any(${activityIds}::uuid[])`),
      db.$queryRaw<Array<{ activity_id: string; code: string; activity: string; status: string; planned_quantity: number | null; actual_quantity: number; unit: string | null; approved_logs: number }>>(Prisma.sql`
        select wo.activity_id, wo.code, wo.activity, wo.status, wo.planned_quantity::float8 as planned_quantity, wo.actual_quantity::float8 as actual_quantity, wo.unit,
          (select count(distinct quantity.daily_log_id)::int from public.daily_log_quantities quantity join public.daily_logs log on log.id = quantity.daily_log_id
            where quantity.work_order_id = wo.id and log.status = 'Approved') as approved_logs
        from public.work_orders wo where wo.activity_id = any(${activityIds}::uuid[]) order by wo.code`)
    ]) : [[], []];
    const byId = new Map(nodes.map((row) => [row.id, row]));
    return {
      id: node.id, code: node.code, name: node.name, progress: result.progress, status: result.status, method, basis: result.basis,
      activities: result.activities, completed: result.completed,
      items: result.contributors.map((item) => {
        if (item.kind === "package") {
          const child = byId.get(item.id)!;
          const childResult = results.get(item.id)!;
          return { ...item, code: child.code, name: child.name, status: childResult.status, activities: childResult.activities, budget: budget.get(item.id) ?? null, manual_weight: child.progress_weight };
        }
        const activity = activities.find((row) => row.id === item.id);
        const orders = workOrders.filter((row) => row.activity_id === item.id);
        return {
          ...item, code: activity?.activity_code ?? "", name: activity?.title ?? "", status: activity?.status ?? "", duration_days: activity?.duration_days ?? null,
          source: orders.length ? "work_orders" : activity?.status === "Completed" ? "completed" : "manual",
          work_orders: orders.map(({ activity_id: _activity, ...order }) => order)
        };
      })
    };
  });

  app.get("/projects/:projectId/wbs/:id/history", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.view");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid WBS item" });
    const events = await db.auditEvent.findMany({
      where: { project_id: context.projectId, entity: "wbs_nodes", entity_id: params.data.id },
      orderBy: { created_at: "desc" }, take: 100,
      select: { id: true, event_type: true, changes: true, created_at: true, entity_label: true, actor: { select: { full_name: true, email: true } } }
    });
    return events.map(({ actor, ...event }) => ({ ...event, actor: actor.full_name || actor.email }));
  });

  app.get("/projects/:projectId/wbs/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.view");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid WBS node" });
    const node = await readWbs(db, context.projectId, params.data.id);
    if (!node) return reply.code(404).send({ error: "WBS node not found" });
    const subtree = Prisma.sql`select id from public.wbs_nodes where project_id = ${context.projectId}::uuid and path operator(public.<@) ${String(node.path)}::public.ltree`;
    const dependenciesReady = await db.$queryRaw<Array<{ ok: boolean }>>(Prisma.sql`select to_regclass('public.schedule_dependencies') is not null as ok`);
    const [activities, boq, workOrders, documents, progress, dependencies, holdPoints] = await Promise.all([
      db.$queryRaw<Array<{ id: string; activity_code: string; title: string; start_date: Date; finish_date: Date; status: string; percent: number; wbs_code: string }>>(Prisma.sql`
        with act as (${activityProgress(context.projectId)})
        select activity.id, activity.activity_code, activity.title, activity.start_date, activity.finish_date, activity.status, coalesce(act.percent, 0) as percent, wbs.code as wbs_code
        from public.schedule_activities activity left join act on act.id = activity.id join public.wbs_nodes wbs on wbs.id = activity.wbs_node_id
        where activity.project_id = ${context.projectId}::uuid and activity.wbs_node_id in (${subtree})
        order by activity.start_date, activity.title limit 200`),
      db.$queryRaw(Prisma.sql`
        select item.id, item.item_no, item.description, item.qty, item.rate, item.amount, unit.code as unit
        from public.boq_items item left join public.units unit on unit.id = item.unit_id
        where item.project_id = ${context.projectId}::uuid and item.wbs_node_id in (${subtree})
        order by item.item_no limit 200`),
      db.$queryRaw(Prisma.sql`
        select status, count(*)::int as count from public.work_orders
        where project_id = ${context.projectId}::uuid and wbs_node_id in (${subtree}) group by status`),
      db.$queryRaw(Prisma.sql`
        select id, secure_url, filename, mime_type, created_at from public.attachments
        where project_id = ${context.projectId}::uuid and entity_type = 'wbs_node' and entity_id = ${params.data.id}::uuid order by created_at desc`),
      Promise.resolve([{ percent: (node.progress_percent as number | null) ?? null }]),
      dependenciesReady[0]?.ok ? db.$queryRaw<Array<{ id: string; lag_days: number; link_type: "FS" | "SS" | "FF" | "SF"; predecessor_started: boolean; predecessor_actual_start: Date | null; predecessor_actual_finish: Date | null; location_name: string | null; predecessor_id: string; predecessor_title: string; predecessor_status: string; predecessor_wbs: string | null; predecessor_inside: boolean; successor_id: string; successor_title: string; successor_status: string; successor_wbs: string | null; successor_inside: boolean }>>(Prisma.sql`
        select dep.id, dep.lag_days, dep.link_type, pred.actual_start is not null as predecessor_started, pred.actual_start as predecessor_actual_start, pred.actual_finish as predecessor_actual_finish, link_location.name as location_name,
          pred.id as predecessor_id, pred.activity_code || ' ' || pred.title as predecessor_title, pred.status as predecessor_status, pred_node.code as predecessor_wbs, coalesce(pred.wbs_node_id in (${subtree}), false) as predecessor_inside,
          succ.id as successor_id, succ.activity_code || ' ' || succ.title as successor_title, succ.status as successor_status, succ_node.code as successor_wbs, coalesce(succ.wbs_node_id in (${subtree}), false) as successor_inside
        from public.schedule_dependencies dep
        join public.schedule_activities pred on pred.id = dep.predecessor_id
        join public.schedule_activities succ on succ.id = dep.successor_id
        left join public.wbs_nodes pred_node on pred_node.id = pred.wbs_node_id
        left join public.wbs_nodes succ_node on succ_node.id = succ.wbs_node_id
        left join public.locations link_location on link_location.id = dep.location_id
        where dep.project_id = ${context.projectId}::uuid and (pred.wbs_node_id in (${subtree}) or succ.wbs_node_id in (${subtree}))
        order by pred.start_date, succ.start_date`) : Promise.resolve([]),
      db.$queryRaw<Array<{ id: string; type: string; description: string; due_date: Date | null; source_entity: string | null; activity_id: string | null; work_order_id: string | null; work_order_activity_id: string | null; required_for: string; activity_label: string | null }>>(Prisma.sql`
        select con.id, con.type, con.description, con.due_date, con.source_entity, con.activity_id, con.work_order_id, wo.activity_id as work_order_activity_id,
          con.required_for, held.activity_code || ' ' || held.title as activity_label, wo.code as work_order_code,
          coalesce(inspection.title, issue.title) as source_title
        from public.work_order_constraints con
        left join public.work_orders wo on wo.id = con.work_order_id
        left join public.schedule_activities held on held.id = coalesce(con.activity_id, wo.activity_id)
        left join public.inspections inspection on con.source_entity = 'inspections' and inspection.id = con.source_id
        left join public.site_issues issue on con.source_entity = 'site_issues' and issue.id = con.source_id
        where con.project_id = ${context.projectId}::uuid and con.status = 'Open'
          and (con.activity_id in (select id from public.schedule_activities where wbs_node_id in (${subtree})) or wo.wbs_node_id in (${subtree}))
        order by con.due_date nulls last`)
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const [workDays, plan, workOrderList] = await Promise.all([
      projectWorkDays(db, context.projectId),
      loadMaterialPlan(db, context.projectId, today),
      db.$queryRaw<Array<{ id: string; code: string; title: string; status: string; activity_id: string | null; planned_start: Date | null; open_constraints: string[] }>>(Prisma.sql`
        select wo.id, wo.code, wo.activity as title, wo.status, wo.activity_id, wo.planned_start,
          coalesce((select array_agg(con.type || ': ' || con.description order by con.created_at) from public.work_order_constraints con
            where con.work_order_id = wo.id and con.status = 'Open'), '{}') as open_constraints
        from public.work_orders wo
        where wo.project_id = ${context.projectId}::uuid and wo.wbs_node_id in (${subtree})
        order by (wo.status = 'completed'), wo.code limit 200`)
    ]);
    const readiness = activityReadiness(activities, dependencies, holdPoints.map((hold) => ({ ...hold, activity_id: hold.activity_id ?? hold.work_order_activity_id })), { today, workDays, materials: materialBlockers(plan.lines) });
    const sequence = sequenceOrder(activities.map((activity) => ({ id: activity.id, code: activity.activity_code, start: activity.start_date })), dependencies);
    const activityIds = new Set(activities.map((activity) => activity.id));
    const boqIds = new Set((boq as Array<{ id: string }>).map((item) => item.id));
    const linkWaiting = (link: typeof dependencies[number]) => blockersFor(link.link_type === "FF" || link.link_type === "SF" ? "finish" : "start", [{
      type: link.link_type, title: link.predecessor_title, status: link.predecessor_status, started: link.predecessor_started, lagDays: link.lag_days,
      actualStart: link.predecessor_actual_start?.toISOString().slice(0, 10) ?? null, actualFinish: link.predecessor_actual_finish?.toISOString().slice(0, 10) ?? null
    }], [], { on: today, workDays })[0]?.text ?? null;
    return {
      ...node,
      related: {
        activities: activities.map((activity) => ({ ...activity, ...readiness.get(activity.id)!, ...sequence.get(activity.id)! })).sort((a, b) => a.sequence_rank - b.sequence_rank),
        boq_items: boq, work_orders: workOrders, documents, progress_percent: progress[0]?.percent ?? null,
        work_order_list: workOrderList,
        materials: plan.lines.filter((line) => (line.activity_id && activityIds.has(line.activity_id)) || (line.boq_item_id && boqIds.has(line.boq_item_id))),
        predecessors: dependencies.filter((link) => !link.predecessor_inside).map((link) => ({ ...link, waiting: linkWaiting(link) })),
        successors: dependencies.filter((link) => !link.successor_inside),
        internal_links: dependencies.filter((link) => link.predecessor_inside && link.successor_inside).length,
        hold_points: holdPoints
      }
    };
  });

  app.post("/projects/:projectId/wbs", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.create");
    if (!context) return;
    const parsed = wbsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid WBS item", details: z.flattenError(parsed.error) });
    const input = parsed.data;
    const id = await wbsTransaction(reply, async (tx) => {
      await lockWbs(tx, context.projectId);
      const parent = input.parent_id ? await nodeInfo(tx, context.projectId, input.parent_id) : null;
      if (input.parent_id && !parent) throw new WbsError(400, "Parent WBS item not found");
      const limit = await maxDepth(tx, context.projectId);
      if ((parent?.depth ?? 0) + 1 > limit) throw new WbsError(400, `This project allows at most ${limit} WBS levels`);
      await checkLocations(tx, context.projectId, input.location_ids ?? []);
      const codes = await projectCodes(tx, context.projectId);
      const code = input.code || nextWbsCode(parent?.code ?? null, codes);
      if (codes.has(code)) throw new WbsError(409, `WBS code ${code} is already used in this project`);
      const fields = wbsFields(input);
      const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        insert into public.wbs_nodes (project_id, parent_id, responsible_user_id, responsible_department, code, name, type, description, priority, remarks, progress_weight, planned_start, planned_finish, status)
        values (${context.projectId}::uuid, ${input.parent_id ?? null}::uuid, ${input.responsible_user_id ?? null}::uuid, ${(fields.responsible_department as string | null) ?? null},
          ${code}, ${input.name}, ${input.type}, ${input.description ?? ""}, ${input.priority ?? "Normal"}, ${input.remarks ?? ""}, ${input.progress_weight ?? null},
          ${dateValue(input.planned_start) ?? null}::date, ${dateValue(input.planned_finish) ?? null}::date, ${input.status ?? "Not started"})
        returning id`);
      await setLocations(tx, context.projectId, rows[0].id, input.location_ids ?? []);
      await audit(tx, context.projectId, rows[0].id, `${code} ${input.name}`, "created", (await auditSnapshot(tx, rows[0].id)) ?? {}, context.userId);
      return rows[0].id;
    });
    if (!id) return;
    return reply.code(201).send(await readWbs(db, context.projectId, id));
  });

  app.patch("/projects/:projectId/wbs/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.edit");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    const parsed = wbsPatchSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: parsed.success ? "Invalid WBS item" : parsed.error.issues[0]?.message ?? "Invalid WBS item" });
    const input = parsed.data;
    const done = await wbsTransaction(reply, async (tx) => {
      await lockWbs(tx, context.projectId);
      const node = await nodeInfo(tx, context.projectId, params.data.id);
      if (!node) throw new WbsError(404, "WBS item not found");
      const before = (await auditSnapshot(tx, node.id))!;
      const moving = input.parent_id !== undefined && (input.parent_id ?? null) !== node.parent_id;
      const code = input.code || node.code;
      if (moving) {
        const parent = input.parent_id ? await nodeInfo(tx, context.projectId, input.parent_id) : null;
        if (input.parent_id && !parent) throw new WbsError(400, "Parent WBS item not found");
        if (parent && (parent.path === node.path || parent.path.startsWith(`${node.path}.`))) throw new WbsError(400, "An item cannot be moved under itself");
        const limit = await maxDepth(tx, context.projectId);
        if ((parent?.depth ?? 0) + 1 + node.height > limit) throw new WbsError(400, `This move would go beyond the ${limit} WBS levels allowed`);
        const links = await linkedRecords(tx, await subtreeIds(tx, context.projectId, node.path));
        if (links.length > 0 && !input.confirm_impact) {
          throw new WbsError(409, `This item has ${links.map((link) => `${link.count} ${link.label}`).join(", ")}. They stay linked, but their progress and costs will roll up under the new parent. Confirm to move it.`, { needs_confirmation: true, links });
        }
      }
      let renumbered: Array<{ from: string; to: string }> = [];
      if (code !== node.code) {
        const codes = await projectCodes(tx, context.projectId);
        if (codes.has(code)) throw new WbsError(409, `WBS code ${code} is already used in this project`);
        const links = await linkedRecords(tx, await subtreeIds(tx, context.projectId, node.path));
        if (links.length > 0 && !context.companyAdmin && !context.permissions.includes("wbs_nodes.admin")) {
          throw new WbsError(403, `This code is referenced by ${links.map((link) => `${link.count} ${link.label}`).join(", ")}. Only a WBS administrator can change it.`);
        }
        const below = await tx.$queryRaw<Array<{ code: string }>>(Prisma.sql`select code from public.wbs_nodes where project_id = ${context.projectId}::uuid and path operator(public.<@) ${node.path}::public.ltree and id <> ${node.id}::uuid`);
        renumbered = below.filter((row) => row.code.startsWith(`${node.code}.`)).map((row) => ({ from: row.code, to: code + row.code.slice(node.code.length) }));
        const clash = renumbered.find((row) => codes.has(row.to) && !below.some((item) => item.code === row.to));
        if (clash) throw new WbsError(409, `Renumbering would create ${clash.to}, which is already used`);
      }
      if (input.location_ids) await checkLocations(tx, context.projectId, input.location_ids);
      const data: Record<string, unknown> = { ...wbsFields(input), code };
      if (input.parent_id !== undefined) data.parent_id = input.parent_id;
      await tx.wbsNode.update({ where: { id: node.id }, data: data as Prisma.WbsNodeUncheckedUpdateInput });
      if (code !== node.code) {
        const moved = await nodeInfo(tx, context.projectId, node.id);
        await renumberDescendants(tx, context.projectId, moved!.path, node.code, code);
      }
      if (input.location_ids) await setLocations(tx, context.projectId, node.id, input.location_ids);
      const after = (await auditSnapshot(tx, node.id))!;
      const changes = diff(before, after);
      if (Object.keys(changes).length > 0) {
        const eventType = changes.status?.to === "Cancelled" ? "cancelled" : changes.code ? "code_changed" : changes.parent_id ? "moved" : "updated";
        await audit(tx, context.projectId, node.id, `${String(after.code)} ${String(after.name)}`, eventType, renumbered.length ? { ...changes, renumbered } : changes, context.userId);
      }
      return true;
    });
    if (!done) return;
    return readWbs(db, context.projectId, params.data.id);
  });

  app.post("/projects/:projectId/wbs/:id/duplicate", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.create");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    const parsed = duplicateSchema.safeParse(request.body ?? {});
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid duplicate request" });
    const includeChildren = parsed.data.include_children ?? true;
    const id = await wbsTransaction(reply, async (tx) => {
      await lockWbs(tx, context.projectId);
      const root = await nodeInfo(tx, context.projectId, params.data.id);
      if (!root) throw new WbsError(404, "WBS item not found");
      const rows = await tx.$queryRaw<Array<{ id: string; parent_id: string | null; code: string; name: string; type: string; description: string; priority: string; remarks: string; responsible_user_id: string | null; responsible_department: string | null; planned_start: Date | null; planned_finish: Date | null; location_ids: string[] }>>(Prisma.sql`
        select node.id, node.parent_id, node.code, node.name, node.type, node.description, node.priority, node.remarks, node.responsible_user_id, node.responsible_department,
          node.planned_start, node.planned_finish,
          coalesce((select array_agg(link.location_id::text) from public.wbs_node_locations link where link.wbs_node_id = node.id), '{}') as location_ids
        from public.wbs_nodes node
        where node.project_id = ${context.projectId}::uuid and node.path operator(public.<@) ${root.path}::public.ltree
          ${includeChildren ? Prisma.empty : Prisma.sql`and node.id = ${root.id}::uuid`}
        order by public.nlevel(node.path), node.path`);
      const codes = await projectCodes(tx, context.projectId);
      const parentOfRoot = root.parent_id ? await nodeInfo(tx, context.projectId, root.parent_id) : null;
      const created = new Map<string, { id: string; code: string }>();
      for (const row of rows) {
        const isRoot = row.id === root.id;
        const newParent = isRoot ? (root.parent_id ? { id: root.parent_id, code: parentOfRoot!.code } : null) : created.get(row.parent_id!)!;
        const rootCopy = created.get(root.id);
        const code = !isRoot && rootCopy && row.code.startsWith(`${root.code}.`) && !codes.has(rootCopy.code + row.code.slice(root.code.length))
          ? rootCopy.code + row.code.slice(root.code.length)
          : nextWbsCode(newParent?.code ?? null, codes);
        codes.add(code);
        const inserted = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          insert into public.wbs_nodes (project_id, parent_id, responsible_user_id, responsible_department, code, name, type, description, priority, remarks, planned_start, planned_finish, status)
          values (${context.projectId}::uuid, ${newParent?.id ?? null}::uuid, ${row.responsible_user_id}::uuid, ${row.responsible_department},
            ${code}, ${isRoot ? `${row.name} (copy)`.slice(0, 200) : row.name}, ${row.type}, ${row.description}, ${row.priority}, ${row.remarks},
            ${row.planned_start}::date, ${row.planned_finish}::date, 'Not started')
          returning id`);
        await setLocations(tx, context.projectId, inserted[0].id, row.location_ids);
        created.set(row.id, { id: inserted[0].id, code });
        await audit(tx, context.projectId, inserted[0].id, `${code} ${row.name}`, "created", { duplicated_from: row.code }, context.userId);
      }
      return created.get(root.id)!.id;
    });
    if (!id) return;
    return reply.code(201).send(await readWbs(db, context.projectId, id));
  });

  app.delete("/projects/:projectId/wbs/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.delete");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid WBS node" });
    const existing = await db.wbsNode.findFirst({ where: { id: params.data.id, project_id: context.projectId }, select: { id: true, code: true, name: true } });
    if (!existing) return reply.code(404).send({ error: "WBS item not found" });
    const children = await db.wbsNode.count({ where: { parent_id: params.data.id, project_id: context.projectId } });
    if (children > 0) return reply.code(409).send({ error: `Delete or move the ${children} item${children === 1 ? "" : "s"} under it first` });
    const links = await linkedRecords(db, [existing.id]);
    if (links.length > 0) return reply.code(409).send({ error: `This item is used by ${links.map((link) => `${link.count} ${link.label}`).join(", ")}. Mark it as Cancelled instead, or reassign those records first.` });
    const deleted = await wbsTransaction(reply, async (tx) => {
      const snapshot = await auditSnapshot(tx, existing.id);
      await tx.wbsNode.delete({ where: { id: existing.id } });
      await audit(tx, context.projectId, existing.id, `${existing.code} ${existing.name}`, "deleted", snapshot ?? {}, context.userId);
      return true;
    }).catch((error) => {
      if (isForeignKeyError(error)) { reply.code(409).send({ error: "This item is linked to other records. Mark it as Cancelled instead." }); return undefined; }
      throw error;
    });
    if (!deleted) return;
    return reply.code(204).send();
  });

  app.get("/projects/:projectId/assignments", async (request, reply) => {
    const context = await projectContext(request, reply, "project_assignments.view");
    if (!context) return;
    return db.projectResourceAssignment.findMany({ where: { project_id: context.projectId }, orderBy: [{ resource_type: "asc" }, { created_at: "asc" }] });
  });

  app.post("/projects/:projectId/assignments", async (request, reply) => {
    const context = await projectContext(request, reply, "project_assignments.create");
    if (!context) return;
    const parsed = assignmentSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid assignment", details: z.flattenError(parsed.error) });
    if (!await resourceExists(service, parsed.data.resource_type, parsed.data.resource_id)) {
      return reply.code(400).send({ error: "Resource not found" });
    }
    try {
      const assignment = await db.projectResourceAssignment.create({
        data: {
          project_id: context.projectId,
          resource_type: parsed.data.resource_type,
          resource_id: parsed.data.resource_id,
          from_date: dateValue(parsed.data.from_date),
          to_date: dateValue(parsed.data.to_date),
          active: parsed.data.active ?? true
        }
      });
      return reply.code(201).send(assignment);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return reply.code(409).send({ error: "Resource is already assigned to this project" });
      }
      throw error;
    }
  });

  app.delete("/projects/:projectId/assignments/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "project_assignments.delete");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid assignment" });
    const existing = await db.projectResourceAssignment.findFirst({ where: { id: params.data.id, project_id: context.projectId }, select: { id: true } });
    if (!existing) return reply.code(404).send({ error: "Assignment not found" });
    await db.projectResourceAssignment.delete({ where: { id: params.data.id } });
    return reply.code(204).send();
  });
}
