import { z } from "zod";
import {
  createService, documentCommandPermission, nextDocumentStatus, nextWorkOrderStatus, notify, registerEntityRoutes, usersWithPermission, workOrderCommandPermission,
  Prisma, type Prisma as PrismaTypes, type WorkOrderCommand
} from "@cems/shared";

const service = createService("field", 4002);
const { app, db, projectContext } = service;

const workOrderStatusSchema = z.enum(["ready", "in_progress", "blocked", "completed"]);
type WorkOrderStatus = z.infer<typeof workOrderStatusSchema>;
const statusTransitions: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  ready: ["in_progress", "blocked"],
  in_progress: ["ready", "blocked", "completed"],
  blocked: ["ready", "in_progress"],
  completed: []
};
const optionalUuid = z.uuid().nullable().optional();
const optionalDate = z.iso.date().nullable().optional();
const workOrderFields = z.object({
  activity: z.string().trim().min(1).max(240),
  location: z.string().trim().min(1).max(200),
  crew: z.string().trim().max(120).optional(),
  planned_quantity: z.number().nonnegative().nullable().optional(),
  unit: z.string().trim().min(1).max(30).nullable().optional(),
  wbs_node_id: optionalUuid,
  activity_id: optionalUuid,
  location_id: optionalUuid,
  cost_code_id: optionalUuid,
  crew_id: optionalUuid,
  planned_start: optionalDate,
  planned_finish: optionalDate,
  instructions: z.string().trim().max(2000).nullable().optional(),
  priority: z.enum(["Low", "Normal", "High", "Urgent"]).optional(),
  rework: z.boolean().optional()
});
const datesInOrder = (value: { planned_start?: string | null; planned_finish?: string | null }) => !value.planned_start || !value.planned_finish || value.planned_finish >= value.planned_start;
const createWorkOrderSchema = workOrderFields.refine(datesInOrder, "Finish date must be on or after start date");
const updateWorkOrderSchema = workOrderFields.partial().extend({ status: workOrderStatusSchema.optional() })
  .refine((value) => Object.keys(value).length > 0, "Nothing to update")
  .refine(datesInOrder, "Finish date must be on or after start date");
const workOrderDates = <T extends { planned_start?: string | null; planned_finish?: string | null }>(value: T) => ({
  ...value,
  ...(value.planned_start !== undefined ? { planned_start: value.planned_start ? new Date(`${value.planned_start}T00:00:00Z`) : null } : {}),
  ...(value.planned_finish !== undefined ? { planned_finish: value.planned_finish ? new Date(`${value.planned_finish}T00:00:00Z`) : null } : {})
});
const workOrderIdSchema = z.object({ workOrderId: z.uuid() });
const workOrderListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.uuid().optional(),
  sort: z.string().trim().min(1).max(80).optional(),
  q: z.string().trim().max(200).optional(),
  "filter[status]": workOrderStatusSchema.optional()
});

// order_number is left out: it is a BigInt, which JSON cannot carry.
const workOrderSelect = {
  id: true, code: true, project_id: true, activity: true, location: true, crew: true,
  wbs_node_id: true, activity_id: true, location_id: true, cost_code_id: true, crew_id: true,
  planned_start: true, planned_finish: true, instructions: true, priority: true, rework: true,
  planned_quantity: true, actual_quantity: true, unit: true, status: true,
  created_by: true, updated_by: true, created_at: true, updated_at: true
} as const;

function serialize(order: PrismaTypes.WorkOrderGetPayload<{ select: typeof workOrderSelect }>) {
  return {
    ...order,
    planned_quantity: order.planned_quantity === null ? null : order.planned_quantity.toNumber(),
    actual_quantity: order.actual_quantity.toNumber()
  };
}

app.get("/projects/:projectId/work-orders", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.view");
  if (!context) return;
  const parsed = workOrderListQuerySchema.safeParse(request.query);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid work order list query" });
  const sortValue = parsed.data.sort ?? "-created_at";
  const direction = sortValue.startsWith("-") ? "desc" : "asc";
  const sort = sortValue.replace(/^[-+]/, "");
  const sortable = new Set(["code", "activity", "location", "crew", "status", "created_at", "updated_at"]);
  if (!sortable.has(sort)) return reply.code(400).send({ error: `Cannot sort by ${sort}` });
  if (parsed.data.cursor && !await db.workOrder.findFirst({ where: { id: parsed.data.cursor, project_id: context.projectId }, select: { id: true } })) {
    return reply.code(400).send({ error: "Invalid cursor" });
  }
  const rows = await db.workOrder.findMany({
    where: {
      project_id: context.projectId,
      ...(parsed.data["filter[status]"] ? { status: parsed.data["filter[status]"] } : {}),
      ...(parsed.data.q ? { OR: ["code", "activity", "location", "crew"].map((field) => ({ [field]: { contains: parsed.data.q, mode: "insensitive" } })) } : {})
    },
    orderBy: [{ [sort]: direction }, { id: direction }],
    take: parsed.data.limit + 1,
    ...(parsed.data.cursor ? { cursor: { id: parsed.data.cursor }, skip: 1 } : {}),
    select: workOrderSelect
  });
  const hasMore = rows.length > parsed.data.limit;
  const items = hasMore ? rows.slice(0, parsed.data.limit) : rows;
  return { items: items.map(serialize), next_cursor: hasMore ? items.at(-1)?.id ?? null : null };
});

app.post("/projects/:projectId/work-orders", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.create");
  if (!context) return;
  const parsed = createWorkOrderSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid work order", details: z.flattenError(parsed.error) });
  const order = await db.workOrder.create({
    data: { ...workOrderDates(parsed.data), planned_quantity: parsed.data.planned_quantity ?? null, project_id: context.projectId, created_by: context.userId, updated_by: context.userId },
    select: workOrderSelect
  });
  return reply.code(201).send(serialize(order));
});

const quantitySchema = z.object({ actual_quantity: z.number().nonnegative() });

app.post("/projects/:projectId/work-orders/:workOrderId/quantity", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.edit");
  if (!context) return;
  const params = workOrderIdSchema.safeParse(request.params);
  const parsed = quantitySchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid quantity" });
  const existing = await db.workOrder.findFirst({ where: { id: params.data.workOrderId, project_id: context.projectId }, select: { id: true } });
  if (!existing) return reply.code(404).send({ error: "Work order not found" });
  const order = await db.workOrder.update({
    where: { id: params.data.workOrderId },
    data: { actual_quantity: parsed.data.actual_quantity, updated_by: context.userId },
    select: workOrderSelect
  });
  return serialize(order);
});

app.post("/projects/:projectId/work-orders/:workOrderId/:command", async (request, reply) => {
  const params = z.object({ workOrderId: z.uuid(), command: z.enum(["release", "start", "hold", "complete", "close", "reopen"]) }).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid work order command" });
  const context = await projectContext(request, reply, workOrderCommandPermission(params.data.command as WorkOrderCommand));
  if (!context) return;
  const existing = await db.workOrder.findFirst({ where: { id: params.data.workOrderId, project_id: context.projectId }, select: { status: true } });
  if (!existing) return reply.code(404).send({ error: "Work order not found" });
  const current = existing.status as WorkOrderStatus;
  const nextStatus = nextWorkOrderStatus(current, params.data.command);
  if (!nextStatus) {
    return reply.code(409).send({ error: `Cannot ${params.data.command} a work order that is ${current.replace("_", " ")}` });
  }
  if (nextStatus === "in_progress" || nextStatus === "ready") {
    const open = await db.$queryRaw<Array<{ type: string; description: string }>>(Prisma.sql`
      select type, description from public.work_order_constraints
      where work_order_id = ${params.data.workOrderId}::uuid and status = 'Open' order by created_at
    `);
    if (open.length) return reply.code(409).send({ error: `Clear the open constraints first: ${open.map((row) => `${row.type} (${row.description})`).join("; ")}` });
  }
  const order = await db.workOrder.update({
    where: { id: params.data.workOrderId },
    data: { status: nextStatus, updated_by: context.userId },
    select: workOrderSelect
  });
  return serialize(order);
});

app.patch("/projects/:projectId/work-orders/:workOrderId", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.edit");
  if (!context) return;
  const params = workOrderIdSchema.safeParse(request.params);
  const parsed = updateWorkOrderSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid work order update" });
  const existing = await db.workOrder.findFirst({ where: { id: params.data.workOrderId, project_id: context.projectId }, select: { status: true } });
  if (!existing) return reply.code(404).send({ error: "Work order not found" });
  const current = existing.status as WorkOrderStatus;
  if (parsed.data.status && current !== parsed.data.status && !statusTransitions[current].includes(parsed.data.status)) {
    return reply.code(409).send({ error: `Cannot move work order from ${current} to ${parsed.data.status}` });
  }
  const order = await db.workOrder.update({
    where: { id: params.data.workOrderId },
    data: { ...workOrderDates(parsed.data), updated_by: context.userId },
    select: workOrderSelect
  });
  return serialize(order);
});

const constraintSchema = z.object({
  work_order_id: z.uuid(),
  type: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(1000),
  source_entity: z.enum(["inspections", "site_issues"]).nullable().optional(),
  source_id: z.uuid().nullable().optional(),
  due_date: z.iso.date().nullable().optional()
}).refine((value) => !value.source_entity === !value.source_id, "Choose both the record type and the record");

app.get("/projects/:projectId/constraints", async (request, reply) => {
  const context = await projectContext(request, reply, ["work_orders.view", "work_constraints.view"]);
  if (!context) return;
  return db.$queryRaw(Prisma.sql`
    select c.id, c.work_order_id, wo.code as work_order_code, wo.activity as work_order_activity, wo.status as work_order_status,
      c.type, c.description, c.source_entity, c.source_id, c.due_date, c.status, c.created_at, c.updated_at,
      coalesce(inspection.title, issue.title) as source_title, coalesce(inspection.status, issue.status) as source_status
    from public.work_order_constraints c
    left join public.work_orders wo on wo.id = c.work_order_id
    left join public.inspections inspection on c.source_entity = 'inspections' and inspection.id = c.source_id
    left join public.site_issues issue on c.source_entity = 'site_issues' and issue.id = c.source_id
    where c.project_id = ${context.projectId}::uuid
    order by (c.status = 'Open') desc, c.due_date nulls last, c.created_at desc
  `);
});

app.post("/projects/:projectId/constraints", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.edit");
  if (!context) return;
  const parsed = constraintSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid constraint" });
  const order = await db.workOrder.findFirst({ where: { id: parsed.data.work_order_id, project_id: context.projectId }, select: { id: true } });
  if (!order) return reply.code(404).send({ error: "Work order not found" });
  let status = "Open";
  if (parsed.data.source_entity && parsed.data.source_id) {
    const table = Prisma.raw(`public.${parsed.data.source_entity}`);
    const source = await db.$queryRaw<Array<{ status: string }>>(Prisma.sql`select status from ${table} where id = ${parsed.data.source_id}::uuid and project_id = ${context.projectId}::uuid`);
    if (!source[0]) return reply.code(404).send({ error: "Linked inspection or issue not found" });
    const cleared = parsed.data.source_entity === "inspections" ? source[0].status === "Passed" : ["Answered", "Closed"].includes(source[0].status);
    if (cleared) status = "Cleared";
  }
  const rows = await db.$queryRaw<Array<{ id: string; status: string }>>(Prisma.sql`
    insert into public.work_order_constraints (project_id, work_order_id, type, description, source_entity, source_id, due_date, owner_user_id, status)
    values (${context.projectId}::uuid, ${parsed.data.work_order_id}::uuid, ${parsed.data.type}, ${parsed.data.description},
      ${parsed.data.source_entity ?? null}, ${parsed.data.source_id ?? null}::uuid, ${parsed.data.due_date ?? null}::date, ${context.userId}::uuid, ${status})
    returning id, status
  `);
  return reply.code(201).send(rows[0]);
});

app.post("/projects/:projectId/constraints/:constraintId/:command", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.edit");
  if (!context) return;
  const params = z.object({ constraintId: z.uuid(), command: z.enum(["clear", "reopen"]) }).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid constraint command" });
  const rows = await db.$queryRaw<Array<{ id: string; source_entity: string | null; source_title: string | null; source_status: string | null }>>(Prisma.sql`
    select c.id, c.source_entity, coalesce(inspection.title, issue.title) as source_title, coalesce(inspection.status, issue.status) as source_status
    from public.work_order_constraints c
    left join public.inspections inspection on c.source_entity = 'inspections' and inspection.id = c.source_id
    left join public.site_issues issue on c.source_entity = 'site_issues' and issue.id = c.source_id
    where c.id = ${params.data.constraintId}::uuid and c.project_id = ${context.projectId}::uuid
  `);
  if (!rows[0]) return reply.code(404).send({ error: "Constraint not found" });
  if (params.data.command === "clear" && rows[0].source_entity) {
    const done = rows[0].source_entity === "inspections" ? rows[0].source_status === "Passed" : ["Answered", "Closed"].includes(rows[0].source_status ?? "");
    if (!done) return reply.code(409).send({ error: `This clears by itself when "${rows[0].source_title}" is ${rows[0].source_entity === "inspections" ? "passed" : "answered or closed"}` });
  }
  await db.$executeRaw(Prisma.sql`
    update public.work_order_constraints set status = ${params.data.command === "clear" ? "Cleared" : "Open"}
    where id = ${params.data.constraintId}::uuid
  `);
  return { id: params.data.constraintId, status: params.data.command === "clear" ? "Cleared" : "Open" };
});

const dailyLogParamsSchema = z.object({ projectId: z.uuid(), logId: z.uuid().optional() });
const dailyLogCreateSchema = z.object({
  log_date: z.iso.date(),
  work_order_id: z.uuid().nullable().optional(),
  crew_id: z.uuid().nullable().optional(),
  weather: z.string().trim().max(200).nullable().optional(),
  shift: z.string().trim().max(100).nullable().optional(),
  summary: z.string().trim().max(5000).nullable().optional()
});
const dailyLogLineSchema = z.object({
  quantities: z.array(z.object({ work_order_id: z.uuid().nullable().optional(), wbs_node_id: z.uuid().nullable().optional(), cost_code_id: z.uuid().nullable().optional(), qty: z.number().nonnegative(), unit_id: z.uuid().nullable().optional(), notes: z.string().max(1000).nullable().optional() })).default([]),
  labour: z.array(z.object({ worker_id: z.uuid().nullable().optional(), trade_id: z.uuid().nullable().optional(), cost_code_id: z.uuid().nullable().optional(), regular_hours: z.number().nonnegative(), ot_hours: z.number().nonnegative(), notes: z.string().max(1000).nullable().optional() })).default([]),
  equipment: z.array(z.object({ equipment_id: z.uuid().nullable().optional(), cost_code_id: z.uuid().nullable().optional(), worked_hours: z.number().nonnegative(), idle_hours: z.number().nonnegative(), meter_reading: z.number().nullable().optional(), notes: z.string().max(1000).nullable().optional() })).default([]),
  materials: z.array(z.object({ material_id: z.uuid().nullable().optional(), store_id: z.uuid().nullable().optional(), cost_code_id: z.uuid().nullable().optional(), qty: z.number().nonnegative(), unit_id: z.uuid().nullable().optional(), notes: z.string().max(1000).nullable().optional() })).default([]),
  delays: z.array(z.object({ reason: z.string().trim().min(1).max(200), hours: z.number().nonnegative(), constraint_id: z.uuid().nullable().optional(), note: z.string().max(1000).nullable().optional() })).default([])
});
const rejectDailyLogSchema = z.object({ reason: z.string().trim().min(1).max(1000) });

const dailyLogColumns = Prisma.sql`dl.id, dl.project_id, dl.work_order_id, dl.crew_id, dl.log_date, dl.foreman_user_id, dl.weather, dl.shift, dl.summary, dl.status,
  dl.submitted_at, dl.approved_at, dl.approved_by, dl.rejected_at, dl.rejected_by, dl.rejection_reason, dl.created_at, dl.updated_at,
  wo.code as work_order_code, wo.activity as work_order_activity, crew.name as crew_name,
  coalesce(nullif(author.full_name, ''), author.email) as foreman_name,
  coalesce(nullif(approver.full_name, ''), approver.email) as approved_by_name`;
const dailyLogJoins = Prisma.sql`from public.daily_logs dl
  left join public.work_orders wo on wo.id = dl.work_order_id
  left join public.company_crews crew on crew.id = dl.crew_id
  left join public.users author on author.id = dl.foreman_user_id
  left join public.users approver on approver.id = dl.approved_by`;

app.get("/projects/:projectId/daily-logs", async (request, reply) => {
  const context = await projectContext(request, reply, "daily_logs.view");
  if (!context) return;
  return db.$queryRaw(Prisma.sql`
    select ${dailyLogColumns} ${dailyLogJoins}
    where dl.project_id = ${context.projectId}::uuid order by dl.log_date desc, dl.updated_at desc
  `);
});

app.get("/projects/:projectId/daily-logs/:logId", async (request, reply) => {
  const context = await projectContext(request, reply, "daily_logs.view");
  if (!context) return;
  const params = z.object({ projectId: z.uuid(), logId: z.uuid() }).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid daily log" });
  const logs = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    select ${dailyLogColumns} ${dailyLogJoins}
    where dl.id = ${params.data.logId}::uuid and dl.project_id = ${context.projectId}::uuid
  `);
  if (!logs[0]) return reply.code(404).send({ error: "Daily log not found" });
  const logId = params.data.logId;
  const [quantities, labour, equipment, materials, delays, attachments] = await Promise.all([
    db.$queryRaw(Prisma.sql`select work_order_id, wbs_node_id, cost_code_id, qty::float8 as qty, unit_id, notes from public.daily_log_quantities where daily_log_id = ${logId}::uuid order by created_at, id`),
    db.$queryRaw(Prisma.sql`select worker_id, trade_id, cost_code_id, regular_hours::float8 as regular_hours, ot_hours::float8 as ot_hours, notes from public.daily_log_labour where daily_log_id = ${logId}::uuid order by created_at, id`),
    db.$queryRaw(Prisma.sql`select equipment_id, cost_code_id, worked_hours::float8 as worked_hours, idle_hours::float8 as idle_hours, meter_reading::float8 as meter_reading, notes from public.daily_log_equipment where daily_log_id = ${logId}::uuid order by created_at, id`),
    db.$queryRaw(Prisma.sql`select material_id, store_id, cost_code_id, qty::float8 as qty, unit_id, notes from public.daily_log_materials where daily_log_id = ${logId}::uuid order by created_at, id`),
    db.$queryRaw(Prisma.sql`select reason, hours::float8 as hours, constraint_id, note from public.daily_log_delays where daily_log_id = ${logId}::uuid order by created_at, id`),
    db.$queryRaw(Prisma.sql`select id, secure_url, filename, created_at from public.attachments where project_id = ${context.projectId}::uuid and entity_type = 'daily_log' and entity_id = ${logId}::uuid order by created_at`)
  ]);
  return { ...logs[0], lines: { quantities, labour, equipment, materials, delays }, attachments };
});

app.post("/projects/:projectId/daily-logs", async (request, reply) => {
  const context = await projectContext(request, reply, "daily_logs.create");
  if (!context) return;
  const projectId = (request.params as { projectId: string }).projectId;
  const parsed = dailyLogCreateSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid daily log", details: z.flattenError(parsed.error) });
  const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    insert into public.daily_logs (project_id, work_order_id, crew_id, log_date, foreman_user_id, weather, shift, summary, created_by, updated_by)
    values (${projectId}::uuid, ${parsed.data.work_order_id ?? null}::uuid, ${parsed.data.crew_id ?? null}::uuid,
      ${parsed.data.log_date}::date, ${context.userId}::uuid, ${parsed.data.weather ?? null}, ${parsed.data.shift ?? null},
      ${parsed.data.summary ?? null}, ${context.userId}::uuid, ${context.userId}::uuid)
    on conflict (project_id, work_order_id, log_date) do nothing
    returning id
  `);
  if (!rows[0]) return reply.code(409).send({ error: "A daily log already exists for this work order and date" });
  const created = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`select ${dailyLogColumns} ${dailyLogJoins} where dl.id = ${rows[0].id}::uuid`);
  return reply.code(201).send(created[0]);
});

app.put("/projects/:projectId/daily-logs/:logId/lines", async (request, reply) => {
  const context = await projectContext(request, reply, "daily_logs.edit");
  if (!context) return;
  const params = z.object({ projectId: z.uuid(), logId: z.uuid() }).safeParse(request.params);
  const parsed = dailyLogLineSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid daily log lines" });
  const log = await db.$queryRaw<Array<{ id: string; status: string }>>(Prisma.sql`
    select id, status from public.daily_logs where id = ${params.data.logId}::uuid and project_id = ${params.data.projectId}::uuid
  `);
  if (!log[0]) return reply.code(404).send({ error: "Daily log not found" });
  if (log[0].status !== "Draft" && log[0].status !== "Rejected") return reply.code(409).send({ error: "Only draft or rejected logs can be edited" });

  await db.$transaction(async (tx) => {
    await tx.$executeRaw(Prisma.sql`delete from public.daily_log_quantities where daily_log_id = ${params.data.logId}::uuid`);
    await tx.$executeRaw(Prisma.sql`delete from public.daily_log_labour where daily_log_id = ${params.data.logId}::uuid`);
    await tx.$executeRaw(Prisma.sql`delete from public.daily_log_equipment where daily_log_id = ${params.data.logId}::uuid`);
    await tx.$executeRaw(Prisma.sql`delete from public.daily_log_materials where daily_log_id = ${params.data.logId}::uuid`);
    await tx.$executeRaw(Prisma.sql`delete from public.daily_log_delays where daily_log_id = ${params.data.logId}::uuid`);
    for (const line of parsed.data.quantities) await tx.$executeRaw(Prisma.sql`insert into public.daily_log_quantities (daily_log_id, work_order_id, wbs_node_id, cost_code_id, qty, unit_id, notes) values (${params.data.logId}::uuid, ${line.work_order_id ?? null}::uuid, ${line.wbs_node_id ?? null}::uuid, ${line.cost_code_id ?? null}::uuid, ${line.qty}, ${line.unit_id ?? null}::uuid, ${line.notes ?? null})`);
    for (const line of parsed.data.labour) await tx.$executeRaw(Prisma.sql`insert into public.daily_log_labour (daily_log_id, worker_id, trade_id, cost_code_id, regular_hours, ot_hours, notes) values (${params.data.logId}::uuid, ${line.worker_id ?? null}::uuid, ${line.trade_id ?? null}::uuid, ${line.cost_code_id ?? null}::uuid, ${line.regular_hours}, ${line.ot_hours}, ${line.notes ?? null})`);
    for (const line of parsed.data.equipment) await tx.$executeRaw(Prisma.sql`insert into public.daily_log_equipment (daily_log_id, equipment_id, cost_code_id, worked_hours, idle_hours, meter_reading, notes) values (${params.data.logId}::uuid, ${line.equipment_id ?? null}::uuid, ${line.cost_code_id ?? null}::uuid, ${line.worked_hours}, ${line.idle_hours}, ${line.meter_reading ?? null}, ${line.notes ?? null})`);
    for (const line of parsed.data.materials) await tx.$executeRaw(Prisma.sql`insert into public.daily_log_materials (daily_log_id, material_id, store_id, cost_code_id, qty, unit_id, notes) values (${params.data.logId}::uuid, ${line.material_id ?? null}::uuid, ${line.store_id ?? null}::uuid, ${line.cost_code_id ?? null}::uuid, ${line.qty}, ${line.unit_id ?? null}::uuid, ${line.notes ?? null})`);
    for (const line of parsed.data.delays) await tx.$executeRaw(Prisma.sql`insert into public.daily_log_delays (daily_log_id, reason, hours, constraint_id, note) values (${params.data.logId}::uuid, ${line.reason}, ${line.hours}, ${line.constraint_id ?? null}::uuid, ${line.note ?? null})`);
  });
  return { status: "saved", logId: params.data.logId };
});

const dailyLogHeaderSchema = dailyLogCreateSchema.partial().refine((value) => Object.keys(value).length > 0, "Nothing to update");

app.patch("/projects/:projectId/daily-logs/:logId", async (request, reply) => {
  const context = await projectContext(request, reply, "daily_logs.edit");
  if (!context) return;
  const params = z.object({ projectId: z.uuid(), logId: z.uuid() }).safeParse(request.params);
  const parsed = dailyLogHeaderSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid daily log" });
  const log = await db.$queryRaw<Array<{ status: string }>>(Prisma.sql`select status from public.daily_logs where id = ${params.data.logId}::uuid and project_id = ${context.projectId}::uuid`);
  if (!log[0]) return reply.code(404).send({ error: "Daily log not found" });
  if (log[0].status !== "Draft" && log[0].status !== "Rejected") return reply.code(409).send({ error: "Only draft or rejected logs can be edited" });
  const value = parsed.data;
  await db.$executeRaw(Prisma.sql`
    update public.daily_logs set
      log_date = coalesce(${value.log_date ?? null}::date, log_date),
      work_order_id = case when ${"work_order_id" in value} then ${value.work_order_id ?? null}::uuid else work_order_id end,
      crew_id = case when ${"crew_id" in value} then ${value.crew_id ?? null}::uuid else crew_id end,
      weather = case when ${"weather" in value} then ${value.weather ?? null} else weather end,
      shift = case when ${"shift" in value} then ${value.shift ?? null} else shift end,
      summary = case when ${"summary" in value} then ${value.summary ?? null} else summary end,
      updated_by = ${context.userId}::uuid
    where id = ${params.data.logId}::uuid
  `).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError) throw Object.assign(new Error("A daily log already exists for this work order and date"), { statusCode: 409 });
    throw error;
  });
  return { status: "saved" };
});

async function postLabourAndPlantCost(tx: PrismaTypes.TransactionClient, logId: string) {
  const warnings: string[] = [];
  const labourRows = await tx.$queryRaw<Array<{ id: string; worker_id: string | null; trade_id: string | null; cost_code_id: string | null; regular_hours: Prisma.Decimal; ot_hours: Prisma.Decimal; worker_name: string }>>(Prisma.sql`
    select labour.id, labour.worker_id, coalesce(labour.trade_id, worker.trade_id) as trade_id, labour.cost_code_id, labour.regular_hours, labour.ot_hours,
      coalesce(worker.name, 'Unnamed worker') as worker_name
    from public.daily_log_labour labour
    left join public.company_workers worker on worker.id = labour.worker_id
    where labour.daily_log_id = ${logId}::uuid
  `);
  for (const line of labourRows) {
    const workerRate = line.worker_id ? await tx.$queryRaw<Array<{ regular: Prisma.Decimal; overtime: Prisma.Decimal }>>(Prisma.sql`
      select regular, overtime from public.labour_rates
      where worker_id = ${line.worker_id}::uuid and effective_from <= (select log_date from public.daily_logs where id = ${logId}::uuid)
        and (effective_to is null or effective_to >= (select log_date from public.daily_logs where id = ${logId}::uuid))
      order by effective_from desc limit 1
    `) : [];
    const tradeRate = workerRate[0] ? [] : line.trade_id ? await tx.$queryRaw<Array<{ regular: Prisma.Decimal; overtime: Prisma.Decimal }>>(Prisma.sql`
      select regular, overtime from public.labour_rates
      where trade_id = ${line.trade_id}::uuid and effective_from <= (select log_date from public.daily_logs where id = ${logId}::uuid)
        and (effective_to is null or effective_to >= (select log_date from public.daily_logs where id = ${logId}::uuid))
      order by effective_from desc limit 1
    `) : [];
    const rate = workerRate[0] ?? tradeRate[0];
    if (rate) {
      const regularAmount = line.regular_hours.mul(rate.regular);
      const overtimeAmount = line.ot_hours.mul(rate.overtime);
      const amount = regularAmount.add(overtimeAmount);
      await tx.$executeRaw(Prisma.sql`
        insert into public.cost_transactions (project_id, cost_code_id, category, txn_date, qty, rate, amount, source_type, source_id, source_line_id)
        select dl.project_id, ${line.cost_code_id ?? null}::uuid, 'Labour', dl.log_date,
          ${line.regular_hours.add(line.ot_hours)}, ${rate.regular}, ${amount}, 'daily_log', dl.id, ${line.id}::uuid
        from public.daily_logs dl where dl.id = ${logId}::uuid
        on conflict (source_type, source_id, source_line_id) where reversal_of is null and source_line_id is not null do nothing
      `);
    } else if (line.regular_hours.add(line.ot_hours).greaterThan(0)) {
      warnings.push(`No labour rate for ${line.worker_name} on this date — no labour cost was posted`);
    }
  }
  const equipmentRows = await tx.$queryRaw<Array<{ id: string; equipment_id: string | null; equipment_class: string | null; equipment_name: string; cost_code_id: string | null; worked_hours: Prisma.Decimal; idle_hours: Prisma.Decimal }>>(Prisma.sql`
    select equipment.id, equipment.equipment_id, plant.class as equipment_class, coalesce(plant.name, 'Unnamed plant') as equipment_name,
      equipment.cost_code_id, equipment.worked_hours, equipment.idle_hours
    from public.daily_log_equipment equipment
    left join public.company_equipment plant on plant.id = equipment.equipment_id
    where equipment.daily_log_id = ${logId}::uuid
  `);
  for (const line of equipmentRows) {
    const rateRows = line.equipment_id ? await tx.$queryRaw<Array<{ hourly: Prisma.Decimal; idle_hourly: Prisma.Decimal }>>(Prisma.sql`
      select hourly, idle_hourly from public.equipment_rates
      where (equipment_id = ${line.equipment_id}::uuid or (equipment_id is null and equipment_class = ${line.equipment_class}))
        and effective_from <= (select log_date from public.daily_logs where id = ${logId}::uuid)
        and (effective_to is null or effective_to >= (select log_date from public.daily_logs where id = ${logId}::uuid))
      order by (equipment_id is null), effective_from desc limit 1
    `) : [];
    const rate = rateRows[0];
    if (rate) {
      const amount = line.worked_hours.mul(rate.hourly).add(line.idle_hours.mul(rate.idle_hourly));
      await tx.$executeRaw(Prisma.sql`
        insert into public.cost_transactions (project_id, cost_code_id, category, txn_date, qty, rate, amount, source_type, source_id, source_line_id)
        select dl.project_id, ${line.cost_code_id ?? null}::uuid, 'Equipment', dl.log_date,
          ${line.worked_hours.add(line.idle_hours)}, ${rate.hourly}, ${amount}, 'daily_log', dl.id, ${line.id}::uuid
        from public.daily_logs dl where dl.id = ${logId}::uuid
        on conflict (source_type, source_id, source_line_id) where reversal_of is null and source_line_id is not null do nothing
      `);
    } else if (line.worked_hours.add(line.idle_hours).greaterThan(0)) {
      warnings.push(`No plant rate for ${line.equipment_name} on this date — no plant cost was posted`);
    }
  }
  return warnings;
}

app.get("/projects/:projectId/daily-logs/unpriced", async (request, reply) => {
  const context = await projectContext(request, reply, "cost_items.view");
  if (!context) return;
  return db.$queryRaw(Prisma.sql`${unpricedLinesSql(context.projectId)} order by log_date desc`);
});

app.post("/projects/:projectId/daily-logs/post-missing-costs", async (request, reply) => {
  const context = await projectContext(request, reply, "daily_logs.approve");
  if (!context) return;
  const before = await db.$queryRaw<Array<{ id: string; daily_log_id: string }>>(unpricedLinesSql(context.projectId));
  const logIds = [...new Set(before.map((row) => row.daily_log_id))];
  const warnings: string[] = [];
  for (const logId of logIds) {
    await db.$transaction(async (tx) => { warnings.push(...await postLabourAndPlantCost(tx, logId)); });
  }
  const after = await db.$queryRaw<Array<{ id: string; daily_log_id: string }>>(unpricedLinesSql(context.projectId));
  return { posted: before.length - after.length, still_missing: after.length, warnings: [...new Set(warnings)] };
});

function unpricedLinesSql(projectId: string) {
  return Prisma.sql`
    select * from (
      select 'Labour' as kind, line.id, dl.id as daily_log_id, dl.log_date, coalesce(worker.name, trade.name, 'Unnamed worker') as name,
        (line.regular_hours + line.ot_hours)::float8 as hours
      from public.daily_log_labour line
      join public.daily_logs dl on dl.id = line.daily_log_id
      left join public.company_workers worker on worker.id = line.worker_id
      left join public.trades trade on trade.id = coalesce(line.trade_id, worker.trade_id)
      where dl.project_id = ${projectId}::uuid and dl.status = 'Approved' and line.regular_hours + line.ot_hours > 0
        and not exists (select 1 from public.cost_transactions ct where ct.source_type = 'daily_log' and ct.source_line_id = line.id and ct.reversal_of is null)
      union all
      select 'Plant' as kind, line.id, dl.id as daily_log_id, dl.log_date, coalesce(plant.asset_tag || ' ' || plant.name, 'Unnamed plant') as name,
        (line.worked_hours + line.idle_hours)::float8 as hours
      from public.daily_log_equipment line
      join public.daily_logs dl on dl.id = line.daily_log_id
      left join public.company_equipment plant on plant.id = line.equipment_id
      where dl.project_id = ${projectId}::uuid and dl.status = 'Approved' and line.worked_hours + line.idle_hours > 0
        and not exists (select 1 from public.cost_transactions ct where ct.source_type = 'daily_log' and ct.source_line_id = line.id and ct.reversal_of is null)
    ) unpriced
  `;
}

app.post("/projects/:projectId/daily-logs/:logId/:command", async (request, reply) => {
  const params = z.object({ projectId: z.uuid(), logId: z.uuid(), command: z.enum(["submit", "approve", "reject", "reopen"])}).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid daily log command" });
  const context = await projectContext(request, reply, documentCommandPermission("daily_logs", params.data.command));
  if (!context) return;

  const rows = await db.$queryRaw<Array<{ id: string; status: string; work_order_id: string | null; foreman_user_id: string; log_date: Date }>>(Prisma.sql`
    select id, status, work_order_id, foreman_user_id, log_date from public.daily_logs where id = ${params.data.logId}::uuid and project_id = ${params.data.projectId}::uuid
  `);
  if (!rows[0]) return reply.code(404).send({ error: "Daily log not found" });
  const command = params.data.command;
  const current = rows[0].status;
  if (!nextDocumentStatus(current, command)) return reply.code(409).send({ error: `A ${current.toLowerCase()} daily log cannot be ${command === "submit" ? "submitted" : command === "approve" ? "approved" : command === "reject" ? "rejected" : "reopened"}` });
  if (command === "reject" && !rejectDailyLogSchema.safeParse(request.body).success) return reply.code(400).send({ error: "Give a reason for the rejection" });
  if (command === "submit") {
    const counts = await db.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
      select (select count(*) from public.daily_log_quantities where daily_log_id = ${params.data.logId}::uuid)
        + (select count(*) from public.daily_log_labour where daily_log_id = ${params.data.logId}::uuid)
        + (select count(*) from public.daily_log_equipment where daily_log_id = ${params.data.logId}::uuid)
        + (select count(*) from public.daily_log_materials where daily_log_id = ${params.data.logId}::uuid)
        + (select count(*) from public.daily_log_delays where daily_log_id = ${params.data.logId}::uuid) as count
    `);
    if (Number(counts[0]?.count ?? 0) === 0) return reply.code(409).send({ error: "Add at least one line (work done, labour, plant, materials or delays) before submitting" });
  }
  if (command === "approve") {
    const short = await db.$queryRaw<Array<{ material: string; store: string; needed: Prisma.Decimal; on_hand: Prisma.Decimal }>>(Prisma.sql`
      with needed as (
        select store_id, material_id, sum(qty) as qty from public.daily_log_materials
        where daily_log_id = ${params.data.logId}::uuid and store_id is not null and material_id is not null
        group by store_id, material_id
      )
      select material.code as material, store.code as store, needed.qty as needed, coalesce(balance.qty, 0) as on_hand
      from needed
      join public.materials material on material.id = needed.material_id
      join public.stores store on store.id = needed.store_id
      left join public.stock_balances balance on balance.store_id = needed.store_id and balance.material_id = needed.material_id
      where coalesce(balance.qty, 0) < needed.qty
    `);
    if (short[0]) return reply.code(409).send({ error: `Not enough ${short[0].material} in store ${short[0].store}: needs ${short[0].needed.toString()}, has ${short[0].on_hand.toString()}` });
  }

  const warnings: string[] = [];
  if (command === "approve") {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`update public.daily_logs set status = 'Approved', approved_at = now(), approved_by = ${context.userId}::uuid, updated_by = ${context.userId}::uuid where id = ${params.data.logId}::uuid`);
      const materialRows = await tx.$queryRaw<Array<{ id: string; store_id: string; material_id: string; cost_code_id: string | null; qty: Prisma.Decimal; unit_cost: Prisma.Decimal }>>(Prisma.sql`
        select line.id, line.store_id, line.material_id, line.cost_code_id, line.qty, coalesce(balance.weighted_average_cost, 0) as unit_cost
        from public.daily_log_materials line
        left join public.stock_balances balance on balance.store_id = line.store_id and balance.material_id = line.material_id
        where line.daily_log_id = ${params.data.logId}::uuid and line.store_id is not null and line.material_id is not null and line.qty > 0
      `);
      for (const line of materialRows) {
        await tx.$executeRaw(Prisma.sql`
          insert into public.stock_transactions (project_id, store_id, material_id, type, qty, unit_cost, source_type, source_id, source_line_id, cost_code_id, txn_date)
          values (${context.projectId}::uuid, ${line.store_id}::uuid, ${line.material_id}::uuid, 'issue', ${line.qty.negated()}, ${line.unit_cost},
            'daily_log', ${params.data.logId}::uuid, ${line.id}::uuid, ${line.cost_code_id}::uuid, ${rows[0].log_date})
          on conflict (source_type, source_id, source_line_id) do nothing
        `);
        await tx.$executeRaw(Prisma.sql`
          insert into public.cost_transactions (project_id, cost_code_id, category, txn_date, qty, rate, amount, source_type, source_id, source_line_id)
          values (${context.projectId}::uuid, ${line.cost_code_id}::uuid, 'Materials', ${rows[0].log_date}, ${line.qty}, ${line.unit_cost}, ${line.qty.mul(line.unit_cost)},
            'daily_log', ${params.data.logId}::uuid, ${line.id}::uuid)
          on conflict (source_type, source_id, source_line_id) where reversal_of is null and source_line_id is not null do nothing
        `);
      }
      const quantityRows = await tx.$queryRaw<Array<{ work_order_id: string; qty: Prisma.Decimal }>>(Prisma.sql`
        select work_order_id, sum(qty) as qty from public.daily_log_quantities
        where daily_log_id = ${params.data.logId}::uuid and work_order_id is not null group by work_order_id
      `);
      for (const quantity of quantityRows) {
        await tx.$executeRaw(Prisma.sql`update public.work_orders set actual_quantity = actual_quantity + ${quantity.qty}, updated_by = ${context.userId}::uuid where id = ${quantity.work_order_id}::uuid`);
      }
      await tx.$executeRaw(Prisma.sql`insert into public.timesheets (project_id, week_start, worker_id)
        select distinct dl.project_id, date_trunc('week', dl.log_date)::date, labour.worker_id
        from public.daily_log_labour labour
        join public.daily_logs dl on dl.id = labour.daily_log_id
        where labour.daily_log_id = ${params.data.logId}::uuid and labour.worker_id is not null
        on conflict (project_id, week_start, worker_id) do nothing`);
      warnings.push(...await postLabourAndPlantCost(tx, params.data.logId));
      await tx.$executeRaw(Prisma.sql`insert into public.timesheet_lines (timesheet_id, log_date, cost_code_id, regular_hours, ot_hours, source_daily_log_id, source_line_id)
        select ts.id, dl.log_date, labour.cost_code_id, labour.regular_hours, labour.ot_hours, dl.id, labour.id
        from public.daily_log_labour labour
        join public.daily_logs dl on dl.id = labour.daily_log_id
        join public.timesheets ts on ts.project_id = dl.project_id
          and ts.worker_id = labour.worker_id
          and ts.week_start = date_trunc('week', dl.log_date)::date
        where labour.daily_log_id = ${params.data.logId}::uuid
        on conflict do nothing`);
    });
  } else if (command === "submit") {
    await db.$executeRaw(Prisma.sql`update public.daily_logs set status = 'Submitted', submitted_at = now(), updated_by = ${context.userId}::uuid where id = ${params.data.logId}::uuid`);
  } else if (command === "reopen") {
    await db.$transaction(async (tx) => {
      const quantityRows = await tx.$queryRaw<Array<{ work_order_id: string; qty: Prisma.Decimal }>>(Prisma.sql`
        select work_order_id, sum(qty) as qty from public.daily_log_quantities
        where daily_log_id = ${params.data.logId}::uuid and work_order_id is not null group by work_order_id
      `);
      for (const quantity of quantityRows) {
        await tx.$executeRaw(Prisma.sql`update public.work_orders set actual_quantity = greatest(actual_quantity - ${quantity.qty}, 0), updated_by = ${context.userId}::uuid where id = ${quantity.work_order_id}::uuid`);
      }
      await tx.$executeRaw(Prisma.sql`delete from public.timesheet_lines where source_daily_log_id = ${params.data.logId}::uuid`);
      await tx.$executeRaw(Prisma.sql`
        insert into public.cost_transactions (
          project_id, wbs_node_id, cost_code_id, category, txn_date, qty, unit_id, rate, amount,
          source_type, source_id, source_line_id, reversal_of
        )
        select project_id, wbs_node_id, cost_code_id, category, txn_date, qty, unit_id, rate, -amount,
          source_type, source_id, source_line_id, id
        from public.cost_transactions
        where source_type = 'daily_log' and source_id = ${params.data.logId}::uuid
          and reversal_of is null
          and not exists (select 1 from public.cost_transactions reversal where reversal.reversal_of = cost_transactions.id)
      `);
      await tx.$executeRaw(Prisma.sql`
        insert into public.stock_transactions (project_id, store_id, material_id, type, qty, unit_cost, source_type, source_id, source_line_id, cost_code_id)
        select project_id, store_id, material_id, 'return', -qty, unit_cost, 'daily_log_reversal', source_id, source_line_id, cost_code_id
        from public.stock_transactions
        where source_type = 'daily_log' and source_id = ${params.data.logId}::uuid
        on conflict (source_type, source_id, source_line_id) do nothing
      `);
      for (const table of ["daily_log_quantities", "daily_log_labour", "daily_log_equipment", "daily_log_materials"]) {
        await tx.$executeRaw(Prisma.sql`update ${Prisma.raw(`public.${table}`)} set id = gen_random_uuid() where daily_log_id = ${params.data.logId}::uuid`);
      }
      await tx.$executeRaw(Prisma.sql`update public.daily_logs set status = 'Draft', approved_at = null, approved_by = null, updated_by = ${context.userId}::uuid where id = ${params.data.logId}::uuid`);
    });
  } else {
    const reason = rejectDailyLogSchema.parse(request.body).reason;
    await db.$executeRaw(Prisma.sql`update public.daily_logs set status = 'Rejected', rejected_at = now(), rejected_by = ${context.userId}::uuid, rejection_reason = ${reason}, updated_by = ${context.userId}::uuid where id = ${params.data.logId}::uuid`);
  }
  const updated = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`select ${dailyLogColumns} ${dailyLogJoins} where dl.id = ${params.data.logId}::uuid`);
  const date = rows[0].log_date.toISOString().slice(0, 10);
  if (command === "submit") {
    await notify(service, context.userId, await usersWithPermission(service, context.projectId, "daily_logs.approve"), "daily_log", params.data.logId,
      "Daily log waiting for approval", `The daily log for ${date} was submitted and is waiting for your approval.`);
  } else {
    const verb = command === "approve" ? "approved" : command === "reject" ? "rejected" : "reopened for changes";
    await notify(service, context.userId, [rows[0].foreman_user_id], "daily_log", params.data.logId,
      `Daily log ${verb}`, `Your daily log for ${date} was ${verb}.${command === "reject" ? ` Reason: ${rejectDailyLogSchema.parse(request.body).reason}` : ""}`);
  }
  return { ...updated[0], warnings };
});

app.get("/projects/:projectId/timesheets", async (request, reply) => {
  const context = await projectContext(request, reply, "timesheets.view");
  if (!context) return;
  const projectId = (request.params as { projectId: string }).projectId;
  return db.$queryRaw(Prisma.sql`
    select ts.id, ts.project_id, ts.week_start, ts.worker_id, ts.status, ts.submitted_at, ts.approved_at, ts.approved_by,
      worker.employee_no, worker.name as worker_name,
      (select string_agg(crew.name, ', ' order by crew.name) from public.crew_members member join public.company_crews crew on crew.id = member.crew_id and crew.active where member.worker_id = worker.id) as teams,
      coalesce(sum(line.regular_hours), 0)::text as regular_hours,
      coalesce(sum(line.ot_hours), 0)::text as ot_hours
    from public.timesheets ts
    join public.company_workers worker on worker.id = ts.worker_id
    left join public.timesheet_lines line on line.timesheet_id = ts.id
    where ts.project_id = ${projectId}::uuid
    group by ts.id, worker.id
    order by ts.week_start desc, worker.name
  `);
});

app.get("/projects/:projectId/timesheets/:timesheetId/lines", async (request, reply) => {
  const context = await projectContext(request, reply, "timesheets.view");
  if (!context) return;
  const params = z.object({ projectId: z.uuid(), timesheetId: z.uuid() }).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid timesheet" });
  return db.$queryRaw(Prisma.sql`
    select line.id, line.log_date, line.regular_hours::float8 as regular_hours, line.ot_hours::float8 as ot_hours,
      cost.code as cost_code, line.source_daily_log_id, dl.summary as daily_log_summary
    from public.timesheet_lines line
    join public.timesheets ts on ts.id = line.timesheet_id
    left join public.cost_codes cost on cost.id = line.cost_code_id
    left join public.daily_logs dl on dl.id = line.source_daily_log_id
    where ts.id = ${params.data.timesheetId}::uuid and ts.project_id = ${context.projectId}::uuid
    order by line.log_date
  `);
});

app.post("/projects/:projectId/timesheets/:timesheetId/:command", async (request, reply) => {
  const params = z.object({ projectId: z.uuid(), timesheetId: z.uuid(), command: z.enum(["submit", "approve", "reject", "reopen"])}).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid timesheet command" });
  const context = await projectContext(request, reply, documentCommandPermission("timesheets", params.data.command));
  if (!context) return;
  const current = await db.$queryRaw<Array<{ id: string; status: string }>>(Prisma.sql`
    select id, status from public.timesheets where id = ${params.data.timesheetId}::uuid and project_id = ${params.data.projectId}::uuid
  `);
  if (!current[0]) return reply.code(404).send({ error: "Timesheet not found" });
  const nextStatus = nextDocumentStatus(current[0].status, params.data.command);
  const pastTense = { submit: "submitted", approve: "approved", reject: "rejected", reopen: "reopened" } as const;
  if (!nextStatus) return reply.code(409).send({ error: `A ${current[0].status.toLowerCase()} timesheet cannot be ${pastTense[params.data.command]}` });
  await db.$executeRaw(Prisma.sql`
    update public.timesheets set status = ${nextStatus},
      submitted_at = case when ${params.data.command} = 'submit' then now() else submitted_at end,
      approved_at = case when ${params.data.command} = 'approve' then now() else approved_at end,
      approved_by = case when ${params.data.command} = 'approve' then ${context.userId}::uuid else approved_by end,
      updated_at = now() where id = ${params.data.timesheetId}::uuid
  `);
  return { id: params.data.timesheetId, status: nextStatus };
});

app.get("/projects/:projectId/timesheets/export.csv", async (request, reply) => {
  const context = await projectContext(request, reply, "timesheets.view");
  if (!context) return;
  const projectId = (request.params as { projectId: string }).projectId;
  const rows = await db.$queryRaw<Array<{ employee_no: string; worker_name: string; teams: string | null; week_start: Date; regular_hours: string; ot_hours: string; status: string }>>(Prisma.sql`
    select worker.employee_no, worker.name as worker_name, ts.week_start,
      (select string_agg(crew.name, ', ' order by crew.name) from public.crew_members member join public.company_crews crew on crew.id = member.crew_id and crew.active where member.worker_id = worker.id) as teams,
      coalesce(sum(line.regular_hours), 0)::text as regular_hours,
      coalesce(sum(line.ot_hours), 0)::text as ot_hours, ts.status
    from public.timesheets ts
    join public.company_workers worker on worker.id = ts.worker_id
    left join public.timesheet_lines line on line.timesheet_id = ts.id
    where ts.project_id = ${projectId}::uuid
    group by ts.id, worker.id order by ts.week_start desc, worker.name
  `);
  const csv = ["employee_no,worker,team,week_start,regular_hours,ot_hours,status", ...rows.map((row) => [row.employee_no, row.worker_name, row.teams ?? "", row.week_start.toISOString().slice(0, 10), row.regular_hours, row.ot_hours, row.status].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))].join("\n");
  reply.header("content-type", "text/csv; charset=utf-8");
  reply.header("content-disposition", "attachment; filename=timesheets.csv");
  return reply.send(csv);
});

app.get("/projects/:projectId/work-orders/:workOrderId/events", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.view");
  if (!context) return;
  const params = workOrderIdSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid work order reference" });
  return db.workOrderEvent.findMany({
    where: { project_id: context.projectId, work_order_id: params.data.workOrderId },
    orderBy: { created_at: "desc" },
    select: { id: true, event_type: true, previous_value: true, new_value: true, actor_id: true, created_at: true }
  });
});

registerEntityRoutes(service, "field");

await service.start();
