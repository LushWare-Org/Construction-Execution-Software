import { z } from "zod";
import { approvalReasons, checkReceiptAgainstOrder, isPriceRise, loadAgreedRates, loadPoApprovalCheck, documentCommandPermission, loadMaterialPlan, loadProcurementRules, nextDocumentStatus, notify, Prisma, resolveProjectPermission, usersWithPermission, type IncomingReceiptLine, type OrderLineBalance, type Service } from "@cems/shared";
import ExcelJS from "exceljs";

const projectParamsSchema = z.object({ projectId: z.uuid() });
const idParamsSchema = z.object({ projectId: z.uuid(), id: z.uuid() });
const boqSchema = z.object({
  wbs_node_id: z.uuid().nullable().optional(),
  cost_code_id: z.uuid().nullable().optional(),
  item_no: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(500),
  qty: z.number().nonnegative(),
  unit_id: z.uuid().nullable().optional(),
  rate: z.number().nonnegative()
});
const requirementSchema = z.object({
  boq_item_id: z.uuid().nullable().optional(),
  activity_id: z.uuid().nullable().optional(),
  material_id: z.uuid().nullable().optional(),
  qty: z.number().nonnegative(),
  need_by: z.iso.date().nullable().optional()
});

export function registerProcurementRoutes(service: Service) {
  const { app, db, projectContext } = service;

  async function onlyStore(projectId: string) {
    const stores = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`select id from public.stores where project_id = ${projectId}::uuid and active = true limit 2`);
    return stores.length === 1 ? stores[0].id : null;
  }

  async function orderBalances(projectId: string, poId: string, excludeReceiptId: string | null = null) {
    return db.$queryRaw<OrderLineBalance[]>(Prisma.sql`
      select pol.id::text as id, coalesce(material.name, nullif(pol.description, ''), 'Material') as material_name, unit.code as unit_code,
        balance.expected::float8 as qty, pol.rate::float8 as rate,
        (coalesce((
          select sum(grl.qty_received - grl.qty_rejected) from public.goods_receipt_lines grl
          join public.goods_receipts gr on gr.id = grl.receipt_id
          where grl.purchase_order_line_id = pol.id and gr.status = 'Posted' and gr.id is distinct from ${excludeReceiptId}::uuid
        ), 0) - balance.returned)::float8 as received
      from public.purchase_order_lines pol
      join public.purchase_order_line_receipts balance on balance.purchase_order_line_id = pol.id
      left join public.materials material on material.id = pol.material_id
      left join public.units unit on unit.id = pol.unit_id
      where pol.project_id = ${projectId}::uuid and pol.purchase_order_id = ${poId}::uuid`);
  }

  async function checkReceipt(projectId: string, poId: string, lines: IncomingReceiptLine[], options: { checkPrice: boolean; canChangePrice: boolean; excludeReceiptId?: string }) {
    const rules = await loadProcurementRules(db, projectId);
    return checkReceiptAgainstOrder(await orderBalances(projectId, poId, options.excludeReceiptId ?? null), lines, { tolerancePct: rules.receipt_tolerance_pct, checkPrice: options.checkPrice, canChangePrice: options.canChangePrice });
  }

  async function storeInProject(projectId: string, storeId: string) {
    const rows = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`select id from public.stores where project_id = ${projectId}::uuid and id = ${storeId}::uuid`);
    return Boolean(rows[0]);
  }

  app.get("/projects/:projectId/boq", async (request, reply) => {
    const context = await projectContext(request, reply, "boq.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select boq.*, wbs.code as wbs_code, wbs.name as wbs_name,
        cost.code as cost_code, unit.code as unit_code
      from public.boq_items boq
      left join public.wbs_nodes wbs on wbs.id = boq.wbs_node_id
      left join public.cost_codes cost on cost.id = boq.cost_code_id
      left join public.units unit on unit.id = boq.unit_id
      where boq.project_id = ${context.projectId}::uuid
      order by boq.item_no
    `);
  });

  app.post("/projects/:projectId/boq", async (request, reply) => {
    const context = await projectContext(request, reply, "boq.create");
    if (!context) return;
    const parsed = boqSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid BOQ item", details: z.flattenError(parsed.error) });
    const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      insert into public.boq_items (project_id, wbs_node_id, cost_code_id, item_no, description, qty, unit_id, rate)
      values (${context.projectId}::uuid, ${parsed.data.wbs_node_id ?? null}::uuid,
        ${parsed.data.cost_code_id ?? null}::uuid, ${parsed.data.item_no}, ${parsed.data.description},
        ${parsed.data.qty}, ${parsed.data.unit_id ?? null}::uuid, ${parsed.data.rate})
      returning *
    `);
    return reply.code(201).send(rows[0]);
  });

  app.patch("/projects/:projectId/boq/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "boq.edit");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    const parsed = boqSchema.partial().safeParse(request.body);
    if (!params.success || !parsed.success || Object.keys(parsed.data).length === 0) {
      return reply.code(400).send({ error: "Invalid BOQ update" });
    }
    const existing = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      select id from public.boq_items where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
    `);
    if (!existing[0]) return reply.code(404).send({ error: "BOQ item not found" });

    await db.$executeRaw(Prisma.sql`
      update public.boq_items set
        wbs_node_id = coalesce(${parsed.data.wbs_node_id ?? null}::uuid, wbs_node_id),
        cost_code_id = coalesce(${parsed.data.cost_code_id ?? null}::uuid, cost_code_id),
        item_no = coalesce(${parsed.data.item_no ?? null}, item_no),
        description = coalesce(${parsed.data.description ?? null}, description),
        qty = coalesce(${parsed.data.qty ?? null}, qty),
        unit_id = coalesce(${parsed.data.unit_id ?? null}::uuid, unit_id),
        rate = coalesce(${parsed.data.rate ?? null}, rate),
        updated_at = now()
      where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
    `);
    const rows = await db.$queryRaw(Prisma.sql`select * from public.boq_items where id = ${params.data.id}::uuid`);
    return Array.isArray(rows) ? rows[0] : rows;
  });

  app.delete("/projects/:projectId/boq/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "boq.delete");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid BOQ item" });
    const result = await db.$executeRaw(Prisma.sql`
      delete from public.boq_items where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
    `);
    if (result === 0) return reply.code(404).send({ error: "BOQ item not found" });
    return reply.code(204).send();
  });

  app.get("/projects/:projectId/material-requirements", async (request, reply) => {
    const context = await projectContext(request, reply, ["material_requirements.view", "material_needs_list.view"]);
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select mr.*, material.code as material_code, material.name as material_name,
        boq.item_no as boq_item_no, activity.title as activity_title, activity.activity_code, unit.code as unit_code,
        wbs.id as wbs_node_id, wbs.code as wbs_code, wbs.name as wbs_name
      from public.material_requirements mr
      left join public.materials material on material.id = mr.material_id
      left join public.boq_items boq on boq.id = mr.boq_item_id
      left join public.schedule_activities activity on activity.id = mr.activity_id
      left join public.wbs_nodes wbs on wbs.id = coalesce(activity.wbs_node_id, boq.wbs_node_id)
      left join public.units unit on unit.id = material.unit_id
      where mr.project_id = ${context.projectId}::uuid
      order by mr.need_by nulls last, mr.created_at desc
    `);
  });

  app.post("/projects/:projectId/material-requirements", async (request, reply) => {
    const context = await projectContext(request, reply, "material_requirements.create");
    if (!context) return;
    const parsed = requirementSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid material requirement", details: z.flattenError(parsed.error) });
    const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      insert into public.material_requirements (project_id, boq_item_id, activity_id, material_id, qty, need_by)
      values (${context.projectId}::uuid, ${parsed.data.boq_item_id ?? null}::uuid,
        ${parsed.data.activity_id ?? null}::uuid, ${parsed.data.material_id ?? null}::uuid,
        ${parsed.data.qty}, ${parsed.data.need_by ?? null}::date)
      returning *
    `);
    return reply.code(201).send(rows[0]);
  });

  app.delete("/projects/:projectId/material-requirements/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "material_requirements.delete");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid material requirement" });
    const found = await db.$queryRaw<Array<{ from_schedule: boolean }>>(Prisma.sql`select from_schedule from public.material_requirements where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid`);
    if (!found[0]) return reply.code(404).send({ error: "Material requirement not found" });
    if (found[0].from_schedule) return reply.code(409).send({ error: "This need comes from the activity in Schedule. Change or remove it there." });
    await db.$executeRaw(Prisma.sql`delete from public.material_requirements where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid`);
    return reply.code(204).send();
  });

  app.get("/projects/:projectId/requisitions", async (request, reply) => {
    const context = await projectContext(request, reply, "requisitions.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select r.*, count(l.id)::int as line_count,
        coalesce(sum(l.qty), 0)::text as total_qty,
        coalesce(nullif(requester.full_name, ''), requester.email) as requested_by_name,
        string_agg(distinct material.code, ', ') as materials
      from public.requisitions r
      left join public.requisition_lines l on l.requisition_id = r.id
      left join public.materials material on material.id = l.material_id
      left join public.users requester on requester.id = r.requested_by
      where r.project_id = ${context.projectId}::uuid
      group by r.id, requester.id order by r.created_at desc
    `);
  });

  app.get("/projects/:projectId/requisitions/:id/lines", async (request, reply) => {
    const context = await projectContext(request, reply, "requisitions.view");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid requisition" });
    return db.$queryRaw(Prisma.sql`
      select line.id, line.material_id, line.qty::float8 as qty, line.need_by, material.code as material_code, material.name as material_name, unit.code as unit_code,
        line.company_supplier_id, supplier.name as supplier_name, ordered.po_id, ordered.po_number
      from public.requisition_lines line
      left join public.materials material on material.id = line.material_id
      left join public.units unit on unit.id = coalesce(line.unit_id, material.unit_id)
      left join public.company_suppliers supplier on supplier.id = line.company_supplier_id
      left join lateral (
        select po.id as po_id, po.po_number from public.purchase_order_lines pol join public.purchase_orders po on po.id = pol.purchase_order_id
        where pol.requisition_line_id = line.id order by pol.created_at limit 1
      ) ordered on true
      where line.requisition_id = ${params.data.id}::uuid and line.project_id = ${context.projectId}::uuid
      order by line.created_at
    `);
  });

  type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
  type OrderInput = { companySupplierId: string | null; supplierId: string | null; lineIds: string[] | null; requiredDate: string | null; costCodeId: string | null; deliverTo: string | null; rates: Record<string, number> | null; notes: Record<string, string> };

  async function orderFromRequest(tx: Tx, projectId: string, userId: string, requisition: { id: string; number: string | null }, input: OrderInput) {
    let supplierId = input.supplierId;
    if (input.companySupplierId) {
      const mirrored = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        insert into public.suppliers (project_id, name, category, contact_name, phone, email, created_by, updated_by)
        select ${projectId}::uuid, supplier.name,
          case when supplier.category in ('Materials', 'Plant hire', 'Subcontract', 'Services') then supplier.category else 'Materials' end,
          supplier.contact_name, supplier.phone, supplier.email, ${userId}::uuid, ${userId}::uuid
        from public.company_suppliers supplier where supplier.id = ${input.companySupplierId}::uuid
        on conflict (project_id, name) do update set contact_name = excluded.contact_name, phone = excluded.phone, email = excluded.email, updated_at = now()
        returning id
      `);
      if (!mirrored[0]) throw Object.assign(new Error("Supplier not found"), { statusCode: 404 });
      supplierId = mirrored[0].id;
    }
    const only = input.lineIds ? Prisma.sql`and line.id in (${Prisma.join(input.lineIds.map((id) => Prisma.sql`${id}::uuid`))})` : Prisma.empty;
    const lines = await tx.$queryRaw<Array<{ id: string; material_id: string | null; qty: Prisma.Decimal; material_name: string | null; unit_code: string | null; need_by: string | null }>>(Prisma.sql`
      select line.id, line.material_id, line.qty, material.name as material_name, unit.code as unit_code, line.need_by::text as need_by
      from public.requisition_lines line
      left join public.materials material on material.id = line.material_id
      left join public.units unit on unit.id = coalesce(line.unit_id, material.unit_id)
      where line.requisition_id = ${requisition.id}::uuid ${only}
        and not exists (select 1 from public.purchase_order_lines pol where pol.requisition_line_id = line.id)
      order by line.created_at
    `);
    if (!lines.length) throw Object.assign(new Error("Every line of this request is already on a purchase order"), { statusCode: 409 });
    const agreed = await loadAgreedRates(tx, supplierId, lines.flatMap((line) => line.material_id ? [line.material_id] : []));
    const agreedFor = (line: { material_id: string | null }) => line.material_id ? agreed.get(line.material_id) ?? null : null;
    const rateFor = (line: { id: string; material_id: string | null }) => input.rates ? input.rates[line.id] ?? 0 : agreedFor(line) ?? 0;
    const noteFor = (line: { id: string }) => input.notes[line.id]?.trim() ?? "";
    const unexplained = lines.filter((line) => isPriceRise(rateFor(line), agreedFor(line)) && !noteFor(line));
    if (unexplained.length) {
      throw Object.assign(new Error(`Give a reason for prices above the agreed price: ${unexplained.map((line) => `${line.material_name ?? "material"} (agreed ${agreedFor(line)})`).join(", ")}`), { statusCode: 400 });
    }
    const requiredDate = input.requiredDate ?? lines.map((line) => line.need_by).filter((value): value is string => Boolean(value)).sort()[0] ?? null;
    const totalQty = lines.reduce((sum, line) => sum.add(line.qty), new Prisma.Decimal(0));
    const orderValue = lines.reduce((sum, line) => sum.add(line.qty.mul(rateFor(line))), new Prisma.Decimal(0));
    const label = lines.length === 1 ? lines[0].material_name ?? "Materials" : `${lines.length} materials (${requisition.number ?? "requisition"})`;
    const poRows = await tx.$queryRaw<Array<{ id: string; po_number: string | null }>>(Prisma.sql`
      insert into public.purchase_orders (project_id, material, specification, supplier_id, po_number, quantity, unit, order_value, required_date, deliver_to_store_id, status, created_by, updated_by)
      values (${projectId}::uuid, ${label.slice(0, 200)}, ${`From requisition ${requisition.number ?? ""}`.trim()}, ${supplierId}::uuid,
        null,
        ${totalQty}, ${lines.length === 1 ? lines[0].unit_code ?? "qty" : "lot"}, ${orderValue}, ${requiredDate}::date, ${input.deliverTo}::uuid, 'Requested', ${userId}::uuid, ${userId}::uuid)
      returning id, po_number
    `);
    for (const line of lines) {
      await tx.$executeRaw(Prisma.sql`
        insert into public.purchase_order_lines (purchase_order_id, project_id, requisition_line_id, material_id, description, qty, unit_id, rate, cost_code_id, agreed_rate, price_note)
        select ${poRows[0].id}::uuid, ${projectId}::uuid, ${line.id}::uuid, ${line.material_id ?? null}::uuid,
          ${line.material_name ?? ""}, ${line.qty}, unit_id, ${rateFor(line)}, ${input.costCodeId}::uuid,
          ${agreedFor(line)}::numeric, ${isPriceRise(rateFor(line), agreedFor(line)) ? noteFor(line) : ""}
        from public.requisition_lines where id = ${line.id}::uuid
      `);
    }
    await tx.$executeRaw(Prisma.sql`
      update public.requisitions r set status = 'Converted', updated_at = now()
      where r.id = ${requisition.id}::uuid and not exists (
        select 1 from public.requisition_lines line where line.requisition_id = r.id
          and not exists (select 1 from public.purchase_order_lines pol where pol.requisition_line_id = line.id))
    `);
    return { id: poRows[0].id, po_number: poRows[0].po_number, unpriced: lines.filter((line) => rateFor(line) === 0).length };
  }

  app.post("/projects/:projectId/requisitions", async (request, reply) => {
    const context = await projectContext(request, reply, "requisitions.create");
    if (!context) return;
    const schema = z.object({ need_by: z.iso.date().nullable().optional(), lines: z.array(z.object({ boq_item_id: z.uuid().nullable().optional(), material_id: z.uuid().nullable().optional(), material_requirement_id: z.uuid().nullable().optional(), company_supplier_id: z.uuid().nullable().optional(), qty: z.number().nonnegative(), unit_id: z.uuid().nullable().optional(), need_by: z.iso.date().nullable().optional() })).min(1) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid requisition", details: z.flattenError(parsed.error) });
    const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      insert into public.requisitions (project_id, number, status, need_by, requested_by)
      values (${context.projectId}::uuid, null, 'Draft', ${parsed.data.need_by ?? null}::date, ${context.userId}::uuid)
      returning *
    `);
    const requisition = rows[0];
    for (const line of parsed.data.lines) {
      await db.$executeRaw(Prisma.sql`
        insert into public.requisition_lines (requisition_id, project_id, boq_item_id, material_id, material_requirement_id, qty, unit_id, need_by, company_supplier_id)
        select ${requisition.id}::uuid, ${context.projectId}::uuid, ${line.boq_item_id ?? null}::uuid,
          ${line.material_id ?? null}::uuid,
          (select id from public.material_requirements where id = ${line.material_requirement_id ?? null}::uuid and project_id = ${context.projectId}::uuid),
          ${line.qty}, ${line.unit_id ?? null}::uuid, ${line.need_by ?? parsed.data.need_by ?? null}::date,
          coalesce((select id from public.company_suppliers where id = ${line.company_supplier_id ?? null}::uuid),
            (select link.supplier_id from public.supplier_materials link where link.material_id = ${line.material_id ?? null}::uuid and link.preferred limit 1))
      `);
    }
    return reply.code(201).send(requisition);
  });

  app.post("/projects/:projectId/requisitions/:id/:command", async (request, reply) => {
    const params = z.object({ id: z.uuid(), command: z.enum(["submit", "approve", "reject", "convert-to-po"])}).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid requisition command" });
    const command = params.data.command;
    const permission = command === "convert-to-po" ? "purchase_orders.create" : documentCommandPermission("requisitions", command);
    const context = await projectContext(request, reply, permission);
    if (!context) return;
    const requisition = await db.$queryRaw<Array<{ id: string; status: string; number: string | null; requested_by: string | null }>>(Prisma.sql`
      select id, status, number, requested_by from public.requisitions where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
    `);
    if (!requisition[0]) return reply.code(404).send({ error: "Requisition not found" });
    const current = requisition[0].status;

    if (command !== "convert-to-po" && !nextDocumentStatus(current, command)) {
      return reply.code(409).send({ error: `A ${current.toLowerCase()} requisition cannot be ${command === "submit" ? "submitted" : command === "approve" ? "approved" : "rejected"}` });
    }

    if (command === "submit") {
      await db.$executeRaw(Prisma.sql`
        update public.requisitions set status = 'Submitted', submitted_at = now(), rejected_reason = null, updated_at = now(),
          number = coalesce(number, public.next_document_number(${context.projectId}::uuid, 'requisitions', 'number', 'REQ', 4))
        where id = ${params.data.id}::uuid
      `);
      await notify(service, context.userId, await usersWithPermission(service, context.projectId, "requisitions.approve"), "requisition", params.data.id,
        "Requisition waiting for approval", "A material requisition was submitted and is waiting for your approval.");
    } else if (command === "approve") {
      await db.$executeRaw(Prisma.sql`update public.requisitions set status = 'Approved', approved_at = now(), approved_by = ${context.userId}::uuid, updated_at = now() where id = ${params.data.id}::uuid`);
      const groups = await db.$queryRaw<Array<{ company_supplier_id: string; line_ids: string[] }>>(Prisma.sql`
        select line.company_supplier_id::text as company_supplier_id, array_agg(line.id::text order by line.created_at) as line_ids
        from public.requisition_lines line
        where line.requisition_id = ${params.data.id}::uuid and line.company_supplier_id is not null
          and not exists (select 1 from public.purchase_order_lines pol where pol.requisition_line_id = line.id)
        group by line.company_supplier_id
      `);
      const deliverTo = groups.length ? await onlyStore(context.projectId) : null;
      const orders = groups.length ? await db.$transaction(async (tx) => {
        const made: Array<{ id: string; po_number: string | null; unpriced: number }> = [];
        for (const group of groups) {
          made.push(await orderFromRequest(tx, context.projectId, context.userId, { id: params.data.id, number: requisition[0].number }, {
            companySupplierId: group.company_supplier_id, supplierId: null, lineIds: group.line_ids, requiredDate: null, costCodeId: null, deliverTo, rates: null, notes: {}
          }));
        }
        return made;
      }) : [];
      const numbers = orders.map((order) => order.po_number ?? "a purchase order").join(", ");
      await notify(service, context.userId, [requisition[0].requested_by ?? ""], "requisition", params.data.id, "Requisition approved",
        `Requisition ${requisition[0].number ?? ""} was approved.${orders.length ? ` Ordered on ${numbers}.` : ""}`);
      if (orders.length) {
        const unpriced = orders.reduce((sum, order) => sum + order.unpriced, 0);
        await notify(service, context.userId, [...await usersWithPermission(service, context.projectId, "purchase_orders.approve"), ...await usersWithPermission(service, context.projectId, "purchase_orders.edit")],
          "purchase_order", orders[0].id, "Purchase order ready to check", `${numbers} was made from requisition ${requisition[0].number ?? ""}.${unpriced ? ` ${unpriced} line(s) have no agreed price — put the price in first.` : ""} Check it and approve it, then email it to the supplier.`);
      }
      const updated = await db.$queryRaw<Array<{ status: string; number: string | null }>>(Prisma.sql`select status, number from public.requisitions where id = ${params.data.id}::uuid`);
      return { id: params.data.id, ...updated[0], purchase_orders: orders };
    } else if (command === "reject") {
      const parsed = z.object({ reason: z.string().trim().min(1).max(1000) }).safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: "Give a reason for the rejection" });
      await db.$executeRaw(Prisma.sql`update public.requisitions set status = 'Rejected', rejected_reason = ${parsed.data.reason}, updated_at = now() where id = ${params.data.id}::uuid`);
      await notify(service, context.userId, [requisition[0].requested_by ?? ""], "requisition", params.data.id, "Requisition rejected", `Requisition ${requisition[0].number ?? ""} was rejected. Reason: ${parsed.data.reason}`);
    } else {
      if (current !== "Approved") return reply.code(409).send({ error: "Approve the requisition before turning it into a purchase order" });
      const parsed = z.object({
        company_supplier_id: z.uuid().optional(),
        supplier_id: z.uuid().optional(),
        required_date: z.iso.date().nullable().optional(),
        cost_code_id: z.uuid().nullable().optional(),
        deliver_to_store_id: z.uuid().nullable().optional(),
        rates: z.record(z.uuid(), z.number().nonnegative()).optional(),
        price_notes: z.record(z.uuid(), z.string().trim().max(500)).optional()
      }).refine((value) => value.company_supplier_id || value.supplier_id, "Choose a supplier").safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid purchase order" });
      const deliverTo = parsed.data.deliver_to_store_id === undefined ? await onlyStore(context.projectId) : parsed.data.deliver_to_store_id;
      if (deliverTo && !(await storeInProject(context.projectId, deliverTo))) return reply.code(400).send({ error: "Store not found in this project" });

      const order = await db.$transaction((tx) => orderFromRequest(tx, context.projectId, context.userId, { id: params.data.id, number: requisition[0].number }, {
        companySupplierId: parsed.data.company_supplier_id ?? null, supplierId: parsed.data.supplier_id ?? null, lineIds: null,
        requiredDate: parsed.data.required_date ?? null, costCodeId: parsed.data.cost_code_id ?? null, deliverTo: deliverTo ?? null,
        rates: parsed.data.rates ?? {}, notes: parsed.data.price_notes ?? {}
      }));
      return { id: params.data.id, status: "Converted", purchase_order_id: order.id };
    }
    const updated = await db.$queryRaw<Array<{ status: string; number: string | null }>>(Prisma.sql`select status, number from public.requisitions where id = ${params.data.id}::uuid`);
    return { id: params.data.id, ...updated[0] };
  });

  app.get("/projects/:projectId/procurement/purchase-orders", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select po.id, po.po_number, po.material, po.status, po.required_date, po.order_value::float8 as order_value, po.created_at, po.revision,
        po.emailed_at, po.emailed_to, po.emailed_revision, coalesce(supplier.email, '') as supplier_email, coalesce(supplier.contact_name, '') as supplier_contact,
        exists (select 1 from public.purchase_order_lines zero where zero.purchase_order_id = po.id and zero.rate = 0 and zero.qty > 0) as unpriced,
        supplier.name as supplier_name, po.deliver_to_store_id, store.code as deliver_to_code, store.name as deliver_to_name,
        count(line.id)::int as line_count,
        coalesce(sum(line.amount), 0)::float8 as lines_total,
        exists (select 1 from public.goods_receipts receipt where receipt.purchase_order_id = po.id and receipt.status = 'Posted') as received
      from public.purchase_orders po
      left join public.suppliers supplier on supplier.id = po.supplier_id
      left join public.stores store on store.id = po.deliver_to_store_id
      left join public.purchase_order_lines line on line.purchase_order_id = po.id
      where po.project_id = ${context.projectId}::uuid
      group by po.id, supplier.id, store.id
      order by po.created_at desc
    `);
  });

  app.put("/projects/:projectId/purchase-orders/:poId/deliver-to", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.edit");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), poId: z.uuid() }).safeParse(request.params);
    const parsed = z.object({ store_id: z.uuid().nullable() }).safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid delivery store" });
    if (parsed.data.store_id && !(await storeInProject(context.projectId, parsed.data.store_id))) return reply.code(400).send({ error: "Store not found in this project" });
    const po = await db.$queryRaw<Array<{ status: string }>>(Prisma.sql`select status from public.purchase_orders where id = ${params.data.poId}::uuid and project_id = ${context.projectId}::uuid`);
    if (!po[0]) return reply.code(404).send({ error: "Purchase order not found" });
    if (["Delivered", "Cancelled"].includes(po[0].status)) return reply.code(409).send({ error: `This purchase order is already ${po[0].status.toLowerCase()}` });
    await db.$executeRaw(Prisma.sql`
      update public.purchase_orders set deliver_to_store_id = ${parsed.data.store_id}::uuid, updated_by = ${context.userId}::uuid, updated_at = now()
      where id = ${params.data.poId}::uuid and project_id = ${context.projectId}::uuid
    `);
    return { id: params.data.poId, deliver_to_store_id: parsed.data.store_id };
  });

  app.get("/projects/:projectId/procurement/export.xlsx", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.view");
    if (!context) return;
    const params = projectParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid project" });

    const requisitions = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      select id, number, status, need_by, requested_by, submitted_at, approved_at, approved_by, created_at
      from public.requisitions where project_id = ${params.data.projectId}::uuid order by created_at desc
    `);
    const purchaseOrders = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      select po.id, po.po_number, po.status, po.required_date, po.order_value,
        supplier.name as supplier_name
      from public.purchase_orders po
      left join public.suppliers supplier on supplier.id = po.supplier_id
      where po.project_id = ${params.data.projectId}::uuid order by po.created_at desc
    `);
    const stock = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      select store.code as store_code, material.code as material_code, sb.qty, sb.weighted_average_cost
      from public.stock_balances sb
      join public.stores store on store.id = sb.store_id
      join public.materials material on material.id = sb.material_id
      where sb.project_id = ${params.data.projectId}::uuid order by store.code, material.code
    `);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "CEMS";
    const requisitionSheet = workbook.addWorksheet("Requisitions");
    requisitionSheet.addRow(["ID", "Number", "Status", "Need by", "Requested by", "Submitted", "Approved", "Approved by"]);
    for (const row of requisitions) requisitionSheet.addRow([row.id, row.number, row.status, row.need_by, row.requested_by, row.submitted_at, row.approved_at, row.approved_by]);
    requisitionSheet.getRow(1).font = { bold: true };

    const poSheet = workbook.addWorksheet("Purchase orders");
    poSheet.addRow(["ID", "PO number", "Supplier", "Status", "Required date", "Order value"]);
    for (const row of purchaseOrders) poSheet.addRow([row.id, row.po_number, row.supplier_name, row.status, row.required_date, row.order_value]);
    poSheet.getRow(1).font = { bold: true };

    const stockSheet = workbook.addWorksheet("Stock");
    stockSheet.addRow(["Store", "Material", "Quantity", "Weighted average cost"]);
    for (const row of stock) stockSheet.addRow([row.store_code, row.material_code, row.qty, row.weighted_average_cost]);
    stockSheet.getRow(1).font = { bold: true };

    const bytes = await workbook.xlsx.writeBuffer();
    reply.header("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    reply.header("content-disposition", "attachment; filename=procurement.xlsx");
    return reply.send(Buffer.from(bytes));
  });

  app.get("/projects/:projectId/purchase-orders/:poId/lines", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.view");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), poId: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400);
    return db.$queryRaw(Prisma.sql`
      select pol.*, material.code as material_code, material.name as material_name,
        unit.code as unit_code, balance.kept::float8 as received_qty, balance.returned::float8 as returned_qty,
        (balance.returned_for_credit + pol.cancelled_qty)::float8 as cancelled_qty, greatest(balance.expected - balance.kept, 0)::float8 as to_come_qty
      from public.purchase_order_lines pol
      join public.purchase_order_line_receipts balance on balance.purchase_order_line_id = pol.id
      left join public.materials material on material.id = pol.material_id
      left join public.units unit on unit.id = pol.unit_id
      where pol.project_id = ${context.projectId}::uuid and pol.purchase_order_id = ${params.data.poId}::uuid
      order by pol.created_at
    `);
  });

  app.post("/projects/:projectId/purchase-orders/:poId/lines", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.edit");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), poId: z.uuid() }).safeParse(request.params);
    const parsed = z.object({ requisition_line_id: z.uuid().nullable().optional(), material_id: z.uuid().nullable().optional(), description: z.string().trim().max(500).optional(), qty: z.number().nonnegative(), unit_id: z.uuid().nullable().optional(), rate: z.number().nonnegative(), wbs_node_id: z.uuid().nullable().optional(), cost_code_id: z.uuid().nullable().optional(), price_note: z.string().trim().max(500).optional() }).safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid purchase order line" });
    const po = await db.$queryRaw<Array<{ status: string; supplier_id: string | null }>>(Prisma.sql`select status, supplier_id::text as supplier_id from public.purchase_orders where id = ${params.data.poId}::uuid and project_id = ${context.projectId}::uuid`);
    if (!po[0]) return reply.code(404).send({ error: "Purchase order not found" });
    if (po[0].status !== "Requested") return reply.code(409).send({ error: `This purchase order is already ${po[0].status.toLowerCase()}, so its lines are locked. Make a new purchase order for extra items.` });
    const agreed = parsed.data.material_id ? (await loadAgreedRates(db, po[0].supplier_id, [parsed.data.material_id])).get(parsed.data.material_id) ?? null : null;
    const rise = isPriceRise(parsed.data.rate, agreed);
    if (rise && !parsed.data.price_note) return reply.code(400).send({ error: `The agreed price with this supplier is ${agreed}. Give a reason for the higher price.` });
    const rows = await db.$queryRaw(Prisma.sql`
      insert into public.purchase_order_lines (purchase_order_id, project_id, requisition_line_id, material_id, description, qty, unit_id, rate, wbs_node_id, cost_code_id, agreed_rate, price_note)
      values (${params.data.poId}::uuid, ${context.projectId}::uuid, ${parsed.data.requisition_line_id ?? null}::uuid,
        ${parsed.data.material_id ?? null}::uuid, ${parsed.data.description ?? ''}, ${parsed.data.qty},
        ${parsed.data.unit_id ?? null}::uuid, ${parsed.data.rate}, ${parsed.data.wbs_node_id ?? null}::uuid, ${parsed.data.cost_code_id ?? null}::uuid,
        ${agreed}::numeric, ${rise ? parsed.data.price_note ?? "" : ""})
      returning *
    `);
    return reply.code(201).send(Array.isArray(rows) ? rows[0] : rows);
  });

  app.get("/projects/:projectId/purchase-orders/:poId/approval-check", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.view");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), poId: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid purchase order" });
    const check = await loadPoApprovalCheck(db, context.projectId, params.data.poId);
    return { ...check, reasons: approvalReasons(check), can_approve: context.companyAdmin || !check.needs_director };
  });

  app.post("/projects/:projectId/purchase-orders/:poId/approve", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.approve");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), poId: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid purchase order" });
    const body = z.object({ note: z.string().trim().max(1000).optional() }).safeParse(request.body ?? {});
    const note = body.success ? body.data.note ?? "" : "";
    const po = await db.$queryRaw<Array<{ status: string; lines: bigint }>>(Prisma.sql`
      select po.status, (select count(*) from public.purchase_order_lines line where line.purchase_order_id = po.id) as lines
      from public.purchase_orders po where po.id = ${params.data.poId}::uuid and po.project_id = ${context.projectId}::uuid
    `);
    if (!po[0]) return reply.code(404).send({ error: "Purchase order not found" });
    if (po[0].status !== "Requested") return reply.code(409).send({ error: `This purchase order is already ${po[0].status.toLowerCase()}` });
    if (Number(po[0].lines) === 0) return reply.code(409).send({ error: "Add at least one line before approving the purchase order" });
    const unpriced = await db.$queryRaw<Array<{ name: string }>>(Prisma.sql`
      select coalesce(material.name, nullif(line.description, ''), 'a line') as name from public.purchase_order_lines line
      left join public.materials material on material.id = line.material_id
      where line.purchase_order_id = ${params.data.poId}::uuid and line.rate = 0 and line.qty > 0`);
    if (unpriced.length) return reply.code(409).send({ error: `No price yet for ${unpriced.map((row) => row.name).join(", ")}. Press Edit and put in the supplier's price before approving.` });
    const check = await loadPoApprovalCheck(db, context.projectId, params.data.poId);
    if (check.needs_director && !context.companyAdmin) {
      return reply.code(403).send({ error: `This purchase order needs the director's approval because ${approvalReasons(check).join(" and ")}.` });
    }
    if (check.over_budget && !note) return reply.code(400).send({ error: "This purchase order goes over budget. Write why it is approved anyway." });
    await db.$transaction([
      db.$executeRaw(Prisma.sql`update public.purchase_orders set status = 'Ordered', approved_by = ${context.userId}::uuid, approved_at = now(), approval_note = ${note}, updated_by = ${context.userId}::uuid, updated_at = now() where id = ${params.data.poId}::uuid and project_id = ${context.projectId}::uuid`),
      db.$executeRaw(Prisma.sql`
        insert into public.commitments (project_id, wbs_node_id, cost_code_id, source_type, source_id, source_line_id, amount, remaining)
        select pol.project_id, pol.wbs_node_id, pol.cost_code_id, 'purchase_order', pol.purchase_order_id, pol.id, pol.amount,
          greatest((balance.expected - balance.kept) * pol.rate, 0)
        from public.purchase_order_lines pol
        join public.purchase_order_line_receipts balance on balance.purchase_order_line_id = pol.id
        where pol.project_id = ${context.projectId}::uuid and pol.purchase_order_id = ${params.data.poId}::uuid
        on conflict (source_type, source_id, source_line_id) where source_line_id is not null
        do update set amount = excluded.amount, remaining = excluded.remaining, updated_at = now()
      `)
    ]);
    return { id: params.data.poId, status: "Ordered" };
  });

  app.get("/projects/:projectId/material-requirements/plan", async (request, reply) => {
    const context = await projectContext(request, reply, ["material_requirements.view", "material_order_plan.view"]);
    if (!context) return;
    return loadMaterialPlan(db, context.projectId);
  });

  app.get("/projects/:projectId/legacy-stock-mismatches", async (request, reply) => {
    const context = await projectContext(request, reply, "stock.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select * from public.legacy_stock_mismatch_reports
      where project_id = ${context.projectId}::uuid
      order by created_at desc
    `);
  });

  app.get("/projects/:projectId/plant", async (request, reply) => {
    const context = await projectContext(request, reply, "project_assignments.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      with usage as (
        select line.equipment_id,
          sum(line.worked_hours)::float8 as worked_hours,
          sum(line.idle_hours)::float8 as idle_hours,
          sum(case when dl.log_date >= date_trunc('month', current_date) then line.worked_hours else 0 end)::float8 as worked_this_month,
          max(dl.log_date) as last_used
        from public.daily_log_equipment line
        join public.daily_logs dl on dl.id = line.daily_log_id
        where dl.project_id = ${context.projectId}::uuid and dl.status = 'Approved'
        group by line.equipment_id
      ), cost as (
        select line.equipment_id, sum(ct.amount)::float8 as cost
        from public.cost_transactions ct
        join public.daily_log_equipment line on line.id = ct.source_line_id
        where ct.project_id = ${context.projectId}::uuid and ct.category = 'Equipment' and ct.source_type = 'daily_log'
        group by line.equipment_id
      )
      select plant.id, plant.asset_tag, plant.name, plant.class, plant.ownership, plant.active,
        assignment.from_date, assignment.to_date,
        coalesce(usage.worked_hours, 0) as worked_hours, coalesce(usage.idle_hours, 0) as idle_hours,
        coalesce(usage.worked_this_month, 0) as worked_this_month, usage.last_used,
        coalesce(cost.cost, 0) as cost,
        (select rate.hourly::float8 from public.equipment_rates rate
          where (rate.equipment_id = plant.id or (rate.equipment_id is null and rate.equipment_class = plant.class))
            and rate.effective_from <= current_date and (rate.effective_to is null or rate.effective_to >= current_date)
          order by (rate.equipment_id is null), rate.effective_from desc limit 1) as hourly_rate,
        (select min(service.service_date)::text from public.service_records service
          where service.equipment_id = plant.id and service.status = 'Scheduled' and service.service_type in ('Scheduled service', 'Inspection')) as next_service,
        exists(select 1 from public.service_records service
          where service.equipment_id = plant.id and service.status = 'Scheduled' and service.service_type in ('Repair', 'Breakdown')) as under_repair
      from public.project_resource_assignments assignment
      join public.company_equipment plant on plant.id = assignment.resource_id
      left join usage on usage.equipment_id = plant.id
      left join cost on cost.equipment_id = plant.id
      where assignment.project_id = ${context.projectId}::uuid and assignment.resource_type = 'equipment'
      order by plant.asset_tag
    `);
  });

  const serviceSchema = z.object({
    equipment_id: z.uuid(),
    service_date: z.iso.date(),
    service_type: z.enum(["Scheduled service", "Repair", "Inspection", "Breakdown"]),
    status: z.enum(["Scheduled", "Completed"]),
    performed_by: z.string().trim().max(200).nullable().optional(),
    cost: z.number().min(0).nullable().optional(),
    notes: z.string().trim().max(1000).optional()
  });

  app.get("/projects/:projectId/service-records", async (request, reply) => {
    const context = await projectContext(request, reply, "service_records.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select service.id, service.equipment_id, service.service_date::text as service_date, service.service_type, service.status,
        service.performed_by, service.cost::float8 as cost, service.notes, machine.asset_tag, machine.name as machine_name
      from public.service_records service
      join public.company_equipment machine on machine.id = service.equipment_id
      where service.project_id = ${context.projectId}::uuid
      order by (service.status = 'Completed'), service.service_date desc`);
  });

  async function saveService(request: Parameters<typeof projectContext>[0], reply: Parameters<typeof projectContext>[1], id: string | null) {
    const context = await projectContext(request, reply, id ? "service_records.edit" : "service_records.create");
    if (!context) return;
    const parsed = serviceSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid service record", details: z.flattenError(parsed.error) });
    const input = parsed.data;
    const onProject = await db.$queryRaw<Array<{ ok: boolean }>>(Prisma.sql`
      select exists(select 1 from public.project_resource_assignments where project_id = ${context.projectId}::uuid and resource_type = 'equipment' and resource_id = ${input.equipment_id}::uuid) as ok`);
    if (!onProject[0]?.ok) return reply.code(400).send({ error: "This machine is not on this project. Add it under Company lists → On this project → Machines." });
    const rows = id
      ? await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          update public.service_records set equipment_id = ${input.equipment_id}::uuid, service_date = ${input.service_date}::date, service_type = ${input.service_type},
            status = ${input.status}, performed_by = ${input.performed_by ?? null}, cost = ${input.cost ?? null}, notes = ${input.notes ?? ""}, updated_by = ${context.userId}::uuid
          where id = ${id}::uuid and project_id = ${context.projectId}::uuid returning id`)
      : await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          insert into public.service_records (project_id, equipment_id, service_date, service_type, status, performed_by, cost, notes, created_by, updated_by)
          values (${context.projectId}::uuid, ${input.equipment_id}::uuid, ${input.service_date}::date, ${input.service_type}, ${input.status},
            ${input.performed_by ?? null}, ${input.cost ?? null}, ${input.notes ?? ""}, ${context.userId}::uuid, ${context.userId}::uuid)
          returning id`);
    if (!rows[0]) return reply.code(404).send({ error: "Service record not found" });
    return reply.code(id ? 200 : 201).send(rows[0]);
  }

  app.post("/projects/:projectId/service-records", (request, reply) => saveService(request, reply, null));

  app.put("/projects/:projectId/service-records/:id", async (request, reply) => {
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid service record" });
    return saveService(request, reply, params.data.id);
  });

  app.delete("/projects/:projectId/service-records/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "service_records.delete");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid service record" });
    const removed = await db.$executeRaw(Prisma.sql`delete from public.service_records where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid`);
    if (removed === 0) return reply.code(404).send({ error: "Service record not found" });
    return reply.code(204).send();
  });

  app.get("/projects/:projectId/stores", async (request, reply) => {
    const context = await projectContext(request, reply, "stores.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select store.*, coalesce(nullif(keeper.full_name, ''), keeper.email) as keeper_name,
        location.code as location_code, location.name as location_name
      from public.stores store
      left join public.users keeper on keeper.id = store.keeper_user_id
      left join public.locations location on location.id = store.location_id
      where store.project_id = ${context.projectId}::uuid and store.active = true order by store.code
    `);
  });

  const storeSchema = z.object({
    name: z.string().trim().min(1).max(200),
    keeper_user_id: z.uuid().nullable().optional(),
    location_id: z.uuid().nullable().optional(),
    contact_phone: z.string().trim().max(50).nullable().optional(),
    delivery_address: z.string().trim().max(500).nullable().optional()
  });

  async function checkStoreLinks(projectId: string, input: z.infer<typeof storeSchema>) {
    if (input.keeper_user_id) {
      const member = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`select id from public.project_memberships where project_id = ${projectId}::uuid and user_id = ${input.keeper_user_id}::uuid`);
      if (!member[0]) return "The storekeeper must be a member of this project";
    }
    if (input.location_id) {
      const location = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`select id from public.locations where project_id = ${projectId}::uuid and id = ${input.location_id}::uuid`);
      if (!location[0]) return "Location not found in this project";
    }
    return null;
  }

  app.post("/projects/:projectId/stores", async (request, reply) => {
    const context = await projectContext(request, reply, "stores.create");
    if (!context) return;
    const parsed = storeSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid store" });
    const problem = await checkStoreLinks(context.projectId, parsed.data);
    if (problem) return reply.code(400).send({ error: problem });
    const rows = await db.$queryRaw(Prisma.sql`
      insert into public.stores (project_id, code, name, keeper_user_id, location_id, contact_phone, delivery_address)
      values (${context.projectId}::uuid, '', ${parsed.data.name}, ${parsed.data.keeper_user_id ?? null}::uuid,
        ${parsed.data.location_id ?? null}::uuid, ${parsed.data.contact_phone || null}, ${parsed.data.delivery_address || null})
      returning *
    `);
    return reply.code(201).send(Array.isArray(rows) ? rows[0] : rows);
  });

  app.patch("/projects/:projectId/stores/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "stores.create");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    const parsed = storeSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid store" });
    const problem = await checkStoreLinks(context.projectId, parsed.data);
    if (problem) return reply.code(400).send({ error: problem });
    const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      update public.stores set name = ${parsed.data.name}, keeper_user_id = ${parsed.data.keeper_user_id ?? null}::uuid,
        location_id = ${parsed.data.location_id ?? null}::uuid, contact_phone = ${parsed.data.contact_phone || null},
        delivery_address = ${parsed.data.delivery_address || null}, updated_at = now()
      where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
      returning *
    `);
    if (!rows[0]) return reply.code(404).send({ error: "Store not found" });
    return rows[0];
  });

  app.get("/projects/:projectId/stock", async (request, reply) => {
    const context = await projectContext(request, reply, "stock.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select sb.*, store.code as store_code, store.name as store_name,
        material.code as material_code, material.name as material_name
      from public.stock_balances sb
      join public.stores store on store.id = sb.store_id
      join public.materials material on material.id = sb.material_id
      where sb.project_id = ${context.projectId}::uuid
      order by store.code, material.code
    `);
  });

  app.get("/projects/:projectId/stock/reorder-levels", async (request, reply) => {
    const context = await projectContext(request, reply, "stock.view");
    if (!context) return;
    return (await loadMaterialPlan(db, context.projectId)).reorders;
  });

  app.put("/projects/:projectId/stock/reorder-levels/:materialId", async (request, reply) => {
    const context = await projectContext(request, reply, "stock.edit");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), materialId: z.uuid() }).safeParse(request.params);
    const parsed = z.object({ min_qty: z.number().nonnegative(), reorder_qty: z.number().positive().nullable().optional() }).safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Give a minimum of zero or more, and an order quantity above zero if you set one" });
    const material = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`select id from public.materials where id = ${params.data.materialId}::uuid`);
    if (!material[0]) return reply.code(404).send({ error: "Material not found" });
    await db.$executeRaw(Prisma.sql`
      insert into public.stock_reorder_levels (project_id, material_id, min_qty, reorder_qty, updated_by)
      values (${context.projectId}::uuid, ${params.data.materialId}::uuid, ${parsed.data.min_qty}, ${parsed.data.reorder_qty ?? null}, ${context.userId}::uuid)
      on conflict (project_id, material_id) do update set min_qty = excluded.min_qty, reorder_qty = excluded.reorder_qty, updated_by = excluded.updated_by, updated_at = now()
    `);
    return { material_id: params.data.materialId, min_qty: parsed.data.min_qty, reorder_qty: parsed.data.reorder_qty ?? null };
  });

  app.delete("/projects/:projectId/stock/reorder-levels/:materialId", async (request, reply) => {
    const context = await projectContext(request, reply, "stock.edit");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), materialId: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid material" });
    const removed = await db.$executeRaw(Prisma.sql`delete from public.stock_reorder_levels where project_id = ${context.projectId}::uuid and material_id = ${params.data.materialId}::uuid`);
    if (removed === 0) return reply.code(404).send({ error: "No minimum set for this material" });
    return reply.code(204).send();
  });

  app.post("/projects/:projectId/stock/:movement", async (request, reply) => {
    const context = await projectContext(request, reply, "stock.edit");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), movement: z.enum(["issue", "transfer", "return", "adjust", "receipt"])}).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid stock movement" });

    const parsed = z.object({
      store_id: z.uuid(),
      to_store_id: z.uuid().nullable().optional(),
      material_id: z.uuid(),
      qty: z.number().positive(),
      unit_cost: z.number().nonnegative().nullable().optional(),
      cost_code_id: z.uuid().nullable().optional(),
      source_type: z.string().trim().max(100).nullable().optional(),
      source_id: z.uuid().nullable().optional(),
      source_line_id: z.uuid().nullable().optional()
    }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid stock movement", details: z.flattenError(parsed.error) });

    const movement = params.data.movement;
    if (movement === "transfer" && (!parsed.data.to_store_id || parsed.data.to_store_id === parsed.data.store_id)) {
      return reply.code(400).send({ error: "Choose a different store to transfer to" });
    }
    if (movement === "receipt" && parsed.data.unit_cost == null) return reply.code(400).send({ error: "Enter the unit cost for a receipt" });
    const balance = await db.$queryRaw<Array<{ qty: Prisma.Decimal; weighted_average_cost: Prisma.Decimal }>>(Prisma.sql`
      select qty, weighted_average_cost from public.stock_balances
      where project_id = ${context.projectId}::uuid and store_id = ${parsed.data.store_id}::uuid and material_id = ${parsed.data.material_id}::uuid
    `);
    const onHand = balance[0]?.qty.toNumber() ?? 0;
    if ((movement === "issue" || movement === "transfer") && onHand < parsed.data.qty) {
      return reply.code(409).send({ error: `Only ${onHand} in stock in this store` });
    }
    let unitCost = parsed.data.unit_cost ?? 0;
    if ((movement === "issue" || movement === "transfer" || movement === "return") && parsed.data.unit_cost == null) {
      unitCost = balance[0]?.weighted_average_cost.toNumber() ?? 0;
    }

    await db.$transaction(async (tx) => {
      if (params.data.movement === "transfer") {
        if (!parsed.data.to_store_id) throw new Error("to_store_id is required for transfer");
        await tx.$executeRaw(Prisma.sql`
          insert into public.stock_transactions (project_id, store_id, material_id, type, qty, unit_cost, source_type, source_id, source_line_id, cost_code_id)
          values (${context.projectId}::uuid, ${parsed.data.store_id}::uuid, ${parsed.data.material_id}::uuid, 'transfer', ${-parsed.data.qty}, ${unitCost}, ${parsed.data.source_type ?? null}, ${parsed.data.source_id ?? null}::uuid, ${parsed.data.source_line_id ?? null}::uuid, ${parsed.data.cost_code_id ?? null}::uuid)
        `);
        await tx.$executeRaw(Prisma.sql`
          insert into public.stock_transactions (project_id, store_id, material_id, type, qty, unit_cost, source_type, source_id, source_line_id, cost_code_id)
          values (${context.projectId}::uuid, ${parsed.data.to_store_id}::uuid, ${parsed.data.material_id}::uuid, 'transfer', ${parsed.data.qty}, ${unitCost}, ${parsed.data.source_type ?? null}, ${parsed.data.source_id ?? null}::uuid, ${parsed.data.source_line_id ?? null}::uuid, ${parsed.data.cost_code_id ?? null}::uuid)
        `);
      } else {
        const qty = params.data.movement === "issue" ? -parsed.data.qty : parsed.data.qty;
        await tx.$executeRaw(Prisma.sql`
          insert into public.stock_transactions (project_id, store_id, material_id, type, qty, unit_cost, source_type, source_id, source_line_id, cost_code_id)
          values (${context.projectId}::uuid, ${parsed.data.store_id}::uuid, ${parsed.data.material_id}::uuid,
            ${params.data.movement}, ${qty}, ${unitCost}, ${parsed.data.source_type ?? null},
            ${parsed.data.source_id ?? null}::uuid, ${parsed.data.source_line_id ?? null}::uuid, ${parsed.data.cost_code_id ?? null}::uuid)
        `);
      }
      if (movement === "issue" || movement === "return") {
        const sign = movement === "issue" ? 1 : -1;
        await tx.$executeRaw(Prisma.sql`
          insert into public.cost_transactions (project_id, cost_code_id, category, txn_date, qty, rate, amount, source_type, source_id, source_line_id)
          values (${context.projectId}::uuid, ${parsed.data.cost_code_id ?? null}::uuid, 'Materials', current_date,
            ${sign * parsed.data.qty}, ${unitCost}, ${sign * parsed.data.qty * unitCost}, ${parsed.data.source_type ?? `stock_${movement}`},
            ${parsed.data.source_id ?? context.projectId}::uuid, ${parsed.data.source_line_id ?? null}::uuid)
        `);
      }
    });
    return { status: "posted", movement: params.data.movement };
  });

  app.get("/projects/:projectId/goods-receipts", async (request, reply) => {
    const context = await projectContext(request, reply, "goods_receipts.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select receipt.id, receipt.receipt_date, receipt.delivery_note, receipt.status, receipt.posted_at, receipt.purchase_order_id,
        receipt.number, po.po_number, supplier.name as supplier_name, store.code as store_code,
        count(line.id)::int as line_count,
        coalesce(sum((line.qty_received - line.qty_rejected) * line.unit_cost), 0)::float8 as accepted_value,
        string_agg(material.code || ' ' || (line.qty_received - line.qty_rejected)::text, ', ') as summary
      from public.goods_receipts receipt
      left join public.purchase_orders po on po.id = receipt.purchase_order_id
      left join public.suppliers supplier on supplier.id = po.supplier_id
      left join public.stores store on store.id = receipt.store_id
      left join public.goods_receipt_lines line on line.receipt_id = receipt.id
      left join public.materials material on material.id = line.material_id
      where receipt.project_id = ${context.projectId}::uuid
      group by receipt.id, po.id, supplier.id, store.id
      order by receipt.receipt_date desc, receipt.created_at desc
    `);
  });

  app.post("/projects/:projectId/goods-receipts", async (request, reply) => {
    const context = await projectContext(request, reply, "goods_receipts.create");
    if (!context) return;
    const parsed = z.object({ purchase_order_id: z.uuid().nullable().optional(), store_id: z.uuid().nullable().optional(), receipt_date: z.iso.date(), delivery_note: z.string().trim().max(200).nullable().optional(), lines: z.array(z.object({ purchase_order_line_id: z.uuid().nullable().optional(), material_id: z.uuid().nullable().optional(), store_id: z.uuid().nullable().optional(), qty_received: z.number().nonnegative(), qty_rejected: z.number().nonnegative().optional(), unit_cost: z.number().nonnegative(), price_note: z.string().trim().max(500).nullable().optional() })).min(1) }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid goods receipt", details: z.flattenError(parsed.error) });
    if (!parsed.data.store_id && parsed.data.lines.some((line) => !line.store_id)) return reply.code(400).send({ error: "Choose the store the goods go into" });
    if (parsed.data.lines.some((line) => !line.material_id)) return reply.code(400).send({ error: "Every line needs a material" });
    if (parsed.data.lines.some((line) => (line.qty_rejected ?? 0) > line.qty_received)) return reply.code(400).send({ error: "Rejected quantity cannot be more than received" });
    if (parsed.data.purchase_order_id) {
      const po = await db.$queryRaw<Array<{ status: string }>>(Prisma.sql`select status from public.purchase_orders where id = ${parsed.data.purchase_order_id}::uuid and project_id = ${context.projectId}::uuid`);
      if (!po[0]) return reply.code(404).send({ error: "Purchase order not found" });
      if (!["Ordered", "In transit"].includes(po[0].status)) return reply.code(409).send({ error: `Goods can only be received against an approved purchase order (this one is ${po[0].status.toLowerCase()})` });
      const canChangePrice = context.companyAdmin || resolveProjectPermission("goods_receipts.approve", context.permissions, context.role, context.roleId === null);
      const problem = await checkReceipt(context.projectId, parsed.data.purchase_order_id, parsed.data.lines, { checkPrice: true, canChangePrice });
      if (problem) return reply.code(409).send({ error: problem });
    } else if (parsed.data.lines.some((line) => line.purchase_order_line_id)) {
      return reply.code(400).send({ error: "Order lines need their purchase order" });
    }
    const receipt = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        insert into public.goods_receipts (project_id, purchase_order_id, store_id, receipt_date, delivery_note, status, created_by)
        values (${context.projectId}::uuid, ${parsed.data.purchase_order_id ?? null}::uuid, ${parsed.data.store_id ?? null}::uuid,
          ${parsed.data.receipt_date}::date, ${parsed.data.delivery_note ?? null}, 'Draft', ${context.userId}::uuid)
        returning id
      `);
      for (const line of parsed.data.lines) {
        await tx.$executeRaw(Prisma.sql`
          insert into public.goods_receipt_lines (receipt_id, purchase_order_line_id, material_id, store_id, qty_received, qty_rejected, unit_cost, price_note)
          values (${rows[0].id}::uuid, ${line.purchase_order_line_id ?? null}::uuid, ${line.material_id ?? null}::uuid,
            ${line.store_id ?? parsed.data.store_id ?? null}::uuid, ${line.qty_received}, ${line.qty_rejected ?? 0}, ${line.unit_cost}, ${line.price_note ?? ""})
        `);
      }
      return rows[0];
    });
    return reply.code(201).send(receipt);
  });

  app.post("/projects/:projectId/goods-receipts/:id/post", async (request, reply) => {
    const context = await projectContext(request, reply, "goods_receipts.approve");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), id: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid goods receipt" });
    const receipt = await db.$queryRaw<Array<{ id: string; status: string; store_id: string | null; purchase_order_id: string | null; receipt_date: Date }>>(Prisma.sql`
      select id, status, store_id, purchase_order_id, receipt_date from public.goods_receipts
      where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
    `);
    if (!receipt[0]) return reply.code(404).send({ error: "Goods receipt not found" });
    if (receipt[0].status !== "Draft") return reply.code(409).send({ error: "This goods receipt is already posted" });
    if (receipt[0].purchase_order_id) {
      const incoming = await db.$queryRaw<IncomingReceiptLine[]>(Prisma.sql`
        select purchase_order_line_id::text as purchase_order_line_id, qty_received::float8 as qty_received, qty_rejected::float8 as qty_rejected, unit_cost::float8 as unit_cost
        from public.goods_receipt_lines where receipt_id = ${params.data.id}::uuid`);
      const problem = await checkReceipt(context.projectId, receipt[0].purchase_order_id, incoming, { checkPrice: false, canChangePrice: true, excludeReceiptId: params.data.id });
      if (problem) return reply.code(409).send({ error: problem });
    }
    await db.$transaction(async (tx) => {
      const lines = await tx.$queryRaw<Array<{ id: string; material_id: string | null; store_id: string | null; purchase_order_line_id: string | null; qty_received: Prisma.Decimal; qty_rejected: Prisma.Decimal; unit_cost: Prisma.Decimal }>>(Prisma.sql`
        select id, material_id, store_id, purchase_order_line_id, qty_received, qty_rejected, unit_cost from public.goods_receipt_lines where receipt_id = ${params.data.id}::uuid
      `);
      for (const line of lines) {
        const acceptedQty = line.qty_received.minus(line.qty_rejected);
        const storeId = line.store_id ?? receipt[0].store_id;
        if (line.material_id && storeId && acceptedQty.greaterThan(0)) {
          await tx.$executeRaw(Prisma.sql`
            insert into public.stock_transactions (project_id, store_id, material_id, type, qty, unit_cost, source_type, source_id, source_line_id, txn_date)
            values (${context.projectId}::uuid, ${storeId}::uuid, ${line.material_id}::uuid, 'receipt', ${acceptedQty}, ${line.unit_cost}, 'goods_receipt', ${params.data.id}::uuid, ${line.id}::uuid, ${receipt[0].receipt_date})
            on conflict (source_type, source_id, source_line_id) do nothing
          `);
        }
        if (line.purchase_order_line_id && acceptedQty.greaterThan(0)) {
          await tx.$executeRaw(Prisma.sql`
            update public.commitments set remaining = greatest(remaining - ${acceptedQty.mul(line.unit_cost)}, 0), updated_at = now()
            where source_type = 'purchase_order' and source_line_id = ${line.purchase_order_line_id}::uuid
          `);
        }
      }
      if (receipt[0].purchase_order_id) {
        await tx.$executeRaw(Prisma.sql`
          update public.purchase_orders po set status = 'Delivered', updated_by = ${context.userId}::uuid, updated_at = now()
          where po.id = ${receipt[0].purchase_order_id}::uuid and po.status in ('Ordered', 'In transit')
            and not exists (
              select 1 from public.purchase_order_lines pol
              join public.purchase_order_line_receipts balance on balance.purchase_order_line_id = pol.id
              where pol.purchase_order_id = po.id
                and balance.expected > coalesce((
                  select sum(grl.qty_received - grl.qty_rejected) from public.goods_receipt_lines grl
                  join public.goods_receipts gr on gr.id = grl.receipt_id
                  where grl.purchase_order_line_id = pol.id and (gr.status = 'Posted' or gr.id = ${params.data.id}::uuid)
                ), 0) - balance.returned
            )
        `);
        await tx.$executeRaw(Prisma.sql`
          update public.supplier_returns sr set status = 'Replaced', updated_at = now()
          from public.purchase_orders po
          where po.id = sr.purchase_order_id and po.id = ${receipt[0].purchase_order_id}::uuid and po.status = 'Delivered' and sr.status = 'Replacement due'
        `);
      }
      await tx.$executeRaw(Prisma.sql`update public.goods_receipts set status = 'Posted', posted_at = now(), posted_by = ${context.userId}::uuid, updated_at = now() where id = ${params.data.id}::uuid`);
    });
    return { id: params.data.id, status: "Posted" };
  });

  app.get("/projects/:projectId/subcontracts", async (request, reply) => {
    const context = await projectContext(request, reply, "subcontracts.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select subcontract.id, subcontract.number, subcontract.description, subcontract.value::float8 as value,
        subcontract.retention_percent::float8 as retention_percent, subcontract.status, subcontract.subcontractor_id,
        subcontractor.name as subcontractor_name, subcontract.cost_code_id, code.code || ' — ' || code.name as cost_code,
        coalesce(sum(claim.gross_amount) filter (where claim.status = 'Approved'), 0)::float8 as claimed,
        coalesce(sum(claim.retention_amount) filter (where claim.status = 'Approved'), 0)::float8 as retention_held,
        count(claim.id)::int as claim_count
      from public.subcontracts subcontract
      left join public.subcontractors subcontractor on subcontractor.id = subcontract.subcontractor_id
      left join public.cost_codes code on code.id = subcontract.cost_code_id
      left join public.subcontract_claims claim on claim.subcontract_id = subcontract.id
      where subcontract.project_id = ${context.projectId}::uuid
      group by subcontract.id, subcontractor.id, code.id
      order by subcontract.created_at desc
    `);
  });

  app.post("/projects/:projectId/subcontracts", async (request, reply) => {
    const context = await projectContext(request, reply, "subcontracts.create");
    if (!context) return;
    const parsed = z.object({ subcontractor_id: z.uuid().nullable().optional(), description: z.string().trim().min(1).max(1000), value: z.number().nonnegative(), retention_percent: z.number().min(0).max(100).optional(), cost_code_id: z.uuid(), wbs_node_id: z.uuid().nullable().optional() }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid subcontract. Choose a cost code." });
    const created = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        insert into public.subcontracts (project_id, subcontractor_id, number, description, value, retention_percent, status, cost_code_id, wbs_node_id)
        values (${context.projectId}::uuid, ${parsed.data.subcontractor_id ?? null}::uuid,
          null,
          ${parsed.data.description}, ${parsed.data.value}, ${parsed.data.retention_percent ?? 0}, 'Approved', ${parsed.data.cost_code_id}::uuid, ${parsed.data.wbs_node_id ?? null}::uuid)
        returning id
      `);
      await tx.$executeRaw(Prisma.sql`
        insert into public.commitments (project_id, wbs_node_id, cost_code_id, source_type, source_id, source_line_id, amount, remaining)
        values (${context.projectId}::uuid, ${parsed.data.wbs_node_id ?? null}::uuid, ${parsed.data.cost_code_id}::uuid, 'subcontract', ${rows[0].id}::uuid, ${rows[0].id}::uuid, ${parsed.data.value}, ${parsed.data.value})
      `);
      return rows[0];
    });
    return reply.code(201).send(created);
  });

  app.put("/projects/:projectId/subcontracts/:id/cost-code", async (request, reply) => {
    const context = await projectContext(request, reply, "subcontracts.edit");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    const parsed = z.object({ cost_code_id: z.uuid() }).safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Choose a cost code" });
    const updated = await db.$transaction(async (tx) => {
      const rows = await tx.$executeRaw(Prisma.sql`
        update public.subcontracts set cost_code_id = ${parsed.data.cost_code_id}::uuid
        where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
      `);
      if (rows === 0) return 0;
      await tx.$executeRaw(Prisma.sql`
        update public.commitments set cost_code_id = ${parsed.data.cost_code_id}::uuid, updated_at = now()
        where source_type = 'subcontract' and source_id = ${params.data.id}::uuid
      `);
      await tx.$executeRaw(Prisma.sql`
        update public.cost_transactions set cost_code_id = ${parsed.data.cost_code_id}::uuid
        where source_type = 'subcontract_claim' and cost_code_id is null
          and source_id in (select id from public.subcontract_claims where subcontract_id = ${params.data.id}::uuid)
      `);
      return rows;
    });
    if (updated === 0) return reply.code(404).send({ error: "Subcontract not found" });
    return { id: params.data.id, cost_code_id: parsed.data.cost_code_id };
  });

  app.get("/projects/:projectId/subcontracts/:id/claims", async (request, reply) => {
    const context = await projectContext(request, reply, "subcontracts.view");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid subcontract" });
    return db.$queryRaw(Prisma.sql`
      select id, claim_date, gross_amount::float8 as gross_amount, retention_amount::float8 as retention_amount, net_amount::float8 as net_amount, status
      from public.subcontract_claims where subcontract_id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
      order by claim_date desc
    `);
  });

  app.post("/projects/:projectId/subcontracts/:id/claims", async (request, reply) => {
    const context = await projectContext(request, reply, "subcontracts.approve");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), id: z.uuid() }).safeParse(request.params);
    const parsed = z.object({ claim_date: z.iso.date(), gross_amount: z.number().nonnegative(), retention_amount: z.number().nonnegative().optional(), approve: z.boolean().optional() }).safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid subcontract claim" });
    const subcontract = await db.$queryRaw<Array<{ value: Prisma.Decimal; retention_percent: Prisma.Decimal; claimed: Prisma.Decimal }>>(Prisma.sql`
      select subcontract.value, subcontract.retention_percent,
        coalesce((select sum(gross_amount) from public.subcontract_claims claim where claim.subcontract_id = subcontract.id and claim.status = 'Approved'), 0) as claimed
      from public.subcontracts subcontract where subcontract.id = ${params.data.id}::uuid and subcontract.project_id = ${context.projectId}::uuid
    `);
    if (!subcontract[0]) return reply.code(404).send({ error: "Subcontract not found" });
    const left = subcontract[0].value.minus(subcontract[0].claimed);
    if (left.lessThan(parsed.data.gross_amount)) return reply.code(409).send({ error: `This claim is more than the ${left.toFixed(2)} left on the subcontract` });
    const retention = parsed.data.retention_amount ?? Number(subcontract[0].retention_percent.mul(parsed.data.gross_amount).div(100).toFixed(2));
    const claim = await db.$transaction(async (tx) => {
      const claimRows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        insert into public.subcontract_claims (project_id, subcontract_id, claim_date, gross_amount, retention_amount, status, approved_at, approved_by)
        values (${context.projectId}::uuid, ${params.data.id}::uuid, ${parsed.data.claim_date}::date, ${parsed.data.gross_amount}, ${retention},
          ${parsed.data.approve ? "Approved" : "Draft"}, ${parsed.data.approve ? new Date() : null}, ${parsed.data.approve ? context.userId : null}::uuid)
        returning id
      `);
      if (parsed.data.approve) {
        await tx.$executeRaw(Prisma.sql`
          insert into public.cost_transactions (project_id, wbs_node_id, cost_code_id, category, txn_date, qty, rate, amount, source_type, source_id, source_line_id)
          select ${context.projectId}::uuid, subcontract.wbs_node_id, subcontract.cost_code_id, 'Subcontract', ${parsed.data.claim_date}::date, 1, ${parsed.data.gross_amount}, ${parsed.data.gross_amount}, 'subcontract_claim', ${claimRows[0].id}::uuid, ${claimRows[0].id}::uuid
          from public.subcontracts subcontract where subcontract.id = ${params.data.id}::uuid
        `);
        await tx.$executeRaw(Prisma.sql`
          update public.commitments set remaining = greatest(remaining - ${parsed.data.gross_amount}, 0), updated_at = now()
          where source_type = 'subcontract' and source_id = ${params.data.id}::uuid
        `);
      }
      return claimRows[0];
    });
    return reply.code(201).send(claim);
  });
}
