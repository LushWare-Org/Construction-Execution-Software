import { z } from "zod";
import { createService, registerEntityRoutes, Prisma, type Prisma as PrismaTypes } from "@cems/shared";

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
const createWorkOrderSchema = z.object({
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
}).refine((value) => !value.planned_start || !value.planned_finish || value.planned_finish >= value.planned_start, "Finish date must be on or after start date");
const updateWorkOrderSchema = z.object({ status: workOrderStatusSchema });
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
    data: { ...parsed.data, planned_quantity: parsed.data.planned_quantity ?? null, project_id: context.projectId, created_by: context.userId, updated_by: context.userId },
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
  const context = await projectContext(request, reply, "work_orders.approve");
  if (!context) return;
  const params = z.object({ workOrderId: z.uuid(), command: z.enum(["release", "start", "hold", "complete", "close", "reopen"]) }).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid work order command" });
  const existing = await db.workOrder.findFirst({ where: { id: params.data.workOrderId, project_id: context.projectId }, select: { status: true } });
  if (!existing) return reply.code(404).send({ error: "Work order not found" });
  const commandStatus: Record<string, WorkOrderStatus> = {
    release: "ready", start: "in_progress", hold: "blocked", complete: "completed", close: "completed", reopen: "ready"
  };
  const nextStatus = commandStatus[params.data.command];
  const current = existing.status as WorkOrderStatus;
  if (!statusTransitions[current].includes(nextStatus) && current !== nextStatus) {
    return reply.code(409).send({ error: `Cannot ${params.data.command} work order in ${current} status` });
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
  if (current !== parsed.data.status && !statusTransitions[current].includes(parsed.data.status)) {
    return reply.code(409).send({ error: `Cannot move work order from ${current} to ${parsed.data.status}` });
  }
  const order = await db.workOrder.update({
    where: { id: params.data.workOrderId },
    data: { status: parsed.data.status, updated_by: context.userId },
    select: workOrderSelect
  });
  return serialize(order);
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
  materials: z.array(z.object({ material_id: z.uuid().nullable().optional(), cost_code_id: z.uuid().nullable().optional(), qty: z.number().nonnegative(), unit_id: z.uuid().nullable().optional(), notes: z.string().max(1000).nullable().optional() })).default([]),
  delays: z.array(z.object({ reason: z.string().trim().min(1).max(200), hours: z.number().nonnegative(), constraint_id: z.uuid().nullable().optional(), note: z.string().max(1000).nullable().optional() })).default([])
});
const rejectDailyLogSchema = z.object({ reason: z.string().trim().min(1).max(1000) });

async function notifyDailyLog(userId: string, logId: string, title: string, message: string) {
  const token = process.env.INTERNAL_SERVICE_TOKEN;
  if (!token) return;
  try {
    await fetch("http://127.0.0.1:4006/notifications/create", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-internal-token": token,
        "x-user-id": userId,
        "x-user-role": "admin"
      },
      body: JSON.stringify({ user_id: userId, type: "daily_log", entity_type: "daily_log", entity_id: logId, title, message, send_email: true })
    });
  } catch {
    // Notification delivery must not reverse a valid daily-log command.
  }
}

app.get("/projects/:projectId/daily-logs", async (request, reply) => {
  const context = await projectContext(request, reply, "daily_logs.view");
  if (!context) return;
  const projectId = (request.params as { projectId: string }).projectId;
  return db.$queryRaw(Prisma.sql`
    select id, project_id, work_order_id, crew_id, log_date, foreman_user_id, weather, shift, summary, status,
      submitted_at, approved_at, approved_by, rejected_at, rejected_by, rejection_reason, created_at, updated_at
    from public.daily_logs where project_id = ${projectId}::uuid order by log_date desc, updated_at desc
  `);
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
    returning id, project_id, work_order_id, crew_id, log_date, foreman_user_id, weather, shift, summary, status,
      submitted_at, approved_at, approved_by, rejected_at, rejected_by, rejection_reason, created_at, updated_at
  `);
  return reply.code(201).send(rows[0]);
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
    for (const line of parsed.data.materials) await tx.$executeRaw(Prisma.sql`insert into public.daily_log_materials (daily_log_id, material_id, cost_code_id, qty, unit_id, notes) values (${params.data.logId}::uuid, ${line.material_id ?? null}::uuid, ${line.cost_code_id ?? null}::uuid, ${line.qty}, ${line.unit_id ?? null}::uuid, ${line.notes ?? null})`);
    for (const line of parsed.data.delays) await tx.$executeRaw(Prisma.sql`insert into public.daily_log_delays (daily_log_id, reason, hours, constraint_id, note) values (${params.data.logId}::uuid, ${line.reason}, ${line.hours}, ${line.constraint_id ?? null}::uuid, ${line.note ?? null})`);
  });
  return { status: "saved", logId: params.data.logId };
});

app.post("/projects/:projectId/daily-logs/:logId/:command", async (request, reply) => {
  const context = await projectContext(request, reply, "daily_logs.approve");
  if (!context) return;
  const params = z.object({ projectId: z.uuid(), logId: z.uuid(), command: z.enum(["submit", "approve", "reject", "reopen"])}).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid daily log command" });

  const rows = await db.$queryRaw<Array<{ id: string; status: string; work_order_id: string | null }>>(Prisma.sql`
    select id, status, work_order_id from public.daily_logs where id = ${params.data.logId}::uuid and project_id = ${params.data.projectId}::uuid
  `);
  if (!rows[0]) return reply.code(404).send({ error: "Daily log not found" });
  const command = params.data.command;
  const current = rows[0].status;
  if (command === "submit" && current !== "Draft" && current !== "Rejected") return reply.code(409).send({ error: "Daily log cannot be submitted" });
  if (command === "approve" && current !== "Submitted") return reply.code(409).send({ error: "Daily log must be submitted before approval" });
  if (command === "reopen" && current !== "Approved") return reply.code(409).send({ error: "Only approved logs can be reopened" });
  if (command === "reject") {
    const parsed = rejectDailyLogSchema.safeParse(request.body);
    if (!parsed.success || current !== "Submitted") return reply.code(400).send({ error: "Provide a rejection reason and reject only submitted logs" });
  }

  if (command === "approve") {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`update public.daily_logs set status = 'Approved', approved_at = now(), approved_by = ${context.userId}::uuid, updated_by = ${context.userId}::uuid where id = ${params.data.logId}::uuid`);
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
      const labourRows = await tx.$queryRaw<Array<{ id: string; worker_id: string | null; trade_id: string | null; cost_code_id: string | null; regular_hours: Prisma.Decimal; ot_hours: Prisma.Decimal }>>(Prisma.sql`
        select labour.id, labour.worker_id, labour.trade_id, labour.cost_code_id, labour.regular_hours, labour.ot_hours
        from public.daily_log_labour labour join public.daily_logs dl on dl.id = labour.daily_log_id
        where labour.daily_log_id = ${params.data.logId}::uuid
      `);
      for (const line of labourRows) {
        const workerRate = line.worker_id ? await tx.$queryRaw<Array<{ regular: Prisma.Decimal; overtime: Prisma.Decimal }>>(Prisma.sql`
          select regular, overtime from public.labour_rates
          where worker_id = ${line.worker_id}::uuid and effective_from <= (select log_date from public.daily_logs where id = ${params.data.logId}::uuid)
            and (effective_to is null or effective_to >= (select log_date from public.daily_logs where id = ${params.data.logId}::uuid))
          order by effective_from desc limit 1
        `) : [];
        const tradeRate = workerRate[0] ? [] : line.trade_id ? await tx.$queryRaw<Array<{ regular: Prisma.Decimal; overtime: Prisma.Decimal }>>(Prisma.sql`
          select regular, overtime from public.labour_rates
          where trade_id = ${line.trade_id}::uuid and effective_from <= (select log_date from public.daily_logs where id = ${params.data.logId}::uuid)
            and (effective_to is null or effective_to >= (select log_date from public.daily_logs where id = ${params.data.logId}::uuid))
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
              (${line.regular_hours} + ${line.ot_hours}), ${rate.regular}, ${amount}, 'daily_log', dl.id, ${line.id}::uuid
            from public.daily_logs dl where dl.id = ${params.data.logId}::uuid
            on conflict (source_type, source_id, source_line_id) where reversal_of is null and source_line_id is not null do nothing
          `);
        }
      }
      const equipmentRows = await tx.$queryRaw<Array<{ id: string; equipment_id: string | null; cost_code_id: string | null; worked_hours: Prisma.Decimal; idle_hours: Prisma.Decimal }>>(Prisma.sql`
        select equipment.id, equipment.equipment_id, equipment.cost_code_id, equipment.worked_hours, equipment.idle_hours
        from public.daily_log_equipment equipment where equipment.daily_log_id = ${params.data.logId}::uuid
      `);
      for (const line of equipmentRows) {
        const rateRows = line.equipment_id ? await tx.$queryRaw<Array<{ hourly: Prisma.Decimal; idle_hourly: Prisma.Decimal }>>(Prisma.sql`
          select hourly, idle_hourly from public.equipment_rates
          where equipment_id = ${line.equipment_id}::uuid and effective_from <= (select log_date from public.daily_logs where id = ${params.data.logId}::uuid)
            and (effective_to is null or effective_to >= (select log_date from public.daily_logs where id = ${params.data.logId}::uuid))
          order by effective_from desc limit 1
        `) : [];
        const rate = rateRows[0];
        if (rate) {
          const amount = line.worked_hours.mul(rate.hourly).add(line.idle_hours.mul(rate.idle_hourly));
          await tx.$executeRaw(Prisma.sql`
            insert into public.cost_transactions (project_id, cost_code_id, category, txn_date, qty, rate, amount, source_type, source_id, source_line_id)
            select dl.project_id, ${line.cost_code_id ?? null}::uuid, 'Equipment', dl.log_date,
              (${line.worked_hours} + ${line.idle_hours}), ${rate.hourly}, ${amount}, 'daily_log', dl.id, ${line.id}::uuid
            from public.daily_logs dl where dl.id = ${params.data.logId}::uuid
            on conflict (source_type, source_id, source_line_id) where reversal_of is null and source_line_id is not null do nothing
          `);
        }
      }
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
      `);
      await tx.$executeRaw(Prisma.sql`update public.daily_logs set status = 'Draft', approved_at = null, approved_by = null, updated_by = ${context.userId}::uuid where id = ${params.data.logId}::uuid`);
    });
  } else {
    const reason = rejectDailyLogSchema.parse(request.body).reason;
    await db.$executeRaw(Prisma.sql`update public.daily_logs set status = 'Rejected', rejected_at = now(), rejected_by = ${context.userId}::uuid, rejection_reason = ${reason}, updated_by = ${context.userId}::uuid where id = ${params.data.logId}::uuid`);
  }
  const updated = await db.$queryRaw(Prisma.sql`select id, status, submitted_at, approved_at, approved_by, rejected_at, rejected_by, rejection_reason, updated_at from public.daily_logs where id = ${params.data.logId}::uuid`);
  const titles: Record<string, string> = {
    submit: "Daily log submitted",
    approve: "Daily log approved",
    reject: "Daily log rejected",
    reopen: "Daily log reopened"
  };
  await notifyDailyLog(context.userId, params.data.logId, titles[command], `Daily log ${params.data.logId} was ${command === "approve" ? "approved" : command === "submit" ? "submitted for approval" : command === "reject" ? "rejected" : "reopened"}.`);
  return Array.isArray(updated) ? updated[0] : updated;
});

app.get("/projects/:projectId/timesheets", async (request, reply) => {
  const context = await projectContext(request, reply, "timesheets.view");
  if (!context) return;
  const projectId = (request.params as { projectId: string }).projectId;
  return db.$queryRaw(Prisma.sql`
    select ts.id, ts.project_id, ts.week_start, ts.worker_id, ts.status, ts.submitted_at, ts.approved_at, ts.approved_by,
      worker.employee_no, worker.name as worker_name,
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

app.post("/projects/:projectId/timesheets/:timesheetId/:command", async (request, reply) => {
  const context = await projectContext(request, reply, "timesheets.approve");
  if (!context) return;
  const params = z.object({ projectId: z.uuid(), timesheetId: z.uuid(), command: z.enum(["submit", "approve", "reject", "reopen"])}).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid timesheet command" });
  const current = await db.$queryRaw<Array<{ id: string; status: string }>>(Prisma.sql`
    select id, status from public.timesheets where id = ${params.data.timesheetId}::uuid and project_id = ${params.data.projectId}::uuid
  `);
  if (!current[0]) return reply.code(404).send({ error: "Timesheet not found" });
  const nextStatus = params.data.command === "submit" ? "Submitted" : params.data.command === "approve" ? "Approved" : params.data.command === "reject" ? "Rejected" : "Draft";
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
  const rows = await db.$queryRaw<Array<{ employee_no: string; worker_name: string; week_start: Date; regular_hours: string; ot_hours: string; status: string }>>(Prisma.sql`
    select worker.employee_no, worker.name as worker_name, ts.week_start,
      coalesce(sum(line.regular_hours), 0)::text as regular_hours,
      coalesce(sum(line.ot_hours), 0)::text as ot_hours, ts.status
    from public.timesheets ts
    join public.company_workers worker on worker.id = ts.worker_id
    left join public.timesheet_lines line on line.timesheet_id = ts.id
    where ts.project_id = ${projectId}::uuid
    group by ts.id, worker.id order by ts.week_start desc, worker.name
  `);
  const csv = ["employee_no,worker,week_start,regular_hours,ot_hours,status", ...rows.map((row) => [row.employee_no, row.worker_name, row.week_start.toISOString().slice(0, 10), row.regular_hours, row.ot_hours, row.status].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))].join("\n");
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
