import { z } from "zod";
import { createService, registerEntityRoutes, type Prisma } from "@cems/shared";

const service = createService("field", 4002);
const { app, db, projectContext } = service;

const workOrderStatusSchema = z.enum(["ready", "in_progress", "blocked", "completed"]);
type WorkOrderStatus = z.infer<typeof workOrderStatusSchema>;
const statusTransitions: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  ready: ["in_progress", "blocked"],
  in_progress: ["ready", "blocked", "completed"],
  blocked: ["ready", "in_progress"],
  completed: []
};
const createWorkOrderSchema = z.object({
  activity: z.string().trim().min(1).max(240),
  location: z.string().trim().min(1).max(200),
  crew: z.string().trim().max(120).optional(),
  planned_quantity: z.number().nonnegative().nullable().optional(),
  unit: z.string().trim().min(1).max(30).nullable().optional()
});
const updateWorkOrderSchema = z.object({ status: workOrderStatusSchema });
const workOrderIdSchema = z.object({ workOrderId: z.uuid() });
const workOrderListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.uuid().optional(),
  sort: z.string().trim().min(1).max(80).optional(),
  q: z.string().trim().max(200).optional(),
  "filter[status]": workOrderStatusSchema.optional()
});

// order_number is left out: it is a BigInt, which JSON cannot carry.
const workOrderSelect = {
  id: true, code: true, project_id: true, activity: true, location: true, crew: true,
  planned_quantity: true, actual_quantity: true, unit: true, status: true,
  created_by: true, updated_by: true, created_at: true, updated_at: true
} as const;

function serialize(order: Prisma.WorkOrderGetPayload<{ select: typeof workOrderSelect }>) {
  return {
    ...order,
    planned_quantity: order.planned_quantity === null ? null : order.planned_quantity.toNumber(),
    actual_quantity: order.actual_quantity.toNumber()
  };
}

app.get("/projects/:projectId/work-orders", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.view");
  if (!context) return;
  const parsed = workOrderListQuerySchema.safeParse(request.query);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid work order list query" });
  const sortValue = parsed.data.sort ?? "-created_at";
  const direction = sortValue.startsWith("-") ? "desc" : "asc";
  const sort = sortValue.replace(/^[-+]/, "");
  const sortable = new Set(["code", "activity", "location", "crew", "status", "created_at", "updated_at"]);
  if (!sortable.has(sort)) return reply.code(400).send({ error: `Cannot sort by ${sort}` });
  if (parsed.data.cursor && !await db.workOrder.findFirst({ where: { id: parsed.data.cursor, project_id: context.projectId }, select: { id: true } })) {
    return reply.code(400).send({ error: "Invalid cursor" });
  }
  const rows = await db.workOrder.findMany({
    where: {
      project_id: context.projectId,
      ...(parsed.data["filter[status]"] ? { status: parsed.data["filter[status]"] } : {}),
      ...(parsed.data.q ? { OR: ["code", "activity", "location", "crew"].map((field) => ({ [field]: { contains: parsed.data.q, mode: "insensitive" } })) } : {})
    },
    orderBy: [{ [sort]: direction }, { id: direction }],
    take: parsed.data.limit + 1,
    ...(parsed.data.cursor ? { cursor: { id: parsed.data.cursor }, skip: 1 } : {}),
    select: workOrderSelect
  });
  const hasMore = rows.length > parsed.data.limit;
  const items = hasMore ? rows.slice(0, parsed.data.limit) : rows;
  return { items: items.map(serialize), next_cursor: hasMore ? items.at(-1)?.id ?? null : null };
});

app.post("/projects/:projectId/work-orders", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.create");
  if (!context) return;
  const parsed = createWorkOrderSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid work order", details: z.flattenError(parsed.error) });
  const order = await db.workOrder.create({
    data: { ...parsed.data, planned_quantity: parsed.data.planned_quantity ?? null, project_id: context.projectId, created_by: context.userId, updated_by: context.userId },
    select: workOrderSelect
  });
  return reply.code(201).send(serialize(order));
});

app.patch("/projects/:projectId/work-orders/:workOrderId", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.edit");
  if (!context) return;
  const params = workOrderIdSchema.safeParse(request.params);
  const parsed = updateWorkOrderSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid work order update" });
  const existing = await db.workOrder.findFirst({ where: { id: params.data.workOrderId, project_id: context.projectId }, select: { status: true } });
  if (!existing) return reply.code(404).send({ error: "Work order not found" });
  const current = existing.status as WorkOrderStatus;
  if (current !== parsed.data.status && !statusTransitions[current].includes(parsed.data.status)) {
    return reply.code(409).send({ error: `Cannot move work order from ${current} to ${parsed.data.status}` });
  }
  const order = await db.workOrder.update({
    where: { id: params.data.workOrderId },
    data: { status: parsed.data.status, updated_by: context.userId },
    select: workOrderSelect
  });
  return serialize(order);
});

app.get("/projects/:projectId/work-orders/:workOrderId/events", async (request, reply) => {
  const context = await projectContext(request, reply, "work_orders.view");
  if (!context) return;
  const params = workOrderIdSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid work order reference" });
  return db.workOrderEvent.findMany({
    where: { project_id: context.projectId, work_order_id: params.data.workOrderId },
    orderBy: { created_at: "desc" },
    select: { id: true, event_type: true, previous_value: true, new_value: true, actor_id: true, created_at: true }
  });
});

registerEntityRoutes(service, "field");

await service.start();
