import { z } from "zod";
import { notify, planPoCancel, planPoChange, Prisma, scoreSupplier, usersWithPermission, type ChangeableLine, type Service, type SupplierStats } from "@cems/shared";

type Client = Pick<Service["db"], "$queryRaw">;
const failure = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });

async function changeableLines(client: Client, projectId: string, poId: string) {
  return client.$queryRaw<ChangeableLine[]>(Prisma.sql`
    select pol.id::text as id, coalesce(material.name, nullif(pol.description, ''), 'Material') as material, unit.code as unit,
      pol.qty::float8 as qty, pol.rate::float8 as rate, pol.agreed_rate::float8 as agreed_rate,
      balance.kept::float8 as kept, balance.cancelled::float8 as cancelled, balance.returned_for_credit::float8 as returned_for_credit
    from public.purchase_order_lines pol
    join public.purchase_order_line_receipts balance on balance.purchase_order_line_id = pol.id
    left join public.materials material on material.id = pol.material_id
    left join public.units unit on unit.id = pol.unit_id
    where pol.project_id = ${projectId}::uuid and pol.purchase_order_id = ${poId}::uuid
    order by pol.created_at`);
}

const changeSchema = z.object({
  reason: z.string().trim().max(1000).default(""),
  required_date: z.iso.date().nullable().optional(),
  lines: z.array(z.object({ id: z.uuid(), qty: z.number().nonnegative(), rate: z.number().nonnegative() })).max(200)
});

export function registerPoChangeRoutes(service: Service) {
  const { app, db, projectContext } = service;

  async function order(projectId: string, poId: string) {
    const rows = await db.$queryRaw<Array<{ status: string; po_number: string | null; required_date: string | null; revision: number }>>(Prisma.sql`
      select status, po_number, required_date::text as required_date, revision from public.purchase_orders where id = ${poId}::uuid and project_id = ${projectId}::uuid`);
    return rows[0] ?? null;
  }

  const refreshCommitments = (tx: Pick<Service["db"], "$executeRaw">, poId: string) => tx.$executeRaw(Prisma.sql`
    update public.commitments c set amount = pol.amount, remaining = greatest((balance.expected - balance.kept) * pol.rate, 0), updated_at = now()
    from public.purchase_order_lines pol
    join public.purchase_order_line_receipts balance on balance.purchase_order_line_id = pol.id
    where c.source_type = 'purchase_order' and c.source_line_id = pol.id and pol.purchase_order_id = ${poId}::uuid`);

  app.get("/projects/:projectId/purchase-orders/:poId/revisions", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.view");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), poId: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid purchase order" });
    return db.$queryRaw(Prisma.sql`
      select revision.id, revision.revision, revision.kind, revision.reason, revision.changes, revision.needs_approval, revision.created_at,
        coalesce(nullif(person.full_name, ''), person.email) as created_by_name
      from public.purchase_order_revisions revision left join public.users person on person.id = revision.created_by
      where revision.project_id = ${context.projectId}::uuid and revision.purchase_order_id = ${params.data.poId}::uuid
      order by revision.revision desc`);
  });

  app.get("/projects/:projectId/purchase-orders/:poId/changeable", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.view");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), poId: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid purchase order" });
    return changeableLines(db, context.projectId, params.data.poId);
  });

  app.post("/projects/:projectId/purchase-orders/:poId/change", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.edit");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), poId: z.uuid() }).safeParse(request.params);
    const body = changeSchema.safeParse(request.body);
    if (!params.success) return reply.code(400).send({ error: "Invalid purchase order" });
    if (!body.success) return reply.code(400).send({ error: body.error.issues[0]?.message ?? "Invalid change" });
    const po = await order(context.projectId, params.data.poId);
    if (!po) return reply.code(404).send({ error: "Purchase order not found" });
    const input = body.data;
    const dateChanged = input.required_date !== undefined && (input.required_date ?? null) !== (po.required_date ?? null);
    if (po.status === "Requested") {
      await db.$transaction(async (tx) => {
        const plan = planPoChange(await changeableLines(tx, context.projectId, params.data.poId), input.lines, dateChanged);
        if (plan.problems.length) throw failure(409, plan.problems.join(". "));
        if (plan.price_rises.length && !input.reason) throw failure(400, `Give a reason for prices above the agreed price: ${plan.price_rises.join(", ")}`);
        for (const diff of plan.diffs) {
          await tx.$executeRaw(Prisma.sql`update public.purchase_order_lines set qty = ${diff.qty_after}, rate = ${diff.rate_after},
            price_note = case when agreed_rate is not null and ${diff.rate_after}::numeric > agreed_rate then ${input.reason} else '' end
            where id = ${diff.id}::uuid and purchase_order_id = ${params.data.poId}::uuid`);
        }
        await tx.$executeRaw(Prisma.sql`
          update public.purchase_orders po set required_date = ${dateChanged ? input.required_date ?? null : po.required_date}::date,
            order_value = coalesce((select sum(line.amount) from public.purchase_order_lines line where line.purchase_order_id = po.id), 0),
            quantity = coalesce((select sum(line.qty) from public.purchase_order_lines line where line.purchase_order_id = po.id), 0),
            updated_by = ${context.userId}::uuid, updated_at = now()
          where po.id = ${params.data.poId}::uuid`);
      });
      return { id: params.data.poId, revision: po.revision, needs_approval: false, price_rises: [], draft: true };
    }
    if (!["Ordered", "In transit"].includes(po.status)) return reply.code(409).send({ error: `This purchase order is ${po.status.toLowerCase()}, so it cannot be changed` });
    if (!input.reason) return reply.code(400).send({ error: "Write why the order is changing, so the supplier can be told" });

    const result = await db.$transaction(async (tx) => {
      const plan = planPoChange(await changeableLines(tx, context.projectId, params.data.poId), input.lines, dateChanged);
      if (plan.problems.length) throw failure(409, plan.problems.join(". "));
      for (const diff of plan.diffs) {
        await tx.$executeRaw(Prisma.sql`update public.purchase_order_lines set qty = ${diff.qty_after}, rate = ${diff.rate_after},
          price_note = coalesce(${diff.rate_after > diff.rate_before ? input.reason : null}::text, price_note)
          where id = ${diff.id}::uuid and purchase_order_id = ${params.data.poId}::uuid`);
      }
      const changes = [...plan.diffs, ...(dateChanged ? [{ field: "required_date", before: po.required_date, after: input.required_date ?? null }] : [])];
      await tx.$executeRaw(Prisma.sql`
        update public.purchase_orders po set revision = po.revision + 1,
          required_date = ${dateChanged ? input.required_date ?? null : po.required_date}::date,
          order_value = coalesce((select sum(line.amount) from public.purchase_order_lines line where line.purchase_order_id = po.id), 0),
          status = case when ${plan.needs_approval}::boolean then 'Requested' else po.status end,
          approved_by = case when ${plan.needs_approval}::boolean then null else po.approved_by end,
          approved_at = case when ${plan.needs_approval}::boolean then null else po.approved_at end,
          updated_by = ${context.userId}::uuid, updated_at = now()
        where po.id = ${params.data.poId}::uuid`);
      if (!plan.needs_approval) await refreshCommitments(tx, params.data.poId);
      await tx.$executeRaw(Prisma.sql`
        insert into public.purchase_order_revisions (project_id, purchase_order_id, revision, kind, reason, changes, needs_approval, created_by)
        values (${context.projectId}::uuid, ${params.data.poId}::uuid, ${po.revision + 1}, 'Change', ${input.reason}, ${JSON.stringify(changes)}::jsonb, ${plan.needs_approval}, ${context.userId}::uuid)`);
      return plan;
    });

    const label = `${po.po_number ?? "A purchase order"} (change ${po.revision + 1})`;
    if (result.needs_approval) {
      await notify(service, context.userId, await usersWithPermission(service, context.projectId, "purchase_orders.approve"), "purchase_order", params.data.poId,
        "Changed order needs approval", `${label} now costs more: ${input.reason}. Approve it again before the supplier is told.`);
    } else {
      await notify(service, context.userId, await usersWithPermission(service, context.projectId, "goods_receipts.create"), "purchase_order", params.data.poId,
        "Purchase order changed", `${label}: ${input.reason}. Check the new quantities or date before the next delivery.`);
    }
    return { id: params.data.poId, revision: po.revision + 1, needs_approval: result.needs_approval, price_rises: result.price_rises };
  });

  app.post("/projects/:projectId/purchase-orders/:poId/cancel", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.edit");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), poId: z.uuid() }).safeParse(request.params);
    const body = z.object({ reason: z.string().trim().min(1).max(1000) }).safeParse(request.body);
    if (!params.success) return reply.code(400).send({ error: "Invalid purchase order" });
    if (!body.success) return reply.code(400).send({ error: "Write why the order is cancelled, so the supplier can be told" });
    const po = await order(context.projectId, params.data.poId);
    if (!po) return reply.code(404).send({ error: "Purchase order not found" });
    if (!["Requested", "Ordered", "In transit"].includes(po.status)) return reply.code(409).send({ error: `This purchase order is already ${po.status.toLowerCase()}` });
    const waiting = await db.$queryRaw<Array<{ number: string | null }>>(Prisma.sql`
      select number from public.supplier_returns where purchase_order_id = ${params.data.poId}::uuid and status = 'Replacement due' limit 1`);
    if (waiting[0]) return reply.code(409).send({ error: `A replacement is still due on ${waiting[0].number ?? "a return"}. Wait for it before cancelling the rest.` });

    const result = await db.$transaction(async (tx) => {
      const plan = planPoCancel(await changeableLines(tx, context.projectId, params.data.poId));
      if (plan.problems.length) throw failure(409, plan.problems.join(". "));
      for (const line of plan.cancels) {
        await tx.$executeRaw(Prisma.sql`update public.purchase_order_lines set cancelled_qty = cancelled_qty + ${line.cancel} where id = ${line.id}::uuid`);
      }
      await tx.$executeRaw(Prisma.sql`update public.purchase_orders set status = ${plan.status}, revision = revision + 1, updated_by = ${context.userId}::uuid, updated_at = now() where id = ${params.data.poId}::uuid`);
      await refreshCommitments(tx, params.data.poId);
      await tx.$executeRaw(Prisma.sql`
        insert into public.purchase_order_revisions (project_id, purchase_order_id, revision, kind, reason, changes, created_by)
        values (${context.projectId}::uuid, ${params.data.poId}::uuid, ${po.revision + 1}, 'Cancel', ${body.data.reason}, ${JSON.stringify(plan.cancels)}::jsonb, ${context.userId}::uuid)`);
      return plan;
    });
    const recipients = [...await usersWithPermission(service, context.projectId, "goods_receipts.create"), ...await usersWithPermission(service, context.projectId, "purchase_orders.approve")];
    await notify(service, context.userId, recipients, "purchase_order", params.data.poId, "Purchase order cancelled",
      `${po.po_number ?? "A purchase order"}: ${result.status === "Cancelled" ? "the whole order is cancelled" : "what was not delivered yet is cancelled"} — ${body.data.reason}. Do not accept further deliveries on it.`);
    return { id: params.data.poId, status: result.status, cancelled: result.cancels };
  });

  app.get("/projects/:projectId/supplier-scorecard", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.view");
    if (!context) return;
    const rows = await db.$queryRaw<Array<SupplierStats & { name: string; orders: number; late_open: number; price_rises: number; avg_days_late: number | null; ordered_value: number }>>(Prisma.sql`
      with supplier as (
        select s.id, lower(trim(s.name)) as key, s.name from public.suppliers s
        where lower(trim(s.name)) in (select lower(trim(own.name)) from public.suppliers own where own.project_id = ${context.projectId}::uuid)
      ), orders as (
        select supplier.key, po.* from public.purchase_orders po join supplier on supplier.id = po.supplier_id
        where po.status in ('Ordered', 'In transit', 'Delivered')
      ), deliveries as (
        select orders.key, gr.id, gr.receipt_date, orders.required_date,
          sum(grl.qty_received) as received, sum(grl.qty_rejected) as refused, sum(grl.qty_received - grl.qty_rejected) as accepted
        from orders join public.goods_receipts gr on gr.purchase_order_id = orders.id and gr.status = 'Posted'
        join public.goods_receipt_lines grl on grl.receipt_id = gr.id
        group by orders.key, gr.id, orders.required_date
      )
      select min(supplier.name) as name,
        (select count(*) from orders where orders.key = supplier.key)::int as orders,
        coalesce((select sum(line.amount) from orders join public.purchase_order_lines line on line.purchase_order_id = orders.id where orders.key = supplier.key), 0)::float8 as ordered_value,
        (select count(*) from orders where orders.key = supplier.key and orders.status in ('Ordered', 'In transit') and orders.required_date < current_date)::int as late_open,
        (select count(*) from deliveries d where d.key = supplier.key)::int as deliveries,
        (select count(*) from deliveries d where d.key = supplier.key and (d.required_date is null or d.receipt_date <= d.required_date))::int as on_time,
        (select avg(d.receipt_date - d.required_date) from deliveries d where d.key = supplier.key and d.receipt_date > d.required_date)::float8 as avg_days_late,
        coalesce((select sum(d.received) from deliveries d where d.key = supplier.key), 0)::float8 as received_qty,
        coalesce((select sum(d.refused) from deliveries d where d.key = supplier.key), 0)::float8 as refused_qty,
        coalesce((select sum(d.accepted) from deliveries d where d.key = supplier.key), 0)::float8 as accepted_qty,
        coalesce((select sum(line.qty) from orders join public.supplier_returns sr on sr.purchase_order_id = orders.id
          join public.supplier_return_lines line on line.return_id = sr.id where orders.key = supplier.key), 0)::float8 as returned_qty,
        (select count(*) from orders join public.purchase_order_lines line on line.purchase_order_id = orders.id
          where orders.key = supplier.key and line.agreed_rate is not null and line.rate > line.agreed_rate)::int as price_rises,
        (select count(*) from orders join public.supplier_invoices si on si.purchase_order_id = orders.id where orders.key = supplier.key)::int as invoices,
        (select count(distinct si.id) from orders join public.supplier_invoices si on si.purchase_order_id = orders.id
          join public.supplier_invoice_lines sil on sil.invoice_id = si.id where orders.key = supplier.key and sil.problems <> '')::int as invoice_problems
      from supplier group by supplier.key order by min(supplier.name)`);
    return rows.map((row) => ({ ...row, ...scoreSupplier(row) }));
  });
}
