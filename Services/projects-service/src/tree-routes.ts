import { z } from "zod";
import { Prisma, type Service } from "@cems/shared";

const projectParamsSchema = z.object({ projectId: z.uuid() });
const idParamsSchema = z.object({ projectId: z.uuid(), id: z.uuid() });
const optionalDate = z.iso.date().nullable().optional();

const locationSchema = z.object({
  parent_id: z.uuid().nullable().optional(),
  code: z.string().trim().regex(/^[A-Za-z0-9_-]+$/).max(100),
  name: z.string().trim().min(1).max(200),
  type: z.enum(["site", "building", "level", "zone"])
});
const locationPatchSchema = locationSchema.partial().refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");

const wbsBaseSchema = z.object({
  parent_id: z.uuid().nullable().optional(),
  location_id: z.uuid().nullable().optional(),
  responsible_user_id: z.uuid().nullable().optional(),
  code: z.string().trim().regex(/^[A-Za-z0-9_-]+$/).max(100),
  name: z.string().trim().min(1).max(200),
  type: z.enum(["phase", "area", "package"]),
  planned_start: optionalDate,
  planned_finish: optionalDate,
  status: z.enum(["Not started", "In progress", "Complete", "On hold"]).optional()
});
const wbsSchema = wbsBaseSchema.refine((value) => !value.planned_start || !value.planned_finish || value.planned_finish >= value.planned_start, "Finish date must be on or after start date");
const wbsPatchSchema = wbsBaseSchema.partial()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one field to update")
  .refine((value) => !value.planned_start || !value.planned_finish || value.planned_finish >= value.planned_start, "Finish date must be on or after start date");

const assignmentSchema = z.object({
  resource_type: z.enum(["worker", "crew", "equipment", "supplier", "subcontractor", "material"]),
  resource_id: z.uuid(),
  from_date: optionalDate,
  to_date: optionalDate,
  active: z.boolean().optional()
}).refine((value) => !value.from_date || !value.to_date || value.to_date >= value.from_date, "To date must be on or after from date");

function dateValue(value: string | null | undefined) {
  return value ? new Date(`${value}T00:00:00.000Z`) : value;
}

async function resourceExists(service: Service, type: z.infer<typeof assignmentSchema>["resource_type"], id: string) {
  const { db } = service;
  switch (type) {
    case "worker": return Boolean(await db.companyWorker.findUnique({ where: { id }, select: { id: true } }));
    case "crew": return Boolean(await db.companyCrew.findUnique({ where: { id }, select: { id: true } }));
    case "equipment": return Boolean(await db.companyEquipment.findUnique({ where: { id }, select: { id: true } }));
    case "supplier": return Boolean(await db.companySupplier.findUnique({ where: { id }, select: { id: true } }));
    case "subcontractor": return Boolean(await db.subcontractor.findUnique({ where: { id }, select: { id: true } }));
    case "material": return Boolean(await db.material.findUnique({ where: { id }, select: { id: true } }));
  }
}

export function registerTreeRoutes(service: Service) {
  const { app, db, projectContext } = service;

  app.get("/projects/:projectId/locations", async (request, reply) => {
    const context = await projectContext(request, reply, "locations.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select id, project_id, parent_id, code, name, type, path::text as path, created_at, updated_at
      from public.locations where project_id = ${context.projectId}::uuid order by path
    `);
  });

  app.post("/projects/:projectId/locations", async (request, reply) => {
    const context = await projectContext(request, reply, "locations.create");
    if (!context) return;
    const parsed = locationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid location", details: z.flattenError(parsed.error) });
    const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      insert into public.locations (project_id, parent_id, code, name, type)
      values (${context.projectId}::uuid, ${parsed.data.parent_id ?? null}::uuid, ${parsed.data.code}, ${parsed.data.name}, ${parsed.data.type})
      returning id, project_id, parent_id, code, name, type, path::text as path, created_at, updated_at
    `);
    return reply.code(201).send(rows[0]);
  });

  app.patch("/projects/:projectId/locations/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "locations.edit");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    const parsed = locationPatchSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid location" });
    const existing = await db.location.findFirst({ where: { id: params.data.id, project_id: context.projectId }, select: { id: true } });
    if (!existing) return reply.code(404).send({ error: "Location not found" });
    await db.location.update({ where: { id: params.data.id }, data: parsed.data });
    const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      select id, project_id, parent_id, code, name, type, path::text as path, created_at, updated_at
      from public.locations where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
    `);
    return rows[0];
  });

  app.delete("/projects/:projectId/locations/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "locations.delete");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid location" });
    const existing = await db.location.findFirst({ where: { id: params.data.id, project_id: context.projectId }, select: { id: true } });
    if (!existing) return reply.code(404).send({ error: "Location not found" });
    await db.location.delete({ where: { id: params.data.id } });
    return reply.code(204).send();
  });

  app.get("/projects/:projectId/wbs", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.view");
    if (!context) return;
    return db.$queryRaw(Prisma.sql`
      select id, project_id, parent_id, location_id, responsible_user_id, code, name, type,
        path::text as path, planned_start, planned_finish, status, created_at, updated_at
      from public.wbs_nodes where project_id = ${context.projectId}::uuid order by path
    `);
  });

  app.post("/projects/:projectId/wbs", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.create");
    if (!context) return;
    const parsed = wbsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid WBS node", details: z.flattenError(parsed.error) });
    const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      insert into public.wbs_nodes (project_id, parent_id, location_id, responsible_user_id, code, name, type, planned_start, planned_finish, status)
      values (${context.projectId}::uuid, ${parsed.data.parent_id ?? null}::uuid, ${parsed.data.location_id ?? null}::uuid,
        ${parsed.data.responsible_user_id ?? null}::uuid, ${parsed.data.code}, ${parsed.data.name}, ${parsed.data.type},
        ${dateValue(parsed.data.planned_start)}::date, ${dateValue(parsed.data.planned_finish)}::date, ${parsed.data.status ?? "Not started"})
      returning id, project_id, parent_id, location_id, responsible_user_id, code, name, type,
        path::text as path, planned_start, planned_finish, status, created_at, updated_at
    `);
    return reply.code(201).send(rows[0]);
  });

  app.patch("/projects/:projectId/wbs/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.edit");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    const parsed = wbsPatchSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid WBS node" });
    const existing = await db.wbsNode.findFirst({ where: { id: params.data.id, project_id: context.projectId }, select: { id: true } });
    if (!existing) return reply.code(404).send({ error: "WBS node not found" });
    const data = { ...parsed.data, planned_start: dateValue(parsed.data.planned_start), planned_finish: dateValue(parsed.data.planned_finish) };
    await db.wbsNode.update({ where: { id: params.data.id }, data });
    const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      select id, project_id, parent_id, location_id, responsible_user_id, code, name, type,
        path::text as path, planned_start, planned_finish, status, created_at, updated_at
      from public.wbs_nodes where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid
    `);
    return rows[0];
  });

  app.delete("/projects/:projectId/wbs/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "wbs_nodes.delete");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid WBS node" });
    const existing = await db.wbsNode.findFirst({ where: { id: params.data.id, project_id: context.projectId }, select: { id: true } });
    if (!existing) return reply.code(404).send({ error: "WBS node not found" });
    await db.wbsNode.delete({ where: { id: params.data.id } });
    return reply.code(204).send();
  });

  app.get("/projects/:projectId/assignments", async (request, reply) => {
    const context = await projectContext(request, reply, "project_assignments.view");
    if (!context) return;
    return db.projectResourceAssignment.findMany({ where: { project_id: context.projectId }, orderBy: [{ resource_type: "asc" }, { created_at: "asc" }] });
  });

  app.post("/projects/:projectId/assignments", async (request, reply) => {
    const context = await projectContext(request, reply, "project_assignments.create");
    if (!context) return;
    const parsed = assignmentSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid assignment", details: z.flattenError(parsed.error) });
    if (!await resourceExists(service, parsed.data.resource_type, parsed.data.resource_id)) {
      return reply.code(400).send({ error: "Resource not found" });
    }
    try {
      const assignment = await db.projectResourceAssignment.create({
        data: {
          project_id: context.projectId,
          resource_type: parsed.data.resource_type,
          resource_id: parsed.data.resource_id,
          from_date: dateValue(parsed.data.from_date),
          to_date: dateValue(parsed.data.to_date),
          active: parsed.data.active ?? true
        }
      });
      return reply.code(201).send(assignment);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return reply.code(409).send({ error: "Resource is already assigned to this project" });
      }
      throw error;
    }
  });

  app.delete("/projects/:projectId/assignments/:id", async (request, reply) => {
    const context = await projectContext(request, reply, "project_assignments.delete");
    if (!context) return;
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid assignment" });
    const existing = await db.projectResourceAssignment.findFirst({ where: { id: params.data.id, project_id: context.projectId }, select: { id: true } });
    if (!existing) return reply.code(404).send({ error: "Assignment not found" });
    await db.projectResourceAssignment.delete({ where: { id: params.data.id } });
    return reply.code(204).send();
  });
}
