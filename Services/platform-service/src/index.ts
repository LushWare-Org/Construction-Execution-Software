import { z } from "zod";
import { createService } from "@cems/shared";

const service = createService("platform", 4006);
const { app, db, companyContext } = service;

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

await service.start();
