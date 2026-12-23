import { z } from "zod";
import PDFDocument from "pdfkit";
import { notify, Prisma, usersWithPermission, type Service } from "@cems/shared";

type Doc = InstanceType<typeof PDFDocument>;
type PoRow = Record<string, unknown>;
type LineRow = { material_code: string | null; item: string; qty: number; unit_code: string | null; rate: number; amount: number };

const NAVY = "#173b63";
const GREY = "#64748b";
const LINE = "#cbd5e1";
const str = (value: unknown) => String(value ?? "").trim();
const isoDay = (value: unknown) => value instanceof Date ? value.toISOString().slice(0, 10) : str(value).slice(0, 10);
const longDay = (value: unknown) => {
  const iso = isoDay(value);
  if (!iso) return "—";
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};
const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantity = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 3 });
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export async function loadPoDocument(db: Service["db"], projectId: string, poId: string) {
  const rows = await db.$queryRaw<PoRow[]>(Prisma.sql`
    select po.*, supplier.name as supplier_name, supplier.phone as supplier_phone, supplier.email as supplier_email, supplier.contact_name as supplier_contact,
      project.name as project_name, store.name as store_name,
      coalesce(nullif(store.delivery_address, ''), settings.delivery_address, '') as deliver_address,
      coalesce(settings.delivery_hours, '') as deliver_hours,
      case when keeper.id is not null then coalesce(nullif(keeper.full_name, ''), keeper.email) else coalesce(settings.site_contact_name, '') end as deliver_contact,
      coalesce(nullif(store.contact_phone, ''), settings.site_contact_phone, '') as deliver_phone,
      coalesce(nullif(raiser.full_name, ''), raiser.email) as raised_by_name, raiser.email as raised_by_email,
      coalesce(nullif(approver.full_name, ''), approver.email) as approved_by_name,
      company.name as company_name, company.report_header as company_header, company.currency
    from public.purchase_orders po
    join public.projects project on project.id = po.project_id
    left join public.suppliers supplier on supplier.id = po.supplier_id
    left join public.project_settings settings on settings.project_id = po.project_id
    left join public.stores store on store.id = po.deliver_to_store_id
    left join public.users keeper on keeper.id = store.keeper_user_id
    left join public.users raiser on raiser.id = po.created_by
    left join public.users approver on approver.id = po.approved_by
    left join public.company_settings company on company.singleton
    where po.id = ${poId}::uuid and po.project_id = ${projectId}::uuid
  `);
  if (!rows[0]) return null;
  const lines = await db.$queryRaw<LineRow[]>(Prisma.sql`
    select material.code as material_code, coalesce(material.name, nullif(pol.description, ''), 'Item') as item,
      (pol.qty - pol.cancelled_qty)::float8 as qty, unit.code as unit_code, pol.rate::float8 as rate, ((pol.qty - pol.cancelled_qty) * pol.rate)::float8 as amount
    from public.purchase_order_lines pol
    left join public.materials material on material.id = pol.material_id
    left join public.units unit on unit.id = coalesce(pol.unit_id, material.unit_id)
    where pol.project_id = ${projectId}::uuid and pol.purchase_order_id = ${poId}::uuid
    order by pol.created_at
  `);
  return { po: rows[0], lines };
}

function box(doc: Doc, x: number, y: number, width: number, title: string, lines: string[]) {
  doc.font("Helvetica-Bold").fontSize(8).fillColor(GREY).text(title, x + 10, y + 9, { width: width - 20, characterSpacing: 0.8 });
  let cursor = y + 22;
  lines.forEach((line, index) => {
    doc.font(index === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(index === 0 ? 10.5 : 9).fillColor("#0f172a").text(line, x + 10, cursor, { width: width - 20 });
    cursor = doc.y + 2;
  });
  return cursor + 6 - y;
}

export function renderPoPdf(data: { po: PoRow; lines: LineRow[] }) {
  const { po, lines } = data;
  const number = str(po.po_number) || "Purchase order";
  const revision = Number(po.revision ?? 0);
  const approved = ["Ordered", "In transit", "Delivered"].includes(str(po.status));
  const currency = str(po.currency) || "USD";
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: "A4", bufferPages: true, info: { Title: `Purchase order ${number}`, Author: str(po.company_name) } });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const left = 40;
    const width = 515;

    doc.rect(0, 0, 595, 6).fill(NAVY);
    doc.font("Helvetica-Bold").fontSize(17).fillColor(NAVY).text(str(po.company_name) || "Company", left, 34, { width: 300 });
    const header = str(po.company_header);
    if (header) doc.font("Helvetica").fontSize(8.5).fillColor(GREY).text(header, left, doc.y + 2, { width: 300 });
    const leftBottom = doc.y;
    doc.font("Helvetica-Bold").fontSize(20).fillColor("#0f172a").text("PURCHASE ORDER", 300, 32, { width: 255, align: "right" });
    doc.font("Helvetica-Bold").fontSize(11).fillColor(NAVY).text(number, 300, doc.y + 2, { width: 255, align: "right" });
    doc.font("Helvetica").fontSize(9).fillColor(GREY).text(`Date ${longDay(po.approved_at ?? po.created_at)}`, 300, doc.y + 2, { width: 255, align: "right" });
    if (revision > 0) doc.font("Helvetica-Bold").fontSize(9).fillColor("#b45309").text(`Change ${revision} — replaces all earlier copies`, 300, doc.y + 2, { width: 255, align: "right" });
    let y = Math.max(leftBottom, doc.y) + 14;

    if (!approved) {
      doc.rect(left, y, width, 24).fill("#fef2f2");
      doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#b91c1c").text(str(po.status) === "Cancelled" ? "CANCELLED — this order is no longer valid." : "DRAFT — NOT APPROVED. Do not send to the supplier yet.", left + 10, y + 7, { width: width - 20 });
      y += 34;
    }

    const half = (width - 12) / 2;
    const supplierLines = [str(po.supplier_name) || "—", str(po.supplier_contact) ? `Attn: ${str(po.supplier_contact)}` : "", str(po.supplier_phone), str(po.supplier_email)].filter(Boolean);
    const contact = [str(po.deliver_contact), str(po.deliver_phone)].filter(Boolean).join(" · ");
    const deliverLines = [str(po.store_name) || str(po.project_name) || "Project site", str(po.deliver_address) || "Address not set — call the contact below",
      contact ? `On arrival call ${contact}` : "", str(po.deliver_hours) ? `Receiving hours: ${str(po.deliver_hours)}` : ""].filter(Boolean);
    const top = y;
    const h1 = box(doc, left, top, half, "SUPPLIER", supplierLines);
    const h2 = box(doc, left + half + 12, top, half, "DELIVER TO", deliverLines);
    const boxHeight = Math.max(h1, h2);
    doc.lineWidth(0.8).strokeColor(LINE).roundedRect(left, top, half, boxHeight, 4).stroke().roundedRect(left + half + 12, top, half, boxHeight, 4).stroke();
    y = top + boxHeight + 12;

    const facts: Array<[string, string]> = [["PROJECT", str(po.project_name) || "—"], ["DELIVER BY", longDay(po.required_date)], ["RAISED BY", str(po.raised_by_name) || "—"], ["APPROVED BY", approved ? str(po.approved_by_name) || "—" : "Not yet"]];
    const factWidth = width / facts.length;
    doc.rect(left, y, width, 36).fill("#f1f5f9");
    facts.forEach(([label, value], index) => {
      doc.font("Helvetica-Bold").fontSize(7.5).fillColor(GREY).text(label, left + 10 + index * factWidth, y + 7, { width: factWidth - 14, characterSpacing: 0.6 });
      doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#0f172a").text(value, left + 10 + index * factWidth, y + 19, { width: factWidth - 14, height: 12, ellipsis: true });
    });
    y += 48;

    const cols = [{ label: "#", w: 24, align: "left" }, { label: "ITEM", w: 221, align: "left" }, { label: "QTY", w: 62, align: "right" }, { label: "UNIT", w: 48, align: "left" }, { label: `RATE (${currency})`, w: 76, align: "right" }, { label: `AMOUNT (${currency})`, w: 84, align: "right" }] as const;
    const tableHeader = () => {
      doc.rect(left, y, width, 22).fill(NAVY);
      let x = left;
      for (const col of cols) { doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#ffffff").text(col.label, x + 6, y + 8, { width: col.w - 12, align: col.align }); x += col.w; }
      y += 22;
    };
    tableHeader();
    let total = 0;
    lines.forEach((line, index) => {
      const item = line.material_code ? `${line.item}\n${line.material_code}` : line.item;
      doc.font("Helvetica").fontSize(9);
      const rowHeight = Math.max(22, doc.heightOfString(item, { width: cols[1].w - 12 }) + 12);
      if (y + rowHeight > 740) { doc.addPage(); y = 50; tableHeader(); }
      if (index % 2 === 1) doc.rect(left, y, width, rowHeight).fill("#f8fafc");
      const cells = [String(index + 1), item, quantity(line.qty), str(line.unit_code), money(line.rate), money(line.amount)];
      let x = left;
      cells.forEach((cell, cellIndex) => {
        const col = cols[cellIndex];
        doc.font(cellIndex === 5 ? "Helvetica-Bold" : "Helvetica").fontSize(9).fillColor(cellIndex === 1 && cell.includes("\n") ? "#0f172a" : "#1e293b").text(cell, x + 6, y + 6, { width: col.w - 12, align: col.align });
        x += col.w;
      });
      doc.moveTo(left, y + rowHeight).lineTo(left + width, y + rowHeight).lineWidth(0.5).strokeColor("#e2e8f0").stroke();
      y += rowHeight;
      total += Number(line.amount) || 0;
    });

    if (y + 120 > 780) { doc.addPage(); y = 50; }
    y += 10;
    doc.rect(left + width - 230, y, 230, 30).fill(NAVY);
    doc.font("Helvetica-Bold").fontSize(10).fillColor("#ffffff").text(`TOTAL (${currency})`, left + width - 220, y + 10, { width: 100 });
    doc.fontSize(12).text(money(total), left + width - 120, y + 9, { width: 110, align: "right" });
    y += 46;

    const terms = [
      `Quote ${number} on your delivery note and on your invoice.`,
      "Deliver by the date above, to the address above, within the receiving hours.",
      "Goods are counted and checked on arrival. Wrong, short or damaged goods may be refused.",
      "Invoice only what was delivered, at the prices on this order."
    ];
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#0f172a").text("Please note", left, y);
    doc.font("Helvetica").fontSize(8.5).fillColor("#334155");
    for (const term of terms) {
      const termY = doc.y + 3;
      doc.text("•", left, termY);
      doc.text(term, left + 10, termY, { width: 290 });
    }
    const signY = y + 8;
    const approver = str(po.approved_by_name);
    doc.moveTo(left + width - 180, signY + 40).lineTo(left + width, signY + 40).lineWidth(0.8).strokeColor("#94a3b8").stroke();
    doc.font("Helvetica").fontSize(8.5).fillColor(GREY).text(approved ? `Approved${approver ? ` by ${approver}` : ""}${po.approved_at ? ` · ${longDay(po.approved_at)}` : ""}` : "Not approved yet", left + width - 180, signY + 45, { width: 180, align: "center" });

    const range = doc.bufferedPageRange();
    for (let page = range.start; page < range.start + range.count; page += 1) {
      doc.switchToPage(page);
      doc.page.margins.bottom = 0;
      doc.font("Helvetica").fontSize(7.5).fillColor("#94a3b8").text(`${number} · ${str(po.company_name)} · page ${page - range.start + 1} of ${range.count}`, left, 806, { width, align: "center", lineBreak: false });
    }
    doc.end();
  });
}

async function sendEmail(body: Record<string, unknown>) {
  const token = process.env.INTERNAL_SERVICE_TOKEN ?? "";
  const response = await fetch(`http://127.0.0.1:${process.env.PLATFORM_PORT ?? 4006}/internal/send-email`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-internal-token": token, "x-service-token": token, "x-user-id": "00000000-0000-0000-0000-000000000000", "x-user-role": "admin" },
    body: JSON.stringify(body)
  });
  const result = await response.json().catch(() => ({})) as { error?: string };
  return { ok: response.ok, status: response.status, error: result.error };
}

const emailSchema = z.object({
  message: z.string().trim().max(5000).optional(),
  copy_me: z.boolean().optional()
});

const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function recipients(db: Service["db"], projectId: string, poId: string, userId: string) {
  const rows = await db.$queryRaw<Array<{ supplier_emails: string; supplier_name: string | null; me: string | null }>>(Prisma.sql`
    select concat_ws(',', company.email, supplier.email) as supplier_emails, supplier.name as supplier_name,
      (select email from public.users where id = ${userId}::uuid) as me
    from public.purchase_orders po
    left join public.suppliers supplier on supplier.id = po.supplier_id
    left join lateral (
      select email from public.company_suppliers company where lower(trim(company.name)) = lower(trim(supplier.name)) and coalesce(company.email, '') <> '' limit 1
    ) company on true
    where po.id = ${poId}::uuid and po.project_id = ${projectId}::uuid`);
  const row = rows[0];
  const to = [...new Set((row?.supplier_emails ?? "").split(/[,;\s]+/).map((item) => item.trim().toLowerCase()).filter((item) => validEmail.test(item)))].slice(0, 5);
  return { to, me: row?.me ?? null, supplier_name: row?.supplier_name ?? null };
}

export function registerPoDocumentRoutes(service: Service) {
  const { app, db, projectContext } = service;
  const params = z.object({ projectId: z.uuid(), poId: z.uuid() });

  app.get("/projects/:projectId/purchase-orders/:poId/pdf", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.view");
    if (!context) return;
    const parsed = params.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid purchase order" });
    const data = await loadPoDocument(db, context.projectId, parsed.data.poId);
    if (!data) return reply.code(404).send({ error: "Purchase order not found" });
    reply.header("content-type", "application/pdf");
    reply.header("content-disposition", `inline; filename=${str(data.po.po_number) || "purchase-order"}.pdf`);
    return reply.send(await renderPoPdf(data));
  });

  app.get("/projects/:projectId/purchase-orders/:poId/email-recipients", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.view");
    if (!context) return;
    const parsed = params.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid purchase order" });
    return recipients(db, context.projectId, parsed.data.poId, context.userId);
  });

  app.post("/projects/:projectId/purchase-orders/:poId/email", async (request, reply) => {
    const context = await projectContext(request, reply, "purchase_orders.edit");
    if (!context) return;
    const parsed = params.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid purchase order" });
    const body = emailSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: body.error.issues[0]?.message ?? "Invalid email" });
    const data = await loadPoDocument(db, context.projectId, parsed.data.poId);
    if (!data) return reply.code(404).send({ error: "Purchase order not found" });
    const { po } = data;
    if (!["Ordered", "In transit"].includes(str(po.status))) {
      return reply.code(409).send({ error: str(po.status) === "Requested" ? "Approve the purchase order before sending it to the supplier" : `This purchase order is ${str(po.status).toLowerCase()}, so it is not sent again` });
    }
    const people = await recipients(db, context.projectId, parsed.data.poId, context.userId);
    if (!people.to.length) return reply.code(409).send({ error: `${str(po.supplier_name) || "This supplier"} has no email address. Add it in Company lists → Suppliers, then send again.` });
    const number = str(po.po_number);
    const revision = Number(po.revision ?? 0);
    const company = str(po.company_name) || "CEMS";
    const subject = `Purchase order ${number}${revision > 0 ? ` — change ${revision}` : ""} from ${company}`;
    const message = body.data.message?.trim() || `Please find attached purchase order ${number}. Kindly confirm the delivery date.`;
    const pdf = await renderPoPdf(data);
    const sender = await db.$queryRaw<Array<{ email: string; name: string }>>(Prisma.sql`select email, coalesce(nullif(full_name, ''), email) as name from public.users where id = ${context.userId}::uuid`);
    const signature = [sender[0]?.name, company].filter(Boolean).join("\n");
    const text = `${message}\n\n${signature}`;
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">${escapeHtml(message).replaceAll("\n", "<br>")}<br><br>
      <table style="border-collapse:collapse;font-size:13px"><tr><td style="padding:2px 12px 2px 0;color:#64748b">Order</td><td><b>${escapeHtml(number)}</b>${revision > 0 ? ` (change ${revision}, replaces earlier copies)` : ""}</td></tr>
      <tr><td style="padding:2px 12px 2px 0;color:#64748b">Deliver by</td><td>${escapeHtml(longDay(po.required_date))}</td></tr>
      <tr><td style="padding:2px 12px 2px 0;color:#64748b">Deliver to</td><td>${escapeHtml(str(po.store_name) || str(po.project_name))}</td></tr></table><br>
      ${escapeHtml(signature).replaceAll("\n", "<br>")}</div>`;
    const sent = await sendEmail({
      to: people.to, cc: body.data.copy_me && people.me ? [people.me] : undefined, reply_to: sender[0]?.email || undefined, subject, text, html,
      attachments: [{ filename: `${number || "purchase-order"}.pdf`, content_base64: pdf.toString("base64"), content_type: "application/pdf" }]
    }).catch(() => ({ ok: false, status: 502, error: "Could not reach the email service" }));
    if (!sent.ok) return reply.code(sent.status === 503 ? 503 : 502).send({ error: sent.error ?? "The email was not sent" });
    const to = people.to.join(", ");
    await db.$executeRaw(Prisma.sql`update public.purchase_orders set emailed_at = now(), emailed_to = ${to}, emailed_revision = revision where id = ${parsed.data.poId}::uuid`);
    await notify(service, context.userId, await usersWithPermission(service, context.projectId, "goods_receipts.create"), "purchase_order", parsed.data.poId,
      "Order sent to supplier", `${number} was emailed to ${str(po.supplier_name)}. Expect it by ${longDay(po.required_date)}.`);
    return { id: parsed.data.poId, emailed_to: to, revision };
  });
}
