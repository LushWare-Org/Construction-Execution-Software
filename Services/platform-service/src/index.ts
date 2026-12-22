import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { v2 as cloudinary } from "cloudinary";
import nodemailer from "nodemailer";
import { createService, Prisma } from "@cems/shared";

const service = createService("platform", 4006);
const { app, db, companyContext, projectContext } = service;

const cloudinaryConfigured = Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
if (cloudinaryConfigured) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true
  });
}

const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
const mailTransport = smtpConfigured ? nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT ?? 587),
  secure: process.env.SMTP_SECURE === "true",
  auth: { user: process.env.SMTP_USER!, pass: process.env.SMTP_PASS! }
}) : null;
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

const companySettingsSelect = {
  singleton: true,
  name: true,
  logo_attachment_id: true,
  currency: true,
  timezone: true,
  week_start: true,
  report_header: true,
  updated_by: true,
  created_at: true,
  updated_at: true
} as const;

const companySettingsSchema = z.object({
  name: z.string().trim().min(1).max(200),
  currency: z.string().trim().min(3).max(12),
  timezone: z.string().trim().min(1).max(100),
  week_start: z.enum(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]),
  report_header: z.string().trim().max(1000)
});

async function settings() {
  return db.companySetting.findUnique({ where: { singleton: true }, select: companySettingsSelect });
}

app.get("/public/branding", async () => {
  const value = await settings();
  return { name: value?.name ?? "CEMS", logo_url: null };
});

app.get("/admin/settings", async (request, reply) => {
  const context = await companyContext(request, reply, "company_settings.view");
  if (!context) return;
  const value = await settings();
  if (!value) return reply.code(404).send({ error: "Company settings not found" });
  return value;
});

app.put("/admin/settings", async (request, reply) => {
  const context = await companyContext(request, reply, "company_settings.edit");
  if (!context) return;
  const parsed = companySettingsSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid company settings", details: z.flattenError(parsed.error) });
  return db.companySetting.update({
    where: { singleton: true },
    data: { ...parsed.data, updated_by: context.userId },
    select: companySettingsSelect
  });
});

const lookupListParamsSchema = z.object({ key: z.string().trim().min(1).max(100) });
const lookupItemsSchema = z.object({
  items: z.array(z.object({
    value: z.string().trim().min(1).max(100),
    label: z.string().trim().min(1).max(200),
    sort: z.number().int().min(0).max(100000).default(0),
    active: z.boolean().default(true)
  })).min(1).max(500)
});

app.get("/admin/lists/:key/items", async (request, reply) => {
  const context = await companyContext(request, reply, "lookup_lists.view");
  if (!context) return;
  const params = lookupListParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid lookup list" });
  const list = await db.lookupList.findUnique({
    where: { key: params.data.key },
    include: { items: { orderBy: [{ sort: "asc" }, { label: "asc" }] } }
  });
  if (!list) return reply.code(404).send({ error: "Lookup list not found" });
  return list;
});

app.put("/admin/lists/:key/items", async (request, reply) => {
  const context = await companyContext(request, reply, "lookup_lists.edit");
  if (!context) return;
  const params = lookupListParamsSchema.safeParse(request.params);
  const parsed = lookupItemsSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid lookup items", details: parsed.success ? undefined : z.flattenError(parsed.error) });
  const list = await db.lookupList.findUnique({ where: { key: params.data.key }, select: { id: true } });
  if (!list) return reply.code(404).send({ error: "Lookup list not found" });

  return db.$transaction(async (tx) => {
    await tx.lookupItem.updateMany({ where: { list_id: list.id }, data: { active: false } });
    await Promise.all(parsed.data.items.map((item) => tx.lookupItem.upsert({
      where: { list_id_value: { list_id: list.id, value: item.value } },
      create: { list_id: list.id, ...item },
      update: item
    })));
    return tx.lookupList.findUniqueOrThrow({
      where: { id: list.id },
      include: { items: { orderBy: [{ sort: "asc" }, { label: "asc" }] } }
    });
  });
});

const numberingSchema = z.object({
  name: z.string().trim().min(1).max(200),
  pattern: z.string().trim().min(1).max(200).refine((value) => /\{0+\}/.test(value), "Pattern must include a numeric token such as {0000}"),
  next_value: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  reset_policy: z.enum(["never", "yearly"]),
  reset_year: z.coerce.number().int().min(2000).max(9999).nullable().optional()
});

app.get("/admin/numbering", async (request, reply) => {
  const context = await companyContext(request, reply, "numbering_sequences.view");
  if (!context) return;
  return db.numberingSequence.findMany({ orderBy: { key: "asc" } });
});

app.put("/admin/numbering/:key", async (request, reply) => {
  const context = await companyContext(request, reply, "numbering_sequences.edit");
  if (!context) return;
  const params = lookupListParamsSchema.safeParse(request.params);
  const parsed = numberingSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid numbering sequence", details: parsed.success ? undefined : z.flattenError(parsed.error) });
  const current = await db.numberingSequence.findUnique({ where: { key: params.data.key } });
  if (!current) return reply.code(404).send({ error: "Numbering sequence not found" });
  return db.numberingSequence.update({
    where: { key: params.data.key },
    data: { ...parsed.data, next_value: BigInt(parsed.data.next_value) }
  });
});

const attachmentSignSchema = z.object({
  project_id: z.uuid(),
  entity_type: z.enum(["daily_log", "work_order", "inspection", "issue", "wbs_node"]),
  entity_id: z.uuid()
});
const attachmentConfirmSchema = attachmentSignSchema.extend({
  public_id: z.string().trim().min(1).max(500),
  secure_url: z.string().url(),
  resource_type: z.enum(["image", "raw", "video"]).default("image"),
  format: z.string().trim().max(30).nullable().optional(),
  filename: z.string().trim().max(500).nullable().optional(),
  mime_type: z.string().trim().max(200).nullable().optional(),
  size_bytes: z.number().int().nonnegative().nullable().optional()
});

function signUpload() {
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = process.env.CLOUDINARY_UPLOAD_FOLDER ?? "cems";
  const signature = cloudinary.utils.api_sign_request({ timestamp, folder }, process.env.CLOUDINARY_API_SECRET!);
  return { cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, timestamp, signature, folder };
}

async function saveAttachment(data: z.infer<typeof attachmentConfirmSchema>, userId: string) {
  const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    insert into public.attachments (project_id, entity_type, entity_id, public_id, secure_url, resource_type, format, filename, mime_type, size_bytes, uploaded_by)
    values (${data.project_id}::uuid, ${data.entity_type}, ${data.entity_id}::uuid,
      ${data.public_id}, ${data.secure_url}, ${data.resource_type}, ${data.format ?? null},
      ${data.filename ?? null}, ${data.mime_type ?? null}, ${data.size_bytes ?? null}, ${userId}::uuid)
    on conflict (provider, public_id) do update set secure_url = excluded.secure_url
    returning id, project_id, entity_type, entity_id, public_id, secure_url, resource_type, format, filename, mime_type, size_bytes, created_at
  `);
  return rows[0];
}

app.post("/projects/:projectId/attachments/sign", async (request, reply) => {
  const context = await projectContext(request, reply, "attachments.create");
  if (!context) return;
  if (!cloudinaryConfigured) return reply.code(503).send({ error: "Photo upload is not configured on this server" });
  return signUpload();
});

app.post("/projects/:projectId/attachments", async (request, reply) => {
  const context = await projectContext(request, reply, "attachments.create");
  if (!context) return;
  const parsed = attachmentConfirmSchema.safeParse({ ...(request.body as object), project_id: context.projectId });
  if (!parsed.success) return reply.code(400).send({ error: "Invalid attachment" });
  return reply.code(201).send(await saveAttachment(parsed.data, context.userId));
});

app.post("/attachments/sign", async (request, reply) => {
  const context = await companyContext(request, reply, "attachments.create");
  if (!context) return;
  const parsed = attachmentSignSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid attachment request" });
  if (!cloudinaryConfigured) return reply.code(503).send({ error: "Cloudinary is not configured" });
  return signUpload();
});

app.post("/attachments", async (request, reply) => {
  const context = await companyContext(request, reply, "attachments.create");
  if (!context) return;
  const parsed = attachmentConfirmSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid attachment" });
  return reply.code(201).send(await saveAttachment(parsed.data, context.userId));
});

app.get("/notifications", async (request, reply) => {
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  return db.$queryRaw(Prisma.sql`
    select id, type, entity_type, entity_id, title, message, read_at, email_sent_at, created_at
    from public.notifications where user_id = ${userId}::uuid order by created_at desc limit 50
  `);
});

app.post("/notifications/read-all", async (request, reply) => {
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  await db.$executeRaw(Prisma.sql`update public.notifications set read_at = now() where user_id = ${userId}::uuid and read_at is null`);
  return { status: "read" };
});

app.post("/notifications/create", async (request, reply) => {
  const serviceToken = request.headers["x-service-token"];
  const expected = process.env.INTERNAL_SERVICE_TOKEN ?? "";
  if (!expected || typeof serviceToken !== "string" || serviceToken.length !== expected.length || !timingSafeEqual(Buffer.from(serviceToken), Buffer.from(expected))) {
    return reply.code(403).send({ error: "Only services can create notifications" });
  }
  const parsed = z.object({
    user_id: z.uuid(),
    type: z.string().trim().min(1).max(100),
    entity_type: z.string().trim().max(100).nullable().optional(),
    entity_id: z.uuid().nullable().optional(),
    title: z.string().trim().min(1).max(300),
    message: z.string().trim().max(5000).nullable().optional(),
    send_email: z.boolean().optional(),
    email: z.object({ subject: z.string().trim().min(1).max(300), text: z.string().max(100_000), html: z.string().max(400_000) }).optional()
  }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid notification" });
  const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    insert into public.notifications (user_id, type, entity_type, entity_id, title, message)
    values (${parsed.data.user_id}::uuid, ${parsed.data.type}, ${parsed.data.entity_type ?? null}, ${parsed.data.entity_id ?? null}::uuid, ${parsed.data.title}, ${parsed.data.message ?? null})
    returning id, user_id, type, entity_type, entity_id, title, message, created_at
  `);
  const notification = rows[0];
  let email: "sent" | "failed" | "off" = "off";
  if (parsed.data.send_email && mailTransport) {
    const users = await db.$queryRaw<Array<{ email: string }>>(Prisma.sql`select email from public.users where id = ${parsed.data.user_id}::uuid and is_active = true`);
    if (users[0]) {
      try {
        await mailTransport.sendMail({
          from: process.env.SMTP_FROM ?? "CEMS <noreply@example.com>",
          to: users[0].email,
          subject: parsed.data.email?.subject ?? parsed.data.title,
          text: parsed.data.email?.text ?? parsed.data.message ?? parsed.data.title,
          html: parsed.data.email?.html ?? `<p>${escapeHtml(parsed.data.message ?? parsed.data.title).replaceAll("\n", "<br>")}</p>`
        });
        await db.$executeRaw(Prisma.sql`update public.notifications set email_sent_at = now() where id = ${notification.id}::uuid`);
        email = "sent";
      } catch (error) {
        request.log.error({ err: error, notification: notification.id }, "Notification email failed");
        email = "failed";
      }
    }
  }
  return reply.code(201).send({ ...notification, email });
});

app.post("/internal/send-email", async (request, reply) => {
  const serviceToken = request.headers["x-service-token"];
  const expected = process.env.INTERNAL_SERVICE_TOKEN ?? "";
  if (!expected || typeof serviceToken !== "string" || serviceToken.length !== expected.length || !timingSafeEqual(Buffer.from(serviceToken), Buffer.from(expected))) {
    return reply.code(403).send({ error: "Only services can send email" });
  }
  const parsed = z.object({
    to: z.array(z.string().trim().email()).min(1).max(10),
    cc: z.array(z.string().trim().email()).max(10).optional(),
    reply_to: z.string().trim().email().optional(),
    subject: z.string().trim().min(1).max(300),
    text: z.string().max(100_000),
    html: z.string().max(400_000),
    attachments: z.array(z.object({ filename: z.string().trim().min(1).max(200), content_base64: z.string().max(10_000_000), content_type: z.string().trim().max(100) })).max(5).optional()
  }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid email" });
  if (!mailTransport) return reply.code(503).send({ error: "Email is not set up on this system yet" });
  try {
    await mailTransport.sendMail({
      from: process.env.SMTP_FROM ?? "CEMS <noreply@example.com>",
      to: parsed.data.to, cc: parsed.data.cc, replyTo: parsed.data.reply_to,
      subject: parsed.data.subject, text: parsed.data.text, html: parsed.data.html,
      attachments: parsed.data.attachments?.map((file) => ({ filename: file.filename, content: Buffer.from(file.content_base64, "base64"), contentType: file.content_type }))
    });
  } catch (error) {
    request.log.error({ err: error }, "Email send failed");
    return reply.code(502).send({ error: "The mail server did not accept the email. Try again, or check the email settings." });
  }
  return { status: "sent" };
});

app.get("/notifications/email-status", async (request, reply) => {
  if (!request.user?.id) return reply.code(401).send({ error: "Missing user context" });
  return { configured: smtpConfigured };
});

app.post("/notifications/:id/read", async (request, reply) => {
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  const params = z.object({ id: z.uuid() }).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid notification" });
  await db.$executeRaw(Prisma.sql`update public.notifications set read_at = now() where id = ${params.data.id}::uuid and user_id = ${userId}::uuid`);
  return { status: "read" };
});

app.post("/admin/notifications/test-email", async (request, reply) => {
  const context = await companyContext(request, reply, "company_settings.admin");
  if (!context) return;
  if (!mailTransport) return reply.code(503).send({ error: "SMTP is not configured" });
  const parsed = z.object({ email: z.string().trim().email() }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid email address" });
  await mailTransport.sendMail({
    from: process.env.SMTP_FROM ?? "CEMS <noreply@example.com>",
    to: parsed.data.email,
    subject: "CEMS SMTP test",
    text: "CEMS SMTP notification delivery is configured correctly.",
    html: "<p>CEMS SMTP notification delivery is configured correctly.</p>"
  });
  return { status: "sent" };
});

await service.start();
