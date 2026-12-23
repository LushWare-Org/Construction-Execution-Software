import { z } from "zod";
import type { FastifyReply, FastifyRequest } from "fastify";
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

async function canViewRates(request: FastifyRequest, reply: FastifyReply, permission: "labour_rates.view" | "equipment_rates.view") {
  const userId = request.user?.id;
  if (!userId) { reply.code(401).send({ error: "Missing user context" }); return false; }
  const rows = await db.$queryRaw<Array<{ allowed: boolean }>>(Prisma.sql`
    select exists (
      select 1 from public.user_roles user_role
      join public.role_permissions grant_row on grant_row.role_id = user_role.role_id
      where user_role.user_id = ${userId}::uuid and grant_row.permission = ${permission}
    ) or exists (
      select 1 from public.project_memberships membership
      left join public.role_permissions grant_row on grant_row.role_id = membership.role_id and grant_row.permission = ${permission}
      where membership.user_id = ${userId}::uuid
        and ((membership.role_id is null and membership.role in ('owner', 'manager')) or grant_row.permission is not null)
    ) as allowed
  `);
  if (!rows[0]?.allowed) { reply.code(403).send({ error: "You do not have access to company rates" }); return false; }
  return true;
}

app.get("/company/labour-rates", async (request, reply) => {
  if (!await canViewRates(request, reply, "labour_rates.view")) return;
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
  if (!await canViewRates(request, reply, "equipment_rates.view")) return;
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
  const context = await projectContext(request, reply, ["cost_items.view", "cost_committed.view"]);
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
  const context = await projectContext(request, reply, ["cost_items.view", "cost_spent.view"]);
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

interface CostReportRow { id: string | null; code: string; name: string; budget: number; committed: number; actual: number }

function costReport(projectId: string) {
  return db.$queryRaw<CostReportRow[]>(Prisma.sql`
    with codes as (
      select cost_code_id from public.budget_lines where project_id = ${projectId}::uuid
      union select cost_code_id from public.commitments where project_id = ${projectId}::uuid
      union select cost_code_id from public.cost_transactions where project_id = ${projectId}::uuid
    )
    select cost_code.id, coalesce(cost_code.code, '—') as code, coalesce(cost_code.name, 'Uncoded (no cost code given)') as name,
      coalesce((select sum(amount) from public.budget_lines line where line.project_id = ${projectId}::uuid and line.cost_code_id is not distinct from codes.cost_code_id), 0)::float8 as budget,
      coalesce((select sum(remaining) from public.commitments commitment where commitment.project_id = ${projectId}::uuid and commitment.cost_code_id is not distinct from codes.cost_code_id), 0)::float8 as committed,
      coalesce((select sum(amount) from public.cost_transactions txn where txn.project_id = ${projectId}::uuid and txn.cost_code_id is not distinct from codes.cost_code_id), 0)::float8 as actual
    from codes
    left join public.cost_codes cost_code on cost_code.id = codes.cost_code_id
    order by cost_code.code nulls last
  `);
}

app.get("/projects/:projectId/cost-report/export.csv", async (request, reply) => {
  const context = await projectContext(request, reply, "cost_items.view");
  if (!context) return;
  const rows = await costReport(context.projectId);
  const csv = ["code,name,budget,committed,actual,remaining", ...rows.map((row) => [row.code, row.name, row.budget, row.committed, row.actual, row.budget - row.committed - row.actual].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))].join("\n");
  reply.header("content-type", "text/csv; charset=utf-8");
  reply.header("content-disposition", "attachment; filename=cost-report.csv");
  return reply.send(csv);
});

app.get("/projects/:projectId/cost-report", async (request, reply) => {
  const context = await projectContext(request, reply, "cost_items.view");
  if (!context) return;
  return costReport(context.projectId);
});

const budgetLineSchema = z.object({
  cost_code_id: z.uuid(),
  wbs_node_id: z.uuid().nullable().optional(),
  category: z.enum(["Labour", "Materials", "Equipment", "Subcontract", "Overheads"]),
  qty: z.number().nonnegative().optional(),
  hours: z.number().nonnegative().optional(),
  amount: z.number().nonnegative()
});

async function currentBudgetId(projectId: string) {
  const existing = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`select id from public.budgets where project_id = ${projectId}::uuid order by version desc limit 1`);
  if (existing[0]) return existing[0].id;
  const created = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    insert into public.budgets (project_id, version, type, status) values (${projectId}::uuid, 1, 'original', 'Approved')
    on conflict (project_id, version) do update set updated_at = now() returning id
  `);
  return created[0].id;
}

app.get("/projects/:projectId/budget-lines", async (request, reply) => {
  const context = await projectContext(request, reply, ["cost_items.view", "cost_budget.view"]);
  if (!context) return;
  return db.$queryRaw(Prisma.sql`
    select line.id, line.cost_code_id, line.wbs_node_id, line.category, line.qty::float8 as qty, line.hours::float8 as hours, line.amount::float8 as amount,
      cost.code as cost_code, cost.name as cost_name, wbs.code as wbs_code, wbs.name as wbs_name
    from public.budget_lines line
    left join public.cost_codes cost on cost.id = line.cost_code_id
    left join public.wbs_nodes wbs on wbs.id = line.wbs_node_id
    where line.project_id = ${context.projectId}::uuid
    order by cost.code nulls last, line.category
  `);
});

app.post("/projects/:projectId/budget-lines", async (request, reply) => {
  const context = await projectContext(request, reply, "cost_items.edit");
  if (!context) return;
  const parsed = budgetLineSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid budget line" });
  const budgetId = await currentBudgetId(context.projectId);
  const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    insert into public.budget_lines (budget_id, project_id, cost_code_id, wbs_node_id, category, qty, hours, amount)
    values (${budgetId}::uuid, ${context.projectId}::uuid, ${parsed.data.cost_code_id}::uuid, ${parsed.data.wbs_node_id ?? null}::uuid,
      ${parsed.data.category}, ${parsed.data.qty ?? 0}, ${parsed.data.hours ?? 0}, ${parsed.data.amount})
    returning id
  `);
  return reply.code(201).send(rows[0]);
});

app.patch("/projects/:projectId/budget-lines/:id", async (request, reply) => {
  const context = await projectContext(request, reply, "cost_items.edit");
  if (!context) return;
  const params = z.object({ id: z.uuid() }).safeParse(request.params);
  const parsed = budgetLineSchema.partial().safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid budget line" });
  const value = parsed.data;
  const updated = await db.$executeRaw(Prisma.sql`
    update public.budget_lines set
      cost_code_id = coalesce(${value.cost_code_id ?? null}::uuid, cost_code_id),
      wbs_node_id = case when ${"wbs_node_id" in value} then ${value.wbs_node_id ?? null}::uuid else wbs_node_id end,
      category = coalesce(${value.category ?? null}, category),
      qty = coalesce(${value.qty ?? null}, qty),
      hours = coalesce(${value.hours ?? null}, hours),
      amount = coalesce(${value.amount ?? null}, amount)
    where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
  `);
  if (updated === 0) return reply.code(404).send({ error: "Budget line not found" });
  return { status: "saved" };
});

app.delete("/projects/:projectId/budget-lines/:id", async (request, reply) => {
  const context = await projectContext(request, reply, "cost_items.delete");
  if (!context) return;
  const params = z.object({ id: z.uuid() }).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid budget line" });
  const removed = await db.$executeRaw(Prisma.sql`delete from public.budget_lines where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid`);
  if (removed === 0) return reply.code(404).send({ error: "Budget line not found" });
  return reply.code(204).send();
});

await service.start();
