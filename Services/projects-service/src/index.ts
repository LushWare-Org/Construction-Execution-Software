import { z } from "zod";
import { calculateCriticalPath, createService, effectivePermissions, Prisma, projectRoleSchema, registerEntityRoutes } from "@cems/shared";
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
const roleKeySchema = z.string().trim().min(1).max(100);
const createMembershipSchema = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()).optional(), user_id: z.uuid().optional(), role: projectRoleSchema.optional(), role_key: roleKeySchema.optional() })
  .refine((value) => value.role || value.role_key, "Choose a role")
  .refine((value) => value.email || value.user_id, "Choose a person");
const updateMembershipSchema = z.object({ role: projectRoleSchema.optional(), role_key: roleKeySchema.optional() })
  .refine((value) => value.role || value.role_key, "Choose a role");
const projectSettingsSelect = { project_id: true, name: true, timezone: true, currency: true, notes: true, updated_by: true, created_at: true, updated_at: true } as const;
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
  await db.projectMembership.delete({ where: { id: params.data.membershipId } });
  return reply.code(204).send();
});

const dependencySchema = z.object({ predecessor_id: z.uuid(), successor_id: z.uuid(), lag_days: z.number().int().min(-365).max(365).optional() })
  .refine((value) => value.predecessor_id !== value.successor_id, "An activity cannot depend on itself");

async function scheduleData(projectId: string) {
  const activities = await db.$queryRaw<Array<{ id: string; title: string; start_date: Date; finish_date: Date; status: string; percent_complete: Prisma.Decimal | null; responsible: string | null; wbs_package_id: string | null; wbs_node_id: string | null; wbs_label: string | null; work_orders: number; work_order_percent: number | null }>>(Prisma.sql`
    select activity.id, activity.title, activity.start_date, activity.finish_date, activity.status, activity.percent_complete, activity.responsible,
      activity.wbs_package_id, activity.wbs_node_id, case when node.id is null then null else node.code || ' — ' || node.name end as wbs_label,
      count(wo.id)::int as work_orders,
      avg(case
        when wo.status = 'completed' then 1
        when coalesce(wo.planned_quantity, 0) > 0 then least(1, wo.actual_quantity / wo.planned_quantity)
        else 0 end)::float8 as work_order_percent
    from public.schedule_activities activity
    left join public.wbs_nodes node on node.id = activity.wbs_node_id
    left join public.work_orders wo on wo.activity_id = activity.id
    where activity.project_id = ${projectId}::uuid
    group by activity.id, node.id
    order by activity.start_date, activity.title
  `);
  const ready = await db.$queryRaw<Array<{ ok: boolean }>>(Prisma.sql`select to_regclass('public.schedule_dependencies') is not null as ok`);
  if (!ready[0]?.ok) return { activities, links: [], missing: true };
  const links = await db.$queryRaw<Array<{ id: string; predecessor_id: string; successor_id: string; lag_days: number }>>(Prisma.sql`
    select id, predecessor_id, successor_id, lag_days from public.schedule_dependencies where project_id = ${projectId}::uuid
  `);
  return { activities, links, missing: false };
}

app.get("/projects/:projectId/schedule", async (request, reply) => {
  const context = await projectContext(request, reply, "schedule_activities.view");
  if (!context) return;
  const { activities, links, missing } = await scheduleData(context.projectId);
  const day = (value: Date | string) => new Date(value).toISOString().slice(0, 10);
  let cpm: ReturnType<typeof calculateCriticalPath> = { activities: [], projectFinish: null };
  let warning: string | null = missing ? "Activity links need the latest database update (run pnpm db:push)." : null;
  try {
    cpm = calculateCriticalPath(
      activities.filter((activity) => activity.start_date && activity.finish_date).map((activity) => ({ id: activity.id, start: day(activity.start_date), finish: day(activity.finish_date) })),
      links.map((link) => ({ predecessorId: link.predecessor_id, successorId: link.successor_id, lagDays: link.lag_days }))
    );
  } catch (error) { warning = (error as Error).message; }
  const results = new Map(cpm.activities.map((item) => [item.id, item]));
  return {
    project_finish: cpm.projectFinish,
    warning,
    links,
    activities: activities.map((activity) => ({
      ...activity,
      start_date: day(activity.start_date),
      finish_date: day(activity.finish_date),
      percent_complete: activity.work_orders > 0 ? Math.round((activity.work_order_percent ?? 0) * 1000) / 10 : activity.percent_complete === null ? 0 : Number(activity.percent_complete),
      percent_from_work_orders: activity.work_orders > 0,
      cpm: results.get(activity.id) ?? null
    }))
  };
});

app.post("/projects/:projectId/schedule/links", async (request, reply) => {
  const context = await projectContext(request, reply, "schedule_activities.edit");
  if (!context) return;
  const parsed = dependencySchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid link" });
  const { activities, links, missing } = await scheduleData(context.projectId);
  if (missing) return reply.code(409).send({ error: "Activity links need the latest database update (run pnpm db:push)." });
  const ids = new Set(activities.map((activity) => activity.id));
  if (!ids.has(parsed.data.predecessor_id) || !ids.has(parsed.data.successor_id)) return reply.code(404).send({ error: "Activity not found" });
  try {
    calculateCriticalPath(
      activities.map((activity) => ({ id: activity.id, start: activity.start_date.toISOString(), finish: activity.finish_date.toISOString() })),
      [...links.map((link) => ({ predecessorId: link.predecessor_id, successorId: link.successor_id })), { predecessorId: parsed.data.predecessor_id, successorId: parsed.data.successor_id }]
    );
  } catch {
    return reply.code(409).send({ error: "This link would create a loop in the schedule" });
  }
  if (links.some((link) => link.predecessor_id === parsed.data.predecessor_id && link.successor_id === parsed.data.successor_id)) {
    return reply.code(409).send({ error: "These activities are already linked" });
  }
  const rows = await db.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    insert into public.schedule_dependencies (project_id, predecessor_id, successor_id, lag_days)
    values (${context.projectId}::uuid, ${parsed.data.predecessor_id}::uuid, ${parsed.data.successor_id}::uuid, ${parsed.data.lag_days ?? 0})
    returning id, predecessor_id, successor_id, lag_days
  `);
  return reply.code(201).send(rows[0]);
});

app.delete("/projects/:projectId/schedule/links/:linkId", async (request, reply) => {
  const context = await projectContext(request, reply, "schedule_activities.edit");
  if (!context) return;
  const params = z.object({ linkId: z.uuid() }).safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid link" });
  const removed = await db.$executeRaw(Prisma.sql`delete from public.schedule_dependencies where id = ${params.data.linkId}::uuid and project_id = ${context.projectId}::uuid`);
  if (removed === 0) return reply.code(404).send({ error: "Link not found" });
  return reply.code(204).send();
});

registerEntityRoutes(service, "projects");
registerTreeRoutes(service);

await service.start();
