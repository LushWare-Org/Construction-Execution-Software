import { z } from "zod";
import { createService, Prisma, projectRoleSchema, registerEntityRoutes } from "@cems/shared";
import { registerTreeRoutes } from "./tree-routes.js";

const service = createService("projects", 4001);
const { app, db, projectContext } = service;

const projectSelect = { id: true, name: true, status: true, created_by: true, created_at: true, updated_at: true } as const;
const statusSchema = z.enum(["planning", "active", "on_hold", "completed", "cancelled"]);
const createProjectSchema = z.object({ name: z.string().trim().min(1).max(200), status: statusSchema.optional() });
const updateProjectSchema = createProjectSchema.partial().refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");
const projectSettingsSchema = z.object({
  name: z.string().trim().min(1).max(200),
  timezone: z.string().trim().min(1).max(100),
  currency: z.string().trim().min(3).max(12),
  notes: z.string().trim().max(2000).optional().default("")
});
const membershipIdSchema = z.object({ membershipId: z.uuid() });
const createMembershipSchema = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()), role: projectRoleSchema });
const updateMembershipSchema = z.object({ role: projectRoleSchema });
const projectSettingsSelect = { project_id: true, name: true, timezone: true, currency: true, notes: true, updated_by: true, created_at: true, updated_at: true } as const;
const membershipSelect = { id: true, project_id: true, user_id: true, role: true, role_id: true, created_at: true, user: { select: { email: true, full_name: true } } } as const;

const roleKeyForLegacyRole = (role: z.infer<typeof projectRoleSchema>) => role === "owner" || role === "manager"
  ? "project_manager"
  : role === "contributor" ? "site_engineer" : "viewer";

async function roleIdForLegacyRole(role: z.infer<typeof projectRoleSchema>) {
  const configured = await db.role.findUnique({ where: { key: roleKeyForLegacyRole(role) }, select: { id: true } });
  if (!configured) throw new Error(`Missing seeded role ${roleKeyForLegacyRole(role)}`);
  return configured.id;
}

app.get("/projects", async (request, reply) => {
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  return db.project.findMany({
    where: { memberships: { some: { user_id: userId } } },
    orderBy: { created_at: "desc" },
    select: projectSelect
  });
});

app.post("/projects", async (request, reply) => {
  const parsed = createProjectSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid project", details: z.flattenError(parsed.error) });
  const project = await db.project.create({ data: { ...parsed.data, created_by: request.user?.id ?? null }, select: projectSelect });
  return reply.code(201).send(project);
});

app.get("/projects/:projectId", async (request, reply) => {
  const context = await projectContext(request, reply, "projects.view");
  if (!context) return;
  return db.project.findUnique({ where: { id: context.projectId }, select: projectSelect });
});

app.patch("/projects/:projectId", async (request, reply) => {
  const context = await projectContext(request, reply, "projects.edit");
  if (!context) return;
  const parsed = updateProjectSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid project", details: z.flattenError(parsed.error) });
  return db.project.update({ where: { id: context.projectId }, data: parsed.data, select: projectSelect });
});

app.get("/projects/:projectId/settings", async (request, reply) => {
  const context = await projectContext(request, reply, "projects.view");
  if (!context) return;
  const settings = await db.projectSettings.findUnique({ where: { project_id: context.projectId }, select: projectSettingsSelect });
  return settings ?? { project_id: context.projectId, name: "", timezone: "UTC", currency: "USD", notes: "", updated_by: context.userId, created_at: null, updated_at: null };
});

app.put("/projects/:projectId/settings", async (request, reply) => {
  const context = await projectContext(request, reply, "projects.edit");
  if (!context) return;
  const parsed = projectSettingsSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid project settings", details: z.flattenError(parsed.error) });
  return db.projectSettings.upsert({
    where: { project_id: context.projectId },
    create: { ...parsed.data, project_id: context.projectId, updated_by: context.userId },
    update: { ...parsed.data, updated_by: context.userId },
    select: projectSettingsSelect
  });
});

app.get("/projects/:projectId/memberships", async (request, reply) => {
  const context = await projectContext(request, reply, "project_memberships.view");
  if (!context) return;
  return db.projectMembership.findMany({ where: { project_id: context.projectId }, orderBy: { created_at: "asc" }, select: membershipSelect });
});

app.post("/projects/:projectId/memberships", async (request, reply) => {
  const context = await projectContext(request, reply, "project_memberships.create");
  if (!context) return;
  const parsed = createMembershipSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid membership", details: z.flattenError(parsed.error) });
  const member = await db.user.findUnique({ where: { email: parsed.data.email }, select: { id: true } });
  if (!member) return reply.code(404).send({ error: "User not found" });
  try {
    const membership = await db.projectMembership.create({
      data: { project_id: context.projectId, user_id: member.id, role: parsed.data.role, role_id: await roleIdForLegacyRole(parsed.data.role) },
      select: membershipSelect
    });
    return reply.code(201).send(membership);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return reply.code(409).send({ error: "User is already a project member" });
    throw error;
  }
});

async function lastOwnerCheck(projectId: string, membershipId: string, nextRole: string | null) {
  const existing = await db.projectMembership.findFirst({ where: { id: membershipId, project_id: projectId }, select: { role: true } });
  if (!existing) return { status: 404, error: "Project member not found" } as const;
  if (existing.role === "owner" && nextRole !== "owner") {
    const owners = await db.projectMembership.count({ where: { project_id: projectId, role: "owner" } });
    if (owners <= 1) return { status: 409, error: "A project must retain at least one owner" } as const;
  }
  return null;
}

app.patch("/projects/:projectId/memberships/:membershipId", async (request, reply) => {
  const context = await projectContext(request, reply, "project_memberships.edit");
  if (!context) return;
  const params = membershipIdSchema.safeParse(request.params);
  const parsed = updateMembershipSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid membership" });
  const problem = await lastOwnerCheck(context.projectId, params.data.membershipId, parsed.data.role);
  if (problem) return reply.code(problem.status).send({ error: problem.error });
  return db.projectMembership.update({
    where: { id: params.data.membershipId },
    data: { role: parsed.data.role, role_id: await roleIdForLegacyRole(parsed.data.role) },
    select: membershipSelect
  });
});

app.delete("/projects/:projectId/memberships/:membershipId", async (request, reply) => {
  const context = await projectContext(request, reply, "project_memberships.delete");
  if (!context) return;
  const params = membershipIdSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid membership" });
  const problem = await lastOwnerCheck(context.projectId, params.data.membershipId, null);
  if (problem) return reply.code(problem.status).send({ error: problem.error });
  await db.projectMembership.delete({ where: { id: params.data.membershipId } });
  return reply.code(204).send();
});

registerEntityRoutes(service, "projects");
registerTreeRoutes(service);

await service.start();
