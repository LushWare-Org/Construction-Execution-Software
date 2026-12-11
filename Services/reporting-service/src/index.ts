import { createService, ENTITY_KEYS, entitySummary } from "@cems/shared";

const service = createService("reporting", 4005);
const { app, db, projectContext } = service;

app.get("/projects/:projectId/summary", async (request, reply) => {
  const context = await projectContext(request, reply, "projects.view");
  if (!context) return;

  const [summaries, orders] = await Promise.all([
    Promise.all(ENTITY_KEYS.map(async (key) => [key, await entitySummary(db, key, context.projectId)] as const)),
    db.workOrder.groupBy({ by: ["status"], where: { project_id: context.projectId }, _count: { _all: true } })
  ]);

  return {
    entities: Object.fromEntries(summaries),
    work_orders: Object.fromEntries(orders.map((row) => [row.status, row._count._all]))
  };
});

await service.start();
