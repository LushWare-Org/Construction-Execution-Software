import { createService, ENTITY_KEYS, entitySummary, Prisma } from "@cems/shared";

const service = createService("reporting", 4005);
const { app, db, projectContext } = service;

app.get("/projects/:projectId/summary", async (request, reply) => {
  const context = await projectContext(request, reply, "projects.view");
  if (!context) return;

  const [summaries, orders, dailyLogs, constraintRow] = await Promise.all([
    Promise.all(ENTITY_KEYS.map(async (key) => [key, await entitySummary(db, key, context.projectId)] as const)),
    db.workOrder.groupBy({ by: ["status"], where: { project_id: context.projectId }, _count: { _all: true } }),
    db.$queryRaw<Array<{ status: string; count: bigint }>>(Prisma.sql`
      select status, count(*)::bigint as count from public.daily_logs
      where project_id = ${context.projectId}::uuid group by status
    `),
    db.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
      select count(*)::bigint as count from public.work_order_constraints
      where project_id = ${context.projectId}::uuid and status = 'Open'
    `)
  ]);

  return {
    entities: Object.fromEntries(summaries),
    work_orders: Object.fromEntries(orders.map((row) => [row.status, row._count._all])),
    daily_logs: Object.fromEntries(dailyLogs.map((row) => [row.status, Number(row.count)])),
    open_constraints: Number(constraintRow[0]?.count ?? 0)
  };
});

await service.start();
