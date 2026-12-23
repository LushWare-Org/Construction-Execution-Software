import { z } from "zod";
import type { FastifyReply } from "fastify";
import { Prisma, type Service } from "@cems/shared";

const resourceParamsSchema = z.object({ resource: z.enum([
  "units", "cost-codes", "trades", "workers", "crews", "equipment", "suppliers", "subcontractors", "materials"
]) });
const resourceIdParamsSchema = resourceParamsSchema.extend({ id: z.uuid() });
const nullableText = z.string().trim().max(200).nullable().optional();
const activeSchema = z.boolean().optional();

const schemas = {
  units: z.object({ code: z.string().trim().regex(/^[A-Za-z0-9_.-]+$/).max(100), name: z.string().trim().min(1).max(200), active: activeSchema }),
  "cost-codes": z.object({ parent_id: z.uuid().nullable().optional(), name: z.string().trim().min(1).max(200), default_category: nullableText }),
  trades: z.object({ name: z.string().trim().min(1).max(200), active: activeSchema }),
  workers: z.object({ name: z.string().trim().min(1).max(200), trade_id: z.uuid().nullable().optional(), employment_type: z.enum(["Employee", "Contractor", "Casual"]), active: activeSchema }),
  crews: z.object({ name: z.string().trim().min(1).max(200), trade_id: z.uuid().nullable().optional(), supervisor_user_id: z.uuid().nullable().optional(), active: activeSchema }),
  equipment: z.object({ name: z.string().trim().min(1).max(200), class: z.string().trim().min(1).max(100), ownership: z.enum(["Own", "Rented", "Leased"]), supplier_id: z.uuid().nullable().optional(), active: activeSchema }),
  suppliers: z.object({ name: z.string().trim().min(1).max(200), category: z.string().trim().min(1).max(100), contact_name: nullableText, phone: nullableText, email: z.string().trim().email().nullable().optional(), active: activeSchema }),
  subcontractors: z.object({ name: z.string().trim().min(1).max(200), trade_id: z.uuid().nullable().optional(), active: activeSchema }),
  materials: z.object({ name: z.string().trim().min(1).max(200), unit_id: z.uuid().nullable().optional(), stocked: z.boolean().optional(), lead_time_days: z.number().int().min(0).max(365).optional(), category: z.string().trim().min(1).max(100), active: activeSchema })
} as const;

type ResourceKey = keyof typeof schemas;

const generatedCode: Partial<Record<ResourceKey, string>> = {
  trades: "code", workers: "employee_no", crews: "code", equipment: "asset_tag", suppliers: "code", subcontractors: "code", materials: "code"
};

const models: Record<ResourceKey, string> = {
  units: "unit",
  "cost-codes": "costCode",
  trades: "trade",
  workers: "companyWorker",
  crews: "companyCrew",
  equipment: "companyEquipment",
  suppliers: "companySupplier",
  subcontractors: "subcontractor",
  materials: "material"
};

const orderBy: Record<ResourceKey, object> = {
  units: { code: "asc" },
  "cost-codes": { code: "asc" },
  trades: { code: "asc" },
  workers: { employee_no: "asc" },
  crews: { code: "asc" },
  equipment: { asset_tag: "asc" },
  suppliers: { code: "asc" },
  subcontractors: { code: "asc" },
  materials: { code: "asc" }
};

interface ResourceDelegate {
  findMany(args: object): Promise<Record<string, unknown>[]>
  findUnique(args: object): Promise<Record<string, unknown> | null>
  create(args: object): Promise<Record<string, unknown>>
  update(args: object): Promise<Record<string, unknown>>
  delete(args: object): Promise<Record<string, unknown>>
}

function delegateOf(service: Service, resource: ResourceKey): ResourceDelegate {
  return (service.db as unknown as Record<string, ResourceDelegate>)[models[resource]];
}

function schemaFor(resource: ResourceKey) {
  return schemas[resource];
}

function parsedBody(resource: ResourceKey, body: unknown, patch: boolean) {
  const schema = schemaFor(resource) as z.ZodObject<z.ZodRawShape>;
  const candidate = patch
    ? schema.partial().refine((value) => Object.keys(value).length > 0, "Provide at least one field to update")
    : schema;
  return candidate.safeParse(body);
}

function errorResponse(error: unknown, reply: FastifyReply) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return reply.code(409).send({ error: "A resource with this unique value already exists" });
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") return reply.code(409).send({ error: "Resource is linked to other records" });
  throw error;
}

const crewMembersSchema = z.object({ worker_ids: z.array(z.uuid()).max(500) });
const supplierLinksSchema = z.object({ suppliers: z.array(z.object({
  supplier_id: z.uuid(),
  lead_time_days: z.number().int().min(0).max(365),
  rate: z.number().nonnegative().nullable().optional(),
  preferred: z.boolean()
})).max(50) })
  .refine((value) => new Set(value.suppliers.map((link) => link.supplier_id)).size === value.suppliers.length, "Each supplier can only be listed once")
  .refine((value) => value.suppliers.filter((link) => link.preferred).length <= 1, "Only one supplier can be the usual one");

export function registerCompanyRoutes(service: Service) {
  const { app, db, companyContext } = service;

  async function canReadCompanyLists(userId: string) {
    const allowed = await db.$queryRaw<Array<{ ok: boolean }>>(Prisma.sql`
      select exists (
        select 1 from public.user_roles ur join public.role_permissions rp on rp.role_id = ur.role_id
        where ur.user_id = ${userId}::uuid and rp.permission = 'company_resources.view'
      ) or exists (
        select 1 from public.project_memberships pm where pm.user_id = ${userId}::uuid
      ) as ok
    `);
    return Boolean(allowed[0]?.ok);
  }

  app.get("/company/crew-members", async (request, reply) => {
    const userId = request.user?.id;
    if (!userId) return reply.code(401).send({ error: "Missing user context" });
    if (!await canReadCompanyLists(userId)) return reply.code(403).send({ error: "Insufficient company permissions" });
    return db.$queryRaw(Prisma.sql`select crew_id, worker_id, role from public.crew_members order by crew_id`);
  });

  app.put("/company/crews/:id/members", async (request, reply) => {
    const context = await companyContext(request, reply, "company_resources.edit");
    if (!context) return;
    const params = z.object({ id: z.uuid() }).safeParse(request.params);
    const parsed = crewMembersSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid crew members" });
    const crew = await db.companyCrew.findUnique({ where: { id: params.data.id }, select: { id: true } });
    if (!crew) return reply.code(404).send({ error: "Crew not found" });
    const workerIds = [...new Set(parsed.data.worker_ids)];
    const found = await db.companyWorker.count({ where: { id: { in: workerIds } } });
    if (found !== workerIds.length) return reply.code(400).send({ error: "One or more workers were not found" });
    await db.$transaction([
      db.crewMember.deleteMany({ where: { crew_id: params.data.id, worker_id: { notIn: workerIds } } }),
      db.crewMember.createMany({ data: workerIds.map((worker_id) => ({ crew_id: params.data.id, worker_id })), skipDuplicates: true })
    ]);
    return db.$queryRaw(Prisma.sql`select crew_id, worker_id, role from public.crew_members where crew_id = ${params.data.id}::uuid`);
  });

  app.get("/company/people", async (request, reply) => {
    const userId = request.user?.id;
    if (!userId) return reply.code(401).send({ error: "Missing user context" });
    if (!await canReadCompanyLists(userId)) return reply.code(403).send({ error: "Insufficient company permissions" });
    return db.$queryRaw(Prisma.sql`
      select worker.id as worker_id, worker.user_id, login.email, login.is_active as login_active,
        coalesce((
          select json_agg(json_build_object('project_id', project.id, 'project_name', project.name, 'job', role.name) order by project.name)
          from public.projects project
          left join public.project_memberships membership on membership.project_id = project.id and membership.user_id = worker.user_id
          left join public.roles role on role.id = membership.role_id
          where membership.id is not null or exists (
            select 1 from public.project_resource_assignments assignment
            where assignment.project_id = project.id and assignment.resource_type = 'worker' and assignment.resource_id = worker.id and assignment.active
          )
        ), '[]'::json) as projects
      from public.company_workers worker
      left join public.users login on login.id = worker.user_id
    `);
  });

  app.get("/company/supplier-materials", async (request, reply) => {
    const userId = request.user?.id;
    if (!userId) return reply.code(401).send({ error: "Missing user context" });
    if (!await canReadCompanyLists(userId)) return reply.code(403).send({ error: "Insufficient company permissions" });
    return db.$queryRaw(Prisma.sql`
      select link.supplier_id, link.material_id, link.lead_time_days, link.rate::float8 as rate, link.preferred, supplier.name as supplier_name
      from public.supplier_materials link
      join public.company_suppliers supplier on supplier.id = link.supplier_id
      order by link.material_id, link.preferred desc, link.lead_time_days
    `);
  });

  app.put("/company/materials/:id/suppliers", async (request, reply) => {
    const context = await companyContext(request, reply, "company_resources.edit");
    if (!context) return;
    const params = z.object({ id: z.uuid() }).safeParse(request.params);
    const parsed = supplierLinksSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: parsed.success ? "Invalid material" : parsed.error.issues[0]?.message ?? "Invalid suppliers" });
    const material = await db.material.findUnique({ where: { id: params.data.id }, select: { id: true } });
    if (!material) return reply.code(404).send({ error: "Material not found" });
    const links = parsed.data.suppliers;
    const found = await db.companySupplier.count({ where: { id: { in: links.map((link) => link.supplier_id) } } });
    if (found !== links.length) return reply.code(400).send({ error: "One or more suppliers were not found" });
    await db.$transaction([
      db.$executeRaw(Prisma.sql`delete from public.supplier_materials where material_id = ${params.data.id}::uuid`),
      ...links.map((link) => db.$executeRaw(Prisma.sql`
        insert into public.supplier_materials (supplier_id, material_id, lead_time_days, rate, preferred)
        values (${link.supplier_id}::uuid, ${params.data.id}::uuid, ${link.lead_time_days}, ${link.rate ?? null}, ${link.preferred})
      `))
    ]);
    return db.$queryRaw(Prisma.sql`
      select link.supplier_id, link.material_id, link.lead_time_days, link.rate::float8 as rate, link.preferred, supplier.name as supplier_name
      from public.supplier_materials link join public.company_suppliers supplier on supplier.id = link.supplier_id
      where link.material_id = ${params.data.id}::uuid order by link.preferred desc, link.lead_time_days
    `);
  });

  app.get("/company/:resource", async (request, reply) => {
    const userId = request.user?.id;
    if (!userId) return reply.code(401).send({ error: "Missing user context" });
    if (!await canReadCompanyLists(userId)) return reply.code(403).send({ error: "Insufficient company permissions" });
    const params = resourceParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "Resource not found" });
    if (params.data.resource === "cost-codes") {
      return db.$queryRaw(Prisma.sql`
        select id, parent_id, code, name, default_category, path::text as path, created_at, updated_at
        from public.cost_codes order by path
      `);
    }
    const rows = await delegateOf(service, params.data.resource).findMany({ orderBy: orderBy[params.data.resource] });
    if (params.data.resource !== "workers") return rows;
    const teams = await db.$queryRaw<Array<{ worker_id: string; teams: string; crews: unknown }>>(Prisma.sql`
      select member.worker_id::text as worker_id, string_agg(crew.name, ', ' order by crew.name) as teams,
        json_agg(json_build_object('code', crew.code, 'name', crew.name, 'trade', trade.name, 'role', member.role) order by crew.name) as crews
      from public.crew_members member join public.company_crews crew on crew.id = member.crew_id and crew.active
      left join public.trades trade on trade.id = crew.trade_id
      group by member.worker_id`);
    const byWorker = new Map(teams.map((row) => [row.worker_id, row]));
    return rows.map((row) => ({ ...row, teams: byWorker.get(String(row.id))?.teams ?? null, crews: byWorker.get(String(row.id))?.crews ?? [] }));
  });

  app.post("/company/:resource", async (request, reply) => {
    const context = await companyContext(request, reply, "company_resources.create");
    if (!context) return;
    const params = resourceParamsSchema.safeParse(request.params);
    const parsed = params.success ? parsedBody(params.data.resource, request.body, false) : null;
    if (!params.success || !parsed?.success) return reply.code(400).send({ error: "Invalid resource" });
    try {
      if (params.data.resource === "cost-codes") {
        const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
          insert into public.cost_codes (parent_id, code, name, default_category)
          values (${parsed.data.parent_id ?? null}::uuid, '', ${parsed.data.name}, ${parsed.data.default_category ?? null})
          returning id, parent_id, code, name, default_category, path::text as path, created_at, updated_at
        `);
        return reply.code(201).send(rows[0]);
      }
      const codeField = generatedCode[params.data.resource];
      return reply.code(201).send(await delegateOf(service, params.data.resource).create({ data: codeField ? { ...parsed.data, [codeField]: "" } : parsed.data }));
    } catch (error) {
      return errorResponse(error, reply);
    }
  });

  app.patch("/company/:resource/:id", async (request, reply) => {
    const context = await companyContext(request, reply, "company_resources.edit");
    if (!context) return;
    const params = resourceIdParamsSchema.safeParse(request.params);
    const parsed = params.success ? parsedBody(params.data.resource, request.body, true) : null;
    if (!params.success || !parsed?.success) return reply.code(400).send({ error: "Invalid resource" });
    try {
      if (params.data.resource === "cost-codes") {
        await db.costCode.update({ where: { id: params.data.id }, data: parsed.data });
        const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
          select id, parent_id, code, name, default_category, path::text as path, created_at, updated_at
          from public.cost_codes where id = ${params.data.id}::uuid
        `);
        if (!rows[0]) return reply.code(404).send({ error: "Resource not found" });
        return rows[0];
      }
      const delegate = delegateOf(service, params.data.resource);
      const existing = await delegate.findUnique({ where: { id: params.data.id }, select: { id: true } });
      if (!existing) return reply.code(404).send({ error: "Resource not found" });
      return delegate.update({ where: { id: params.data.id }, data: parsed.data });
    } catch (error) {
      return errorResponse(error, reply);
    }
  });

  app.delete("/company/:resource/:id", async (request, reply) => {
    const context = await companyContext(request, reply, "company_resources.delete");
    if (!context) return;
    const params = resourceIdParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid resource" });
    try {
      const delegate = delegateOf(service, params.data.resource);
      const existing = await delegate.findUnique({ where: { id: params.data.id }, select: { id: true } });
      if (!existing) return reply.code(404).send({ error: "Resource not found" });
      await delegate.delete({ where: { id: params.data.id } });
      return reply.code(204).send();
    } catch (error) {
      return errorResponse(error, reply);
    }
  });
}
