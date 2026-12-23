import { z } from "zod";
import { matchInvoice, notify, Prisma, usersWithPermission, type InvoiceLineInput, type InvoiceOrderLine, type Service } from "@cems/shared";

type Client = Pick<Service["db"], "$queryRaw">;

async function orderLines(client: Client, projectId: string, poId: string, exceptInvoice: string | null) {
  return client.$queryRaw<InvoiceOrderLine[]>(Prisma.sql`
    select pol.id::text as id, coalesce(material.name, pol.description) as material, unit.code as unit,
      pol.qty::float8 as ordered, pol.rate::float8 as rate, balance.kept::float8 as received,
      (coalesce((select sum(sil.qty) from public.supplier_invoice_lines sil
        join public.supplier_invoices si on si.id = sil.invoice_id
        where sil.purchase_order_line_id = pol.id and si.status <> 'Rejected' and si.id is distinct from ${exceptInvoice}::uuid
          and (${exceptInvoice}::uuid is null or si.status in ('Approved', 'Paid')
            or si.created_at < (select own.created_at from public.supplier_invoices own where own.id = ${exceptInvoice}::uuid))), 0) - balance.credited)::float8 as billed_before
    from public.purchase_order_lines pol
    join public.purchase_order_line_receipts balance on balance.purchase_order_line_id = pol.id
    left join public.materials material on material.id = pol.material_id
    left join public.units unit on unit.id = pol.unit_id
    where pol.project_id = ${projectId}::uuid and pol.purchase_order_id = ${poId}::uuid
    order by pol.created_at`);
}

const lineSchema = z.object({ purchase_order_line_id: z.uuid(), qty: z.number().positive(), rate: z.number().nonnegative() });
const createSchema = z.object({
  purchase_order_id: z.uuid(),
  invoice_date: z.iso.date(),
  due_date: z.iso.date().nullable().optional(),
  tax_amount: z.number().nonnegative().max(1e12).optional(),
  lines: z.array(lineSchema).min(1).max(200)
}).refine((value) => !value.due_date || value.due_date >= value.invoice_date, { message: "The due date cannot be before the invoice date" });

export function registerInvoiceRoutes(service: Service) {
  const { app, db, projectContext } = service;

  async function invoice(projectId: string, id: string) {
    const rows = await db.$queryRaw<Array<{ id: string; status: string; purchase_order_id: string; number: string | null; created_by: string }>>(Prisma.sql`
      select id::text, status, purchase_order_id::text, number, created_by::text from public.supplier_invoices where id = ${id}::uuid and project_id = ${projectId}::uuid`);
    return rows[0] ?? null;
  }

  async function storeMatch(projectId: string, invoiceId: string, poId: string) {
    const lines = await db.$queryRaw<Array<InvoiceLineInput & { id: string }>>(Prisma.sql`
      select id::text, purchase_order_line_id::text, qty::float8 as qty, rate::float8 as rate from public.supplier_invoice_lines where invoice_id = ${invoiceId}::uuid order by created_at`);
    const result = matchInvoice(await orderLines(db, projectId, poId, invoiceId), lines);
    await db.$transaction([
      ...result.lines.map((line, index) => db.$executeRaw(Prisma.sql`update public.supplier_invoice_lines set problems = ${line.problems.join("; ")} where id = ${lines[index].id}::uuid`)),
      db.$executeRaw(Prisma.sql`update public.supplier_invoices set status = ${result.status}, updated_at = now() where id = ${invoiceId}::uuid`)
    ]);
    return result.status;
  }

  app.get("/projects/:projectId/supplier-invoices", async (request, reply) => {
    const context = await projectContext(request, reply, "supplier_invoices.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select si.id, si.number, si.supplier_invoice_no, si.invoice_date, si.due_date, si.status, si.note, si.paid_on, si.payment_ref,
        si.tax_amount::float8 as tax_amount, si.purchase_order_id, po.po_number, supplier.name as supplier_name,
        coalesce(sum(line.amount), 0)::float8 as lines_total,
        (coalesce(sum(line.amount), 0) + si.tax_amount)::float8 as total,
        count(line.id) filter (where line.problems <> '')::int as problem_lines,
        approver.full_name as approved_by_name
      from public.supplier_invoices si
      join public.purchase_orders po on po.id = si.purchase_order_id
      left join public.suppliers supplier on supplier.id = po.supplier_id
      left join public.supplier_invoice_lines line on line.invoice_id = si.id
      left join public.users approver on approver.id = si.approved_by
      where si.project_id = ${context.projectId}::uuid
      group by si.id, po.id, supplier.id, approver.id
      order by si.created_at desc`);
  });

  app.get("/projects/:projectId/supplier-invoices/:id/lines", async (request, reply) => {
    const context = await projectContext(request, reply, "supplier_invoices.view");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), id: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid invoice" });
    const found = await invoice(context.projectId, params.data.id);
    if (!found) return reply.code(404).send({ error: "Invoice not found" });
    const order = new Map((await orderLines(db, context.projectId, found.purchase_order_id, found.id)).map((line) => [line.id, line]));
    const lines = await db.$queryRaw<Array<{ id: string; purchase_order_line_id: string; qty: number; rate: number; amount: number; problems: string }>>(Prisma.sql`
      select id::text, purchase_order_line_id::text, qty::float8 as qty, rate::float8 as rate, amount::float8 as amount, problems
      from public.supplier_invoice_lines where invoice_id = ${found.id}::uuid order by created_at`);
    return lines.map((line) => {
      const po = order.get(line.purchase_order_line_id);
      return { ...line, material: po?.material ?? "", unit: po?.unit ?? null, ordered: po?.ordered ?? 0, order_rate: po?.rate ?? 0, received: po?.received ?? 0, billed_before: po?.billed_before ?? 0 };
    });
  });

  app.get("/projects/:projectId/purchase-orders/:poId/to-bill", async (request, reply) => {
    const context = await projectContext(request, reply, "supplier_invoices.view");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), poId: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid purchase order" });
    return orderLines(db, context.projectId, params.data.poId, null);
  });

  app.post("/projects/:projectId/supplier-invoices", async (request, reply) => {
    const context = await projectContext(request, reply, "supplier_invoices.create");
    if (!context) return;
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid invoice" });
    const input = parsed.data;
    const po = await db.$queryRaw<Array<{ status: string; supplier_id: string | null; po_number: string | null }>>(Prisma.sql`
      select status, supplier_id::text as supplier_id, po_number from public.purchase_orders where id = ${input.purchase_order_id}::uuid and project_id = ${context.projectId}::uuid`);
    if (!po[0]) return reply.code(404).send({ error: "Purchase order not found" });
    if (!["Ordered", "In transit", "Delivered"].includes(po[0].status)) return reply.code(409).send({ error: "Only an approved purchase order can be billed" });
    const billCount = await db.$queryRaw<Array<{ count: number }>>(Prisma.sql`select count(*)::int as count from public.supplier_invoices where purchase_order_id = ${input.purchase_order_id}::uuid`);
    const theirNo = `${po[0].po_number ?? "PO"}-B${(billCount[0]?.count ?? 0) + 1}`;
    const total = Math.round((input.lines.reduce((sum, line) => sum + line.qty * line.rate, 0) + (input.tax_amount ?? 0)) * 100) / 100;
    const duplicate = await db.$queryRaw<Array<{ number: string | null }>>(Prisma.sql`
      select si.number from public.supplier_invoices si join public.purchase_orders other on other.id = si.purchase_order_id
      where si.project_id = ${context.projectId}::uuid and si.status <> 'Rejected' and other.supplier_id is not distinct from ${po[0].supplier_id}::uuid
        and si.invoice_date = ${input.invoice_date}::date
        and round(si.tax_amount + coalesce((select sum(line.amount) from public.supplier_invoice_lines line where line.invoice_id = si.id), 0), 2) = round(${total}::numeric, 2)
      limit 1`);
    if (duplicate[0]) return reply.code(409).send({ error: `${duplicate[0].number ?? "Another invoice"} from this supplier has the same date and total. It looks like the same bill.` });

    const result = matchInvoice(await orderLines(db, context.projectId, input.purchase_order_id, null), input.lines);
    const id = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        insert into public.supplier_invoices (project_id, number, purchase_order_id, supplier_invoice_no, invoice_date, due_date, tax_amount, status, created_by)
        values (${context.projectId}::uuid, public.next_document_number(${context.projectId}::uuid, 'supplier_invoices', 'number', 'INV', 4),
          ${input.purchase_order_id}::uuid, ${theirNo}, ${input.invoice_date}::date, ${input.due_date ?? null}::date, ${input.tax_amount ?? 0}, ${result.status}, ${context.userId}::uuid)
        returning id::text`);
      for (const line of result.lines) {
        await tx.$executeRaw(Prisma.sql`
          insert into public.supplier_invoice_lines (invoice_id, project_id, purchase_order_line_id, qty, rate, problems)
          values (${rows[0].id}::uuid, ${context.projectId}::uuid, ${line.purchase_order_line_id}::uuid, ${line.qty}, ${line.rate}, ${line.problems.join("; ")})`);
      }
      return rows[0].id;
    });
    if (result.status === "On hold") {
      await notify(service, context.userId, await usersWithPermission(service, context.projectId, "supplier_invoices.approve"), "supplier_invoice", id,
        "Supplier invoice on hold", `Bill ${theirNo} for ${po[0].po_number ?? "a purchase order"} does not match the order or the deliveries. Check it before it is paid.`);
    }
    return reply.code(201).send({ id, status: result.status, lines: result.lines });
  });

  app.post("/projects/:projectId/supplier-invoices/:id/:command", async (request, reply) => {
    const params = z.object({ projectId: z.uuid(), id: z.uuid(), command: z.enum(["recheck", "approve", "reject", "pay"]) }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid invoice command" });
    const { command } = params.data;
    const context = await projectContext(request, reply, command === "recheck" ? "supplier_invoices.edit" : "supplier_invoices.approve");
    if (!context) return;
    const found = await invoice(context.projectId, params.data.id);
    if (!found) return reply.code(404).send({ error: "Invoice not found" });
    const body = z.object({ note: z.string().trim().max(1000).optional(), paid_on: z.iso.date().optional(), payment_ref: z.string().trim().max(200).optional() }).safeParse(request.body ?? {});
    if (!body.success) return reply.code(400).send({ error: "Invalid details" });
    const note = body.data.note ?? "";

    if (command === "recheck") {
      if (!["Matched", "On hold"].includes(found.status)) return reply.code(409).send({ error: `This invoice is already ${found.status.toLowerCase()}` });
      return { id: found.id, status: await storeMatch(context.projectId, found.id, found.purchase_order_id) };
    }
    if (command === "approve") {
      if (!["Matched", "On hold"].includes(found.status)) return reply.code(409).send({ error: `This invoice is already ${found.status.toLowerCase()}` });
      const status = await storeMatch(context.projectId, found.id, found.purchase_order_id);
      if (status === "On hold" && !note) return reply.code(400).send({ error: "This invoice does not match. Write why it should be paid anyway." });
      await db.$executeRaw(Prisma.sql`update public.supplier_invoices set status = 'Approved', note = ${note}, approved_by = ${context.userId}::uuid, approved_at = now(), updated_at = now() where id = ${found.id}::uuid`);
      return { id: found.id, status: "Approved" };
    }
    if (command === "reject") {
      if (!["Matched", "On hold"].includes(found.status)) return reply.code(409).send({ error: `This invoice is already ${found.status.toLowerCase()}` });
      if (!note) return reply.code(400).send({ error: "Write why the invoice is rejected, so the supplier can be told" });
      await db.$executeRaw(Prisma.sql`update public.supplier_invoices set status = 'Rejected', note = ${note}, updated_at = now() where id = ${found.id}::uuid`);
      await notify(service, context.userId, [found.created_by], "supplier_invoice", found.id, "Supplier invoice rejected", `Invoice ${found.number ?? ""} was rejected: ${note}`);
      return { id: found.id, status: "Rejected" };
    }
    if (found.status !== "Approved") return reply.code(409).send({ error: "Approve the invoice for payment first" });
    await db.$executeRaw(Prisma.sql`update public.supplier_invoices set status = 'Paid', paid_on = ${body.data.paid_on ?? new Date().toISOString().slice(0, 10)}::date, payment_ref = ${body.data.payment_ref ?? ""}, updated_at = now() where id = ${found.id}::uuid`);
    return { id: found.id, status: "Paid" };
  });
}
