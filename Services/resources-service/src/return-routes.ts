import { z } from "zod";
import { notify, planSupplierReturn, Prisma, usersWithPermission, type ReturnableLine, type Service } from "@cems/shared";

type Client = Pick<Service["db"], "$queryRaw">;
type Returnable = ReturnableLine & { unit_cost: number };

async function returnableLines(client: Client, projectId: string, poId: string, storeId: string) {
  return client.$queryRaw<Returnable[]>(Prisma.sql`
    select pol.id::text as id, pol.material_id::text as material_id, coalesce(material.name, pol.description) as material, unit.code as unit,
      pol.rate::float8 as rate, balance.kept::float8 as kept,
      coalesce((select sum(line.qty) from public.supplier_return_lines line join public.supplier_returns sr on sr.id = line.return_id
        where line.purchase_order_line_id = pol.id and sr.status = 'Replacement due'), 0)::float8 as awaiting_replacement,
      coalesce((select sum(sil.qty) from public.supplier_invoice_lines sil join public.supplier_invoices si on si.id = sil.invoice_id
        where sil.purchase_order_line_id = pol.id and si.status in ('Approved', 'Paid')), 0)::float8 as billed,
      coalesce((select sum(line.credit_qty) from public.supplier_return_lines line join public.supplier_returns sr on sr.id = line.return_id
        where line.purchase_order_line_id = pol.id and sr.status in ('Credit due', 'Credited')), 0)::float8 as credited,
      coalesce((select sum(st.qty) from public.stock_transactions st
        where st.project_id = ${projectId}::uuid and st.store_id = ${storeId}::uuid and st.material_id = pol.material_id), 0)::float8 as on_hand,
      coalesce((select sum((grl.qty_received - grl.qty_rejected) * grl.unit_cost) / nullif(sum(grl.qty_received - grl.qty_rejected), 0)
        from public.goods_receipt_lines grl join public.goods_receipts gr on gr.id = grl.receipt_id and gr.status = 'Posted'
        where grl.purchase_order_line_id = pol.id), pol.rate)::float8 as unit_cost
    from public.purchase_order_lines pol
    join public.purchase_order_line_receipts balance on balance.purchase_order_line_id = pol.id
    left join public.materials material on material.id = pol.material_id
    left join public.units unit on unit.id = pol.unit_id
    where pol.project_id = ${projectId}::uuid and pol.purchase_order_id = ${poId}::uuid and pol.material_id is not null
    order by pol.created_at`);
}

const createSchema = z.object({
  purchase_order_id: z.uuid(),
  store_id: z.uuid(),
  return_date: z.iso.date(),
  reason: z.string().trim().min(1).max(1000),
  remedy: z.enum(["Replace", "Credit"]),
  lines: z.array(z.object({ purchase_order_line_id: z.uuid(), qty: z.number().positive() })).min(1).max(200)
});
const creditSchema = z.object({
  credit_note_date: z.iso.date(),
  credit_amount: z.number().nonnegative().max(1e12)
});
const failure = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });

export function registerReturnRoutes(service: Service) {
  const { app, db, projectContext } = service;

  async function purchaseOrder(projectId: string, poId: string) {
    const rows = await db.$queryRaw<Array<{ status: string; po_number: string | null }>>(Prisma.sql`
      select status, po_number from public.purchase_orders where id = ${poId}::uuid and project_id = ${projectId}::uuid`);
    return rows[0] ?? null;
  }

  app.get("/projects/:projectId/supplier-returns", async (request, reply) => {
    const context = await projectContext(request, reply, "supplier_returns.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select sr.id, sr.number, sr.return_date, sr.reason, sr.remedy, sr.status, sr.credit_expected::float8 as credit_expected,
        sr.credit_note_no, sr.credit_note_date, sr.credit_amount::float8 as credit_amount, sr.purchase_order_id,
        po.po_number, supplier.name as supplier_name, store.name as store_name, creator.full_name as created_by_name,
        coalesce(sum(line.qty * line.unit_cost), 0)::float8 as value,
        string_agg(coalesce(material.name, 'Material') || ' ' || (line.qty::float8)::text || coalesce(' ' || unit.code, ''), ', ' order by line.created_at) as summary
      from public.supplier_returns sr
      join public.purchase_orders po on po.id = sr.purchase_order_id
      left join public.suppliers supplier on supplier.id = po.supplier_id
      left join public.stores store on store.id = sr.store_id
      left join public.users creator on creator.id = sr.created_by
      left join public.supplier_return_lines line on line.return_id = sr.id
      left join public.materials material on material.id = line.material_id
      left join public.units unit on unit.id = material.unit_id
      where sr.project_id = ${context.projectId}::uuid
      group by sr.id, po.id, supplier.id, store.id, creator.id
      order by sr.created_at desc`);
  });

  app.get("/projects/:projectId/supplier-returns/:id/lines", async (request, reply) => {
    const context = await projectContext(request, reply, "supplier_returns.view");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), id: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid return" });
    return db.$queryRaw(Prisma.sql`
      select line.id, coalesce(material.name, pol.description) as material, unit.code as unit, line.qty::float8 as qty,
        line.unit_cost::float8 as unit_cost, (line.qty * line.unit_cost)::float8 as value, line.credit_qty::float8 as credit_qty, pol.rate::float8 as rate
      from public.supplier_return_lines line
      join public.supplier_returns sr on sr.id = line.return_id
      join public.purchase_order_lines pol on pol.id = line.purchase_order_line_id
      left join public.materials material on material.id = line.material_id
      left join public.units unit on unit.id = pol.unit_id
      where sr.project_id = ${context.projectId}::uuid and sr.id = ${params.data.id}::uuid
      order by line.created_at`);
  });

  app.get("/projects/:projectId/purchase-orders/:poId/returnable", async (request, reply) => {
    const context = await projectContext(request, reply, "supplier_returns.view");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), poId: z.uuid() }).safeParse(request.params);
    const query = z.object({ store_id: z.uuid().optional() }).safeParse(request.query ?? {});
    if (!params.success || !query.success) return reply.code(400).send({ error: "Invalid purchase order" });
    let storeId = query.data.store_id ?? null;
    if (!storeId) {
      const last = await db.$queryRaw<Array<{ store_id: string | null }>>(Prisma.sql`
        select coalesce(grl.store_id, gr.store_id)::text as store_id from public.goods_receipts gr
        join public.goods_receipt_lines grl on grl.receipt_id = gr.id
        where gr.project_id = ${context.projectId}::uuid and gr.purchase_order_id = ${params.data.poId}::uuid and gr.status = 'Posted'
        order by gr.posted_at desc nulls last limit 1`);
      storeId = last[0]?.store_id ?? null;
    }
    return { store_id: storeId, lines: storeId ? await returnableLines(db, context.projectId, params.data.poId, storeId) : [] };
  });

  app.post("/projects/:projectId/supplier-returns", async (request, reply) => {
    const context = await projectContext(request, reply, "supplier_returns.create");
    if (!context) return;
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid return" });
    const input = parsed.data;
    const po = await purchaseOrder(context.projectId, input.purchase_order_id);
    if (!po) return reply.code(404).send({ error: "Purchase order not found" });
    if (!["Ordered", "In transit", "Delivered"].includes(po.status)) return reply.code(409).send({ error: "Goods can only be returned against an approved purchase order" });
    const store = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`select id from public.stores where id = ${input.store_id}::uuid and project_id = ${context.projectId}::uuid`);
    if (!store[0]) return reply.code(400).send({ error: "Choose a store in this project" });

    const created = await db.$transaction(async (tx) => {
      const order = await returnableLines(tx, context.projectId, input.purchase_order_id, input.store_id);
      const plan = planSupplierReturn(order, input.lines, input.remedy);
      if (plan.problems.length) throw failure(409, plan.problems.join(". "));
      const byId = new Map(order.map((line) => [line.id, line]));
      const rows = await tx.$queryRaw<Array<{ id: string; number: string | null }>>(Prisma.sql`
        insert into public.supplier_returns (project_id, number, purchase_order_id, store_id, return_date, reason, remedy, status, credit_expected, created_by)
        values (${context.projectId}::uuid, public.next_document_number(${context.projectId}::uuid, 'supplier_returns', 'number', 'RTN', 4),
          ${input.purchase_order_id}::uuid, ${input.store_id}::uuid, ${input.return_date}::date, ${input.reason}, ${input.remedy}, ${plan.status}, ${plan.credit_expected}, ${context.userId}::uuid)
        returning id::text, number`);
      const returnId = rows[0].id;
      for (const line of plan.lines) {
        const order = byId.get(line.purchase_order_line_id)!;
        const saved = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          insert into public.supplier_return_lines (return_id, project_id, purchase_order_line_id, material_id, qty, unit_cost, credit_qty)
          values (${returnId}::uuid, ${context.projectId}::uuid, ${line.purchase_order_line_id}::uuid, ${order.material_id}::uuid, ${line.qty}, ${order.unit_cost}, ${line.credit_qty})
          returning id::text`);
        await tx.$executeRaw(Prisma.sql`
          insert into public.stock_transactions (project_id, store_id, material_id, type, qty, unit_cost, source_type, source_id, source_line_id, txn_date)
          values (${context.projectId}::uuid, ${input.store_id}::uuid, ${order.material_id}::uuid, 'return', ${-line.qty}, ${order.unit_cost}, 'supplier_return', ${returnId}::uuid, ${saved[0].id}::uuid, ${input.return_date}::date)`);
        if (input.remedy === "Replace") {
          await tx.$executeRaw(Prisma.sql`
            update public.commitments set remaining = remaining + ${line.qty * order.unit_cost}, updated_at = now()
            where source_type = 'purchase_order' and source_line_id = ${line.purchase_order_line_id}::uuid`);
        }
      }
      if (input.remedy === "Replace") {
        await tx.$executeRaw(Prisma.sql`
          update public.purchase_orders set status = 'Ordered', updated_by = ${context.userId}::uuid, updated_at = now()
          where id = ${input.purchase_order_id}::uuid and status = 'Delivered'`);
      }
      return { id: returnId, number: rows[0].number, status: plan.status, credit_expected: plan.credit_expected };
    });

    const label = `${created.number ?? "A return"} on ${po.po_number ?? "a purchase order"}`;
    if (created.status === "Replacement due") {
      await notify(service, context.userId, await usersWithPermission(service, context.projectId, "purchase_orders.edit"), "supplier_return", created.id,
        "Goods sent back — chase the replacement", `${label}: ${input.reason}. The supplier must send replacements; the order is open again for delivery.`);
    } else if (created.status === "Credit due") {
      await notify(service, context.userId, await usersWithPermission(service, context.projectId, "supplier_invoices.approve"), "supplier_return", created.id,
        "Credit note due from supplier", `${label}: goods already billed were sent back. Ask the supplier for a credit note of ${created.credit_expected}.`);
    }
    return reply.code(201).send(created);
  });

  app.post("/projects/:projectId/supplier-returns/:id/credit", async (request, reply) => {
    const context = await projectContext(request, reply, "supplier_returns.edit");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), id: z.uuid() }).safeParse(request.params);
    const body = creditSchema.safeParse(request.body);
    if (!params.success) return reply.code(400).send({ error: "Invalid return" });
    if (!body.success) return reply.code(400).send({ error: body.error.issues[0]?.message ?? "Invalid credit note" });
    const rows = await db.$queryRaw<Array<{ status: string }>>(Prisma.sql`
      select status from public.supplier_returns where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid`);
    if (!rows[0]) return reply.code(404).send({ error: "Return not found" });
    if (rows[0].status !== "Credit due") return reply.code(409).send({ error: `This return is ${rows[0].status.toLowerCase()}, no credit note is waiting` });
    await db.$executeRaw(Prisma.sql`
      update public.supplier_returns set status = 'Credited',
        credit_note_no = public.take_code('supplier_credit_notes:' || ${context.projectId}::text,
          coalesce((select code from public.projects where id = ${context.projectId}::uuid), 'PRJ') || '-CN-', 4, 'supplier_returns', 'credit_note_no', ${context.projectId}::uuid),
        credit_note_date = ${body.data.credit_note_date}::date,
        credit_amount = ${body.data.credit_amount}, updated_at = now()
      where id = ${params.data.id}::uuid`);
    const saved = await db.$queryRaw<Array<{ credit_note_no: string }>>(Prisma.sql`select credit_note_no from public.supplier_returns where id = ${params.data.id}::uuid`);
    return { id: params.data.id, status: "Credited", credit_note_no: saved[0]?.credit_note_no ?? "" };
  });
}
