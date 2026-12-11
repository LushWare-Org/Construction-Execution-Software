import { createService } from "@cems/shared";

const service = createService("__NAME__", __PORT__);
const { app, projectContext } = service;

app.get("/projects/:projectId/__NAME__", async (request, reply) => {
  const context = await projectContext(request, reply);
  if (!context) return;
  return { project_id: context.projectId, items: [] };
});

await service.start();
