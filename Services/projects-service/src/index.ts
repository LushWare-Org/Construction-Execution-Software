import Fastify, { LogController, type FastifyReply } from "fastify";
import { z } from "zod";
import { createDb, INTERNAL_HEADERS, loadEnv, Prisma, requireGateway } from "@cems/shared";

const env = loadEnv(
  z.object({
    PROJECTS_PORT: z.coerce.number().int().positive().default(4001),
    PROJECTS_HOST: z.string().default("0.0.0.0"),
    DATABASE_URL: z.string().min(1),
    INTERNAL_SERVICE_TOKEN: z.string().min(32, "use at least 32 random characters")
  })
);

const app = Fastify({
  logger: { base: {} },
  logController: new LogController({ disableRequestLogging: true }),
  requestIdHeader: INTERNAL_HEADERS.requestId
});
const db = createDb(env.DATABASE_URL);

requireGateway(app, env.INTERNAL_SERVICE_TOKEN);

const projectSelect = {
  id: true, name: true, status: true, created_by: true, created_at: true, updated_at: true
} as const;
const statusSchema = z.enum(["planning", "active", "on_hold", "completed", "cancelled"]);
const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(200),
  status: statusSchema.optional()
});
const updateProjectSchema = createProjectSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");
const idParamsSchema = z.object({ id: z.uuid() });
const projectIdParamsSchema = z.object({ projectId: z.uuid() });
const workOrderParamsSchema = z.object({ projectId: z.uuid(), workOrderId: z.uuid() });
const moduleParamsSchema = z.object({ projectId: z.uuid(), module: z.enum(["wbs", "planning", "procurement", "workforce", "equipment", "cost", "quality", "coordination", "progress", "reports", "help"]) });
const moduleRecordParamsSchema = z.object({ projectId: z.uuid(), module: moduleParamsSchema.shape.module, recordId: z.uuid() });
const membershipParamsSchema = z.object({ projectId: z.uuid(), membershipId: z.uuid() });
const memberRoleSchema = z.enum(["owner", "manager", "contributor", "viewer"]);
const workOrderStatusSchema = z.enum(["ready", "in_progress", "blocked", "completed"]);
const createWorkOrderSchema = z.object({
  activity: z.string().trim().min(1).max(240),
  location: z.string().trim().min(1).max(200),
  crew: z.string().trim().max(120).optional(),
  planned_quantity: z.number().nonnegative().nullable().optional(),
  unit: z.string().trim().min(1).max(30).nullable().optional()
});
const updateWorkOrderSchema = z.object({ status: workOrderStatusSchema });
const moduleRecordSchema = z.object({
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(500).optional().default(""),
  status: z.string().trim().min(1).max(80).optional().default("draft"),
  details: z.record(z.string(), z.unknown()).optional().default({})
});
const updateModuleRecordSchema = moduleRecordSchema.partial().refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");
const projectSettingsSchema = z.object({
  name: z.string().trim().min(1).max(200),
  timezone: z.string().trim().min(1).max(100),
  currency: z.string().trim().min(3).max(12),
  notes: z.string().trim().max(2000).optional().default("")
});
const createMembershipSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: memberRoleSchema
});
const updateMembershipSchema = z.object({ role: memberRoleSchema });
// order_number is left out on purpose: it is a BigInt, which JSON cannot carry.
const workOrderSelect = {
  id: true, code: true, project_id: true, activity: true, location: true, crew: true,
  planned_quantity: true, actual_quantity: true, unit: true, status: true,
  created_by: true, updated_by: true, created_at: true, updated_at: true
} as const;
const workOrderEventSelect = {
  id: true, event_type: true, previous_value: true, new_value: true, actor_id: true, created_at: true
} as const;
const moduleRecordSelect = {
  id: true, project_id: true, module: true, title: true, subtitle: true, status: true,
  details: true, created_by: true, updated_by: true, created_at: true, updated_at: true
} as const;
const projectSettingsSelect = {
  project_id: true, name: true, timezone: true, currency: true, notes: true,
  updated_by: true, created_at: true, updated_at: true
} as const;
const projectMembershipSelect = {
  id: true, project_id: true, user_id: true, role: true, created_at: true,
  user: { select: { email: true, full_name: true } }
} as const;
const writableProjectRoles = new Set(["owner", "manager", "contributor"]);
const manageableProjectRoles = new Set(["owner", "manager"]);
type WorkOrderStatus = z.infer<typeof workOrderStatusSchema>;
const statusTransitions: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  ready: ["in_progress", "blocked"],
  in_progress: ["ready", "blocked", "completed"],
  blocked: ["ready", "in_progress"],
  completed: []
} as const;

type WorkOrderRow = Prisma.WorkOrderGetPayload<{ select: typeof workOrderSelect }>;

/** Quantities are Postgres numerics (Prisma Decimal); the API sends them as plain numbers. */
function serializeWorkOrder(order: WorkOrderRow) {
  return {
    ...order,
    planned_quantity: order.planned_quantity === null ? null : order.planned_quantity.toNumber(),
    actual_quantity: order.actual_quantity.toNumber()
  };
}

async function ensureProjectRole(projectId: string, userId: string, reply: FastifyReply, required: "read" | "write" | "manage" = "read") {
  let data;
  try {
    data = await db.projectMembership.findUnique({
      where: { project_id_user_id: { project_id: projectId, user_id: userId } },
      select: { role: true }
    });
  } catch (error) {
    app.log.error({ err: error, projectId, userId }, "Could not verify project membership");
    reply.code(500).send({ error: "Could not verify project access" });
    return null;
  }
  if (!data) {
    reply.code(404).send({ error: "Project not found" });
    return null;
  }
  if (required === "write" && !writableProjectRoles.has(data.role)) {
    reply.code(403).send({ error: "Insufficient project permissions" });
    return null;
  }
  if (required === "manage" && !manageableProjectRoles.has(data.role)) {
    reply.code(403).send({ error: "Insufficient project permissions" });
    return null;
  }
  return memberRoleSchema.parse(data.role);
}

app.get("/health", async () => ({ status: "ok", service: "projects-service" }));

app.get("/projects/:projectId/modules/:module", async (request, reply) => {
  const params = moduleParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid module reference" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply)) return;

  try {
    return await db.workspaceModuleRecord.findMany({
      where: { project_id: params.data.projectId, module: params.data.module },
      orderBy: { updated_at: "desc" },
      select: moduleRecordSelect
    });
  } catch (error) {
    app.log.error({ err: error, projectId: params.data.projectId, module: params.data.module }, "Could not load module records");
    return reply.code(500).send({ error: "Could not load module records" });
  }
});

app.post("/projects/:projectId/modules/:module", async (request, reply) => {
  const params = moduleParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid module reference" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply, "write")) return;
  const parsed = moduleRecordSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid module record", details: z.flattenError(parsed.error) });

  try {
    const data = await db.workspaceModuleRecord.create({
      data: {
        ...parsed.data,
        details: parsed.data.details as Prisma.InputJsonValue,
        project_id: params.data.projectId,
        module: params.data.module,
        created_by: userId,
        updated_by: userId
      },
      select: moduleRecordSelect
    });
    return reply.code(201).send(data);
  } catch (error) {
    app.log.error({ err: error, projectId: params.data.projectId, module: params.data.module }, "Could not create module record");
    return reply.code(500).send({ error: "Could not create module record" });
  }
});

app.patch("/projects/:projectId/modules/:module/:recordId", async (request, reply) => {
  const params = moduleRecordParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid module record reference" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply, "write")) return;
  const parsed = updateModuleRecordSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid module record", details: z.flattenError(parsed.error) });

  try {
    const { details, ...fields } = parsed.data;
    const data = await db.workspaceModuleRecord.updateMany({
      where: { id: params.data.recordId, project_id: params.data.projectId, module: params.data.module },
      data: {
        ...fields,
        ...(details === undefined ? {} : { details: details as Prisma.InputJsonValue }),
        updated_by: userId
      }
    });
    if (data.count === 0) return reply.code(404).send({ error: "Module record not found" });
    return await db.workspaceModuleRecord.findUnique({ where: { id: params.data.recordId }, select: moduleRecordSelect });
  } catch (error) {
    app.log.error({ err: error, projectId: params.data.projectId, module: params.data.module }, "Could not update module record");
    return reply.code(500).send({ error: "Could not update module record" });
  }
});

app.delete("/projects/:projectId/modules/:module/:recordId", async (request, reply) => {
  const params = moduleRecordParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid module record reference" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply, "write")) return;

  try {
    const data = await db.workspaceModuleRecord.deleteMany({
      where: { id: params.data.recordId, project_id: params.data.projectId, module: params.data.module }
    });
    if (data.count === 0) return reply.code(404).send({ error: "Module record not found" });
    return reply.code(204).send();
  } catch (error) {
    app.log.error({ err: error, projectId: params.data.projectId, module: params.data.module }, "Could not delete module record");
    return reply.code(500).send({ error: "Could not delete module record" });
  }
});

app.get("/projects/:projectId/memberships", async (request, reply) => {
  const params = projectIdParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project id" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply, "manage")) return;

  try {
    return await db.projectMembership.findMany({
      where: { project_id: params.data.projectId },
      orderBy: { created_at: "asc" },
      select: projectMembershipSelect
    });
  } catch (error) {
    app.log.error({ err: error, projectId: params.data.projectId }, "Could not load project memberships");
    return reply.code(500).send({ error: "Could not load project memberships" });
  }
});

app.post("/projects/:projectId/memberships", async (request, reply) => {
  const params = projectIdParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project id" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply, "manage")) return;
  const parsed = createMembershipSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid membership", details: z.flattenError(parsed.error) });

  try {
    const member = await db.user.findUnique({ where: { email: parsed.data.email }, select: { id: true } });
    if (!member) return reply.code(404).send({ error: "User not found" });
    const data = await db.projectMembership.create({
      data: { project_id: params.data.projectId, user_id: member.id, role: parsed.data.role },
      select: projectMembershipSelect
    });
    return reply.code(201).send(data);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return reply.code(409).send({ error: "User is already a project member" });
    }
    app.log.error({ err: error, projectId: params.data.projectId }, "Could not add project member");
    return reply.code(500).send({ error: "Could not add project member" });
  }
});

app.patch("/projects/:projectId/memberships/:membershipId", async (request, reply) => {
  const params = membershipParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid membership reference" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply, "manage")) return;
  const parsed = updateMembershipSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid membership", details: z.flattenError(parsed.error) });

  try {
    const existing = await db.projectMembership.findFirst({
      where: { id: params.data.membershipId, project_id: params.data.projectId },
      select: { role: true }
    });
    if (!existing) return reply.code(404).send({ error: "Project member not found" });
    if (existing.role === "owner" && parsed.data.role !== "owner") {
      const owners = await db.projectMembership.count({ where: { project_id: params.data.projectId, role: "owner" } });
      if (owners <= 1) return reply.code(409).send({ error: "A project must retain at least one owner" });
    }
    return await db.projectMembership.update({
      where: { id: params.data.membershipId },
      data: { role: parsed.data.role },
      select: projectMembershipSelect
    });
  } catch (error) {
    app.log.error({ err: error, projectId: params.data.projectId }, "Could not update project member");
    return reply.code(500).send({ error: "Could not update project member" });
  }
});

app.delete("/projects/:projectId/memberships/:membershipId", async (request, reply) => {
  const params = membershipParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid membership reference" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply, "manage")) return;

  try {
    const existing = await db.projectMembership.findFirst({
      where: { id: params.data.membershipId, project_id: params.data.projectId },
      select: { role: true }
    });
    if (!existing) return reply.code(404).send({ error: "Project member not found" });
    if (existing.role === "owner") {
      const owners = await db.projectMembership.count({ where: { project_id: params.data.projectId, role: "owner" } });
      if (owners <= 1) return reply.code(409).send({ error: "A project must retain at least one owner" });
    }
    await db.projectMembership.delete({ where: { id: params.data.membershipId } });
    return reply.code(204).send();
  } catch (error) {
    app.log.error({ err: error, projectId: params.data.projectId }, "Could not remove project member");
    return reply.code(500).send({ error: "Could not remove project member" });
  }
});

app.get("/projects/:projectId/settings", async (request, reply) => {
  const params = projectIdParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project id" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply)) return;

  try {
    const data = await db.projectSettings.findUnique({ where: { project_id: params.data.projectId }, select: projectSettingsSelect });
    if (data) return data;
    return { project_id: params.data.projectId, name: "", timezone: "UTC", currency: "USD", notes: "", updated_by: userId, created_at: null, updated_at: null };
  } catch (error) {
    app.log.error({ err: error, projectId: params.data.projectId }, "Could not load project settings");
    return reply.code(500).send({ error: "Could not load project settings" });
  }
});

app.put("/projects/:projectId/settings", async (request, reply) => {
  const params = projectIdParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project id" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply, "manage")) return;
  const parsed = projectSettingsSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid project settings", details: z.flattenError(parsed.error) });

  try {
    return await db.projectSettings.upsert({
      where: { project_id: params.data.projectId },
      create: { ...parsed.data, project_id: params.data.projectId, updated_by: userId },
      update: { ...parsed.data, updated_by: userId },
      select: projectSettingsSelect
    });
  } catch (error) {
    app.log.error({ err: error, projectId: params.data.projectId }, "Could not save project settings");
    return reply.code(500).send({ error: "Could not save project settings" });
  }
});

app.get("/projects", async (request, reply) => {
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });

  try {
    const memberships = await db.projectMembership.findMany({
      where: { user_id: userId },
      select: { project_id: true }
    });
    if (memberships.length === 0) return [];
    const data = await db.project.findMany({
      where: { id: { in: memberships.map((membership) => membership.project_id) } },
      orderBy: { created_at: "desc" },
      select: projectSelect
    });
    return data;
  } catch (error) {
    app.log.error({ err: error }, "Could not load projects");
    return reply.code(500).send({ error: "Could not load projects" });
  }
});

app.get("/projects/:id", async (request, reply) => {
  const params = idParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project id" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.id, userId, reply)) return;

  try {
    const data = await db.project.findUnique({ where: { id: params.data.id }, select: projectSelect });
    if (!data) return reply.code(404).send({ error: "Project not found" });
    return data;
  } catch (error) {
    app.log.error({ err: error }, "Could not load project");
    return reply.code(500).send({ error: "Could not load project" });
  }
});

app.post("/projects", async (request, reply) => {
  const parsed = createProjectSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: "Invalid project", details: z.flattenError(parsed.error) });
  }

  try {
    const data = await db.project.create({
      data: { ...parsed.data, created_by: request.user?.id ?? null },
      select: projectSelect
    });
    return reply.code(201).send(data);
  } catch (error) {
    app.log.error({ err: error }, "Could not create project");
    return reply.code(500).send({ error: "Could not create project" });
  }
});

app.patch("/projects/:id", async (request, reply) => {
  const params = idParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project id" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.id, userId, reply, "manage")) return;

  const parsed = updateProjectSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: "Invalid project", details: z.flattenError(parsed.error) });
  }

  try {
    const data = await db.project.update({
      where: { id: params.data.id },
      data: parsed.data,
      select: projectSelect
    });
    return data;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return reply.code(404).send({ error: "Project not found" });
    app.log.error({ err: error }, "Could not update project");
    return reply.code(500).send({ error: "Could not update project" });
  }
});

app.get("/projects/:projectId/work-orders", async (request, reply) => {
  const params = projectIdParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project id" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply)) return;

  try {
    const data = await db.workOrder.findMany({
      where: { project_id: params.data.projectId },
      orderBy: { created_at: "desc" },
      select: workOrderSelect
    });
    return data.map(serializeWorkOrder);
  } catch (error) {
    app.log.error({ err: error, projectId: params.data.projectId }, "Could not load work orders");
    return reply.code(500).send({ error: "Could not load work orders" });
  }
});

app.post("/projects/:projectId/work-orders", async (request, reply) => {
  const params = projectIdParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project id" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply, "write")) return;

  const parsed = createWorkOrderSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: "Invalid work order", details: z.flattenError(parsed.error) });
  }
  try {
    const data = await db.workOrder.create({
      data: {
        ...parsed.data,
        planned_quantity: parsed.data.planned_quantity ?? null,
        project_id: params.data.projectId,
        created_by: userId,
        updated_by: userId
      },
      select: workOrderSelect
    });
    return reply.code(201).send(serializeWorkOrder(data));
  } catch (error) {
    app.log.error({ err: error, projectId: params.data.projectId }, "Could not create work order");
    return reply.code(500).send({ error: "Could not create work order" });
  }
});

app.patch("/projects/:projectId/work-orders/:workOrderId", async (request, reply) => {
  const params = workOrderParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid work order reference" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply, "write")) return;

  const parsed = updateWorkOrderSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: "Invalid work order update", details: z.flattenError(parsed.error) });
  }
  let existing;
  try {
    existing = await db.workOrder.findFirst({
      where: { id: params.data.workOrderId, project_id: params.data.projectId },
      select: { status: true }
    });
  } catch (error) {
    app.log.error({ err: error }, "Could not load work order");
    return reply.code(500).send({ error: "Could not update work order" });
  }
  if (!existing) return reply.code(404).send({ error: "Work order not found" });
  const existingStatus = existing.status as WorkOrderStatus;
  if (existingStatus !== parsed.data.status && !statusTransitions[existingStatus].includes(parsed.data.status)) {
    return reply.code(409).send({ error: `Cannot move work order from ${existing.status} to ${parsed.data.status}` });
  }

  try {
    const data = await db.workOrder.update({
      where: { id: params.data.workOrderId },
      data: { status: parsed.data.status, updated_by: userId },
      select: workOrderSelect
    });
    return serializeWorkOrder(data);
  } catch (error) {
    app.log.error({ err: error }, "Could not update work order");
    return reply.code(500).send({ error: "Could not update work order" });
  }
});

app.get("/projects/:projectId/work-orders/:workOrderId/events", async (request, reply) => {
  const params = workOrderParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid work order reference" });
  const userId = request.user?.id;
  if (!userId) return reply.code(401).send({ error: "Missing user context" });
  if (!await ensureProjectRole(params.data.projectId, userId, reply)) return;

  try {
    const data = await db.workOrderEvent.findMany({
      where: { project_id: params.data.projectId, work_order_id: params.data.workOrderId },
      orderBy: { created_at: "desc" },
      select: workOrderEventSelect
    });
    return data;
  } catch (error) {
    app.log.error({ err: error }, "Could not load work order history");
    return reply.code(500).send({ error: "Could not load work order history" });
  }
});

app.addHook("onClose", async () => {
  await db.$disconnect();
});

async function projectsServiceIsHealthy() {
  try {
    return (await fetch(`http://127.0.0.1:${env.PROJECTS_PORT}/health`)).ok;
  } catch {
    return false;
  }
}

try {
  await app.ready();
  await new Promise<void>((resolve, reject) => {
    app.server.once("error", reject);
    app.server.listen({ port: env.PROJECTS_PORT, host: env.PROJECTS_HOST }, resolve);
  });
  console.log("projects-service started");
} catch (error) {
  if (error instanceof Error && "code" in error && error.code === "EADDRINUSE") {
    if (await projectsServiceIsHealthy()) process.exit(0);
    console.error(`projects-service already running on port ${env.PROJECTS_PORT}`);
  } else {
    console.error("projects-service failed to start");
  }
  process.exit(1);
}
