import { z } from "zod";
import { createService, effectivePermissions, Prisma, projectRoleSchema, registerEntityRoutes } from "@cems/shared";
import { registerTreeRoutes } from "./tree-routes.js";
import { registerActivityRoutes } from "./activity-routes.js";
import { registerScheduleRoutes } from "./schedule-routes.js";
import { registerSequenceRoutes } from "./sequence-routes.js";
import { registerBaselineRoutes } from "./baseline-routes.js";
import { registerMoveRoutes } from "./move-routes.js";

const service = createService("projects", 4001);
const { app, db, projectContext } = service;

const projectSelect = { id: true, name: true, code: true, status: true, created_by: true, created_at: true, updated_at: true } as const;
const statusSchema = z.enum(["planning", "active", "on_hold", "completed", "cancelled"]);
const createProjectSchema = z.object({ name: z.string().trim().min(1).max(200), status: statusSchema.optional() });
const updateProjectSchema = createProjectSchema.partial().refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");
const projectSettingsSchema = z.object({
  name: z.string().trim().min(1).max(200),
  timezone: z.string().trim().min(1).max(100),
  currency: z.string().trim().min(3).max(12),
  notes: z.string().trim().max(2000).optional().default(""),
  wbs_max_depth: z.number().int().min(1).max(10).optional(),
  work_days: z.array(z.number().int().min(1).max(7)).min(1).max(7).transform((days) => [...new Set(days)].sort()).optional(),
  progress_method: z.enum(["duration", "budget", "manual"]).optional(),
  material_buffer_days: z.number().int().min(0).max(60).optional(),
  approval_days: z.number().int().min(0).max(30).optional(),
  quote_days: z.number().int().min(0).max(30).optional(),
  escalate_pm_days: z.number().int().min(1).max(30).optional(),
  escalate_director_days: z.number().int().min(1).max(60).optional(),
  procurement_owner_id: z.uuid().nullable().optional(),
  auto_draft_requisitions: z.boolean().optional(),
  receipt_tolerance_pct: z.number().int().min(0).max(50).optional(),
  po_approval_limit: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
  delivery_address: z.string().trim().max(500).optional(),
  delivery_hours: z.string().trim().max(200).optional(),
  site_contact_name: z.string().trim().max(200).optional(),
  site_contact_phone: z.string().trim().max(50).optional()
}).refine((value) => value.escalate_pm_days === undefined || value.escalate_director_days === undefined || value.escalate_director_days > value.escalate_pm_days,
  { message: "Tell the director later than the project manager", path: ["escalate_director_days"] });
const membershipIdSchema = z.object({ membershipId: z.uuid() });
const roleKeySchema = z.string().trim().min(1).max(100);
const createMembershipSchema = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()).optional(), user_id: z.uuid().optional(), role: projectRoleSchema.optional(), role_key: roleKeySchema.optional() })
  .refine((value) => value.role || value.role_key, "Choose a role")
  .refine((value) => value.email || value.user_id, "Choose a person");
const updateMembershipSchema = z.object({ role: projectRoleSchema.optional(), role_key: roleKeySchema.optional() })
  .refine((value) => value.role || value.role_key, "Choose a role");
const projectSettingsSelect = { project_id: true, name: true, timezone: true, currency: true, notes: true, wbs_max_depth: true, work_days: true, progress_method: true, material_buffer_days: true, approval_days: true, quote_days: true, escalate_pm_days: true, escalate_director_days: true, procurement_owner_id: true, auto_draft_requisitions: true, receipt_tolerance_pct: true, po_approval_limit: true, delivery_address: true, delivery_hours: true, site_contact_name: true, site_contact_phone: true, updated_by: true, created_at: true, updated_at: true } as const;
const membershipSelect = { id: true, project_id: true, user_id: true, role: true, role_id: true, created_at: true, user: { select: { email: true, full_name: true } }, role_ref: { select: { key: true, name: true } } } as const;
type ProjectRole = z.infer<typeof projectRoleSchema>;

const roleKeyForLegacyRole = (role: ProjectRole) => role === "owner" || role === "manager"
  ? "project_manager"
  : role === "contributor" ? "site_engineer" : "viewer";
const legacyRoleForKey = (key: string): ProjectRole => key === "project_manager" ? "manager" : key === "viewer" ? "viewer" : "contributor";

async function resolveRole(input: { role?: ProjectRole; role_key?: string }, currentRole?: string) {
  const key = input.role_key ?? roleKeyForLegacyRole(input.role!);
  const configured = await db.role.findFirst({ where: { key, scope: "project" }, select: { id: true } });
  if (!configured) return null;
  const legacy = input.role ?? (key === "project_manager" && currentRole === "owner" ? "owner" : legacyRoleForKey(key));
  return { role: legacy, role_id: configured.id };
}

function serializeMembership(membership: Prisma.ProjectMembershipGetPayload<{ select: typeof membershipSelect }>) {
  const { role_ref, ...rest } = membership;
  return { ...rest, role_key: role_ref?.key ?? null, role_name: role_ref?.name ?? null };
}

app.get("/projects", async (request, reply) => {
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  const admin = await service.isCompanyAdmin(userId);
  return db.project.findMany({
    where: admin ? {} : { memberships: { some: { user_id: userId } } },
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
  return settings ?? { project_id: context.projectId, name: "", timezone: "UTC", currency: "USD", notes: "", wbs_max_depth: 5, work_days: [1, 2, 3, 4, 5, 6], progress_method: "duration", material_buffer_days: 3, approval_days: 2, quote_days: 3, escalate_pm_days: 2, escalate_director_days: 5, procurement_owner_id: null, auto_draft_requisitions: true, receipt_tolerance_pct: 0, po_approval_limit: null, delivery_address: "", delivery_hours: "", site_contact_name: "", site_contact_phone: "", updated_by: context.userId, created_at: null, updated_at: null };
});

app.put("/projects/:projectId/settings", async (request, reply) => {
  const context = await projectContext(request, reply, "projects.edit");
  if (!context) return;
  const parsed = projectSettingsSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues.find((issue) => issue.code === "custom")?.message ?? "Invalid project settings", details: z.flattenError(parsed.error) });
  if (parsed.data.procurement_owner_id) {
    const member = await db.projectMembership.findUnique({ where: { project_id_user_id: { project_id: context.projectId, user_id: parsed.data.procurement_owner_id } }, select: { id: true } });
    if (!member) return reply.code(400).send({ error: "The default buyer must be on this project" });
  }
  if (parsed.data.po_approval_limit !== undefined && !context.companyAdmin) {
    const current = await db.projectSettings.findUnique({ where: { project_id: context.projectId }, select: { po_approval_limit: true } });
    if ((current?.po_approval_limit ?? null) !== parsed.data.po_approval_limit) return reply.code(403).send({ error: "Only a company admin can change the purchase order approval limit" });
  }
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
  const rows = await db.projectMembership.findMany({ where: { project_id: context.projectId }, orderBy: { created_at: "asc" }, select: membershipSelect });
  return rows.map(serializeMembership);
});

app.get("/projects/:projectId/people", async (request, reply) => {
  const context = await projectContext(request, reply, "project_memberships.create");
  if (!context) return;
  const users = await db.user.findMany({
    where: { is_active: true, memberships: { none: { project_id: context.projectId } } },
    orderBy: [{ full_name: "asc" }, { email: "asc" }],
    select: { id: true, email: true, full_name: true }
  });
  return users;
});

app.get("/projects/:projectId/roles", async (request, reply) => {
  const context = await projectContext(request, reply, "projects.view");
  if (!context) return;
  return db.role.findMany({ where: { scope: "project" }, orderBy: { name: "asc" }, select: { id: true, key: true, name: true } });
});

app.get("/projects/:projectId/access", async (request, reply) => {
  const context = await projectContext(request, reply, "read");
  if (!context) return;
  const [role, companyRoles] = await Promise.all([
    context.roleId ? db.role.findUnique({ where: { id: context.roleId }, select: { key: true, name: true } }) : null,
    db.userRole.findMany({ where: { user_id: context.userId }, select: { role: { select: { permissions: { select: { permission: true } } } } } })
  ]);
  const companyPermissions = companyRoles.flatMap(({ role: companyRole }) => companyRole.permissions.map(({ permission }) => permission));
  return {
    role: context.role,
    role_key: context.companyAdmin ? "company_admin" : role?.key ?? null,
    role_name: context.companyAdmin ? "Company admin" : role?.name ?? null,
    permissions: effectivePermissions([...context.permissions, ...companyPermissions], context.role, context.roleId === null)
  };
});

app.post("/projects/:projectId/memberships", async (request, reply) => {
  const context = await projectContext(request, reply, "project_memberships.create");
  if (!context) return;
  const parsed = createMembershipSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid membership", details: z.flattenError(parsed.error) });
  const member = await db.user.findFirst({ where: parsed.data.user_id ? { id: parsed.data.user_id } : { email: parsed.data.email }, select: { id: true, is_active: true } });
  if (!member) return reply.code(404).send({ error: "No login with this email. Ask your company admin to create it in Users." });
  if (!member.is_active) return reply.code(400).send({ error: "This login is deactivated" });
  const resolved = await resolveRole(parsed.data);
  if (!resolved) return reply.code(400).send({ error: "Unknown project role" });
  try {
    const membership = await db.projectMembership.create({
      data: { project_id: context.projectId, user_id: member.id, ...resolved },
      select: membershipSelect
    });
    await db.$executeRaw(Prisma.sql`
      insert into public.project_resource_assignments (project_id, resource_type, resource_id)
      select ${context.projectId}::uuid, 'worker', worker.id from public.company_workers worker where worker.user_id = ${member.id}::uuid
      on conflict (project_id, resource_type, resource_id) do update set active = true`);
    return reply.code(201).send(serializeMembership(membership));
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
  const current = await db.projectMembership.findFirst({ where: { id: params.data.membershipId, project_id: context.projectId }, select: { role: true, user_id: true } });
  if (!current) return reply.code(404).send({ error: "Project member not found" });
  if (current.user_id === context.userId) return reply.code(403).send({ error: "You cannot change your own project role. Ask another manager or a company admin." });
  const resolved = await resolveRole(parsed.data, current.role);
  if (!resolved) return reply.code(400).send({ error: "Unknown project role" });
  const problem = await lastOwnerCheck(context.projectId, params.data.membershipId, resolved.role);
  if (problem) return reply.code(problem.status).send({ error: problem.error });
  const membership = await db.projectMembership.update({
    where: { id: params.data.membershipId },
    data: resolved,
    select: membershipSelect
  });
  return serializeMembership(membership);
});

app.delete("/projects/:projectId/memberships/:membershipId", async (request, reply) => {
  const context = await projectContext(request, reply, "project_memberships.delete");
  if (!context) return;
  const params = membershipIdSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid membership" });
  const target = await db.projectMembership.findFirst({ where: { id: params.data.membershipId, project_id: context.projectId }, select: { user_id: true } });
  if (target?.user_id === context.userId) return reply.code(403).send({ error: "You cannot remove yourself from the project. Ask another manager or a company admin." });
  const problem = await lastOwnerCheck(context.projectId, params.data.membershipId, null);
  if (problem) return reply.code(problem.status).send({ error: problem.error });
  await db.$transaction([
    db.projectMembership.delete({ where: { id: params.data.membershipId } }),
    db.$executeRaw(Prisma.sql`
      delete from public.project_resource_assignments
      where project_id = ${context.projectId}::uuid and resource_type = 'worker'
        and resource_id in (select id from public.company_workers where user_id = ${target?.user_id ?? null}::uuid)`)
  ]);
  return reply.code(204).send();
});

registerEntityRoutes(service, "projects");
registerTreeRoutes(service);
registerActivityRoutes(service);
registerScheduleRoutes(service);
registerSequenceRoutes(service);
registerBaselineRoutes(service);
registerMoveRoutes(service);

await service.start();
