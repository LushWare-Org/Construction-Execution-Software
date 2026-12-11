import { z } from "zod";
import { createService, registerEntityRoutes, Prisma } from "@cems/shared";

const service = createService("cost", 4004);
const { app, db, companyContext, projectContext } = service;

registerEntityRoutes(service, "cost");

const projectParamsSchema = z.object({ projectId: z.uuid() });
const rateSchema = z.object({
  worker_id: z.uuid().nullable().optional(),
  trade_id: z.uuid().nullable().optional(),
  regular: z.coerce.number().nonnegative(),
  overtime: z.coerce.number().nonnegative(),
  effective_from: z.iso.date(),
  effective_to: z.iso.date().nullable().optional()
}).refine((value) => value.worker_id || value.trade_id, "Worker or trade is required");

app.get("/company/labour-rates", async (request, reply) => {
  const context = await companyContext(request, reply, "labour_rates.view");
  if (!context) return;
  return db.$queryRaw(Prisma.sql`select lr.*, worker.name as worker_name, trade.name as trade_name
    from public.labour_rates lr
    left join public.company_workers worker on worker.id = lr.worker_id
    left join public.trades trade on trade.id = lr.trade_id
    order by lr.effective_from desc`);
});

app.post("/company/labour-rates", async (request, reply) => {
  const context = await companyContext(request, reply, "labour_rates.create");
  if (!context) return;
  const parsed = rateSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid labour rate", details: z.flattenError(parsed.error) });
  const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    insert into public.labour_rates (worker_id, trade_id, regular, overtime, effective_from, effective_to)
    values (${parsed.data.worker_id ?? null}::uuid, ${parsed.data.trade_id ?? null}::uuid,
      ${parsed.data.regular}, ${parsed.data.overtime}, ${parsed.data.effective_from}::date, ${parsed.data.effective_to ?? null}::date)
    returning *
  `);
  return reply.code(201).send(rows[0]);
});

const equipmentRateSchema = z.object({
  equipment_id: z.uuid().nullable().optional(),
  equipment_class: z.string().trim().max(100).nullable().optional(),
  hourly: z.coerce.number().nonnegative(),
  idle_hourly: z.coerce.number().nonnegative(),
  effective_from: z.iso.date(),
  effective_to: z.iso.date().nullable().optional()
}).refine((value) => value.equipment_id || value.equipment_class, "Equipment or class is required");

app.get("/company/equipment-rates", async (request, reply) => {
  const context = await companyContext(request, reply, "equipment_rates.view");
  if (!context) return;
  return db.$queryRaw(Prisma.sql`select er.*, equipment.name as equipment_name
    from public.equipment_rates er
    left join public.company_equipment equipment on equipment.id = er.equipment_id
    order by er.effective_from desc`);
});

app.post("/company/equipment-rates", async (request, reply) => {
  const context = await companyContext(request, reply, "equipment_rates.create");
  if (!context) return;
  const parsed = equipmentRateSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid equipment rate", details: z.flattenError(parsed.error) });
  const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    insert into public.equipment_rates (equipment_id, equipment_class, hourly, idle_hourly, effective_from, effective_to)
    values (${parsed.data.equipment_id ?? null}::uuid, ${parsed.data.equipment_class ?? null},
      ${parsed.data.hourly}, ${parsed.data.idle_hourly}, ${parsed.data.effective_from}::date, ${parsed.data.effective_to ?? null}::date)
    returning *
  `);
  return reply.code(201).send(rows[0]);
});

app.get("/projects/:projectId/commitments", async (request, reply) => {
  const context = await projectContext(request, reply, "cost_items.view");
  if (!context) return;
  const params = projectParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project" });
  return db.$queryRaw(Prisma.sql`
    select c.*, po.po_number, po.material
    from public.commitments c
    left join public.purchase_orders po on po.id = c.source_id
    where c.project_id = ${params.data.projectId}::uuid
    order by c.created_at desc
  `);
});

app.get("/projects/:projectId/cost-ledger/export.csv", async (request, reply) => {
  const context = await projectContext(request, reply, "cost_items.view");
  if (!context) return;
  const params = projectParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project" });
  const rows = await db.$queryRaw<Array<{ txn_date: Date; category: string; cost_code: string | null; source_type: string; qty: Prisma.Decimal; rate: Prisma.Decimal; amount: Prisma.Decimal }>>(Prisma.sql`
    select ct.txn_date, ct.category, cost.code as cost_code, ct.source_type, ct.qty, ct.rate, ct.amount
    from public.cost_transactions ct left join public.cost_codes cost on cost.id = ct.cost_code_id
    where ct.project_id = ${params.data.projectId}::uuid order by ct.txn_date desc
  `);
  const csv = ["txn_date,category,cost_code,source_type,qty,rate,amount", ...rows.map((row) => [row.txn_date.toISOString().slice(0, 10), row.category, row.cost_code ?? "", row.source_type, row.qty.toString(), row.rate.toString(), row.amount.toString()].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))].join("\n");
  reply.header("content-type", "text/csv; charset=utf-8");
  reply.header("content-disposition", "attachment; filename=cost-ledger.csv");
  return reply.send(csv);
});

app.get("/projects/:projectId/cost-ledger", async (request, reply) => {
  const context = await projectContext(request, reply, "cost_items.view");
  if (!context) return;
  const params = projectParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project" });
  const rows = await db.$queryRaw(Prisma.sql`
    select ct.*, cost.code as cost_code
    from public.cost_transactions ct
    left join public.cost_codes cost on cost.id = ct.cost_code_id
    where ct.project_id = ${params.data.projectId}::uuid
    order by ct.txn_date desc, ct.created_at desc
  `);
  return rows;
});

app.get("/projects/:projectId/cost-report/export.csv", async (request, reply) => {
  const context = await projectContext(request, reply, "cost_items.view");
  if (!context) return;
  const params = projectParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project" });
  const rows = await db.$queryRaw<Array<{ code: string; name: string; budget: string; committed: string; actual: string }>>(Prisma.sql`
    select cost_code.code, cost_code.name,
      coalesce(sum(budget_line.amount), 0)::text as budget,
      coalesce((select sum(commitment.remaining) from public.commitments commitment where commitment.project_id = ${params.data.projectId}::uuid and commitment.cost_code_id = cost_code.id), 0)::text as committed,
      coalesce((select sum(transaction.amount) from public.cost_transactions transaction where transaction.project_id = ${params.data.projectId}::uuid and transaction.cost_code_id = cost_code.id), 0)::text as actual
    from public.cost_codes cost_code
    left join public.budget_lines budget_line on budget_line.cost_code_id = cost_code.id and budget_line.project_id = ${params.data.projectId}::uuid
    group by cost_code.id order by cost_code.code
  `);
  const csv = ["code,name,budget,committed,actual", ...rows.map((row) => [row.code, row.name, row.budget, row.committed, row.actual].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))].join("\n");
  reply.header("content-type", "text/csv; charset=utf-8");
  reply.header("content-disposition", "attachment; filename=cost-report.csv");
  return reply.send(csv);
});

app.get("/projects/:projectId/cost-report", async (request, reply) => {
  const context = await projectContext(request, reply, "cost_items.view");
  if (!context) return;
  const params = projectParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project" });
  const rows = await db.$queryRaw(Prisma.sql`
    select cost_code.id, cost_code.code, cost_code.name,
      coalesce(sum(budget_line.amount), 0)::text as budget,
      coalesce((select sum(commitment.remaining) from public.commitments commitment where commitment.project_id = ${params.data.projectId}::uuid and commitment.cost_code_id = cost_code.id), 0)::text as committed,
      coalesce((select sum(transaction.amount) from public.cost_transactions transaction where transaction.project_id = ${params.data.projectId}::uuid and transaction.cost_code_id = cost_code.id), 0)::text as actual
    from public.cost_codes cost_code
    left join public.budget_lines budget_line on budget_line.cost_code_id = cost_code.id
      and budget_line.project_id = ${params.data.projectId}::uuid
    group by cost_code.id
    having coalesce(sum(budget_line.amount), 0) <> 0
      or exists (select 1 from public.commitments c where c.project_id = ${params.data.projectId}::uuid and c.cost_code_id = cost_code.id)
      or exists (select 1 from public.cost_transactions t where t.project_id = ${params.data.projectId}::uuid and t.cost_code_id = cost_code.id)
    order by cost_code.code
  `);
  return rows;
});

await service.start();
