import Fastify from "fastify";
import { z } from "zod";
import { createServiceClient, INTERNAL_HEADERS, loadEnv, requireGateway } from "@cems/shared";

const env = loadEnv(
  z.object({
    PROJECTS_PORT: z.coerce.number().int().positive().default(4001),
    // nginx (in Docker) must reach this service. Requests without nginx's internal token are rejected.
    PROJECTS_HOST: z.string().default("0.0.0.0"),
    SUPABASE_URL: z.url(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
    INTERNAL_SERVICE_TOKEN: z.string().min(32, "use at least 32 random characters")
  })
);

const app = Fastify({ logger: true, requestIdHeader: INTERNAL_HEADERS.requestId });
const supabase = createServiceClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

requireGateway(app, env.INTERNAL_SERVICE_TOKEN);

const projectColumns = "id, name, status, created_by, created_at, updated_at";
const statusSchema = z.enum(["planning", "active", "on_hold", "completed", "cancelled"]);
const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(200),
  status: statusSchema.optional()
});
const updateProjectSchema = createProjectSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");
const idParamsSchema = z.object({ id: z.uuid() });

app.get("/health", async () => ({ status: "ok", service: "projects-service" }));

app.get("/projects", async (_request, reply) => {
  const { data, error } = await supabase
    .from("projects")
    .select(projectColumns)
    .order("created_at", { ascending: false });

  if (error) {
    app.log.error({ err: error }, "Could not load projects");
    return reply.code(500).send({ error: "Could not load projects" });
  }
  return data;
});

app.get("/projects/:id", async (request, reply) => {
  const params = idParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project id" });

  const { data, error } = await supabase
    .from("projects")
    .select(projectColumns)
    .eq("id", params.data.id)
    .maybeSingle();

  if (error) {
    app.log.error({ err: error }, "Could not load project");
    return reply.code(500).send({ error: "Could not load project" });
  }
  if (!data) return reply.code(404).send({ error: "Project not found" });
  return data;
});

app.post("/projects", async (request, reply) => {
  const parsed = createProjectSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: "Invalid project", details: z.flattenError(parsed.error) });
  }

  const { data, error } = await supabase
    .from("projects")
    .insert({ ...parsed.data, created_by: request.user?.id ?? null })
    .select(projectColumns)
    .single();

  if (error) {
    app.log.error({ err: error }, "Could not create project");
    return reply.code(500).send({ error: "Could not create project" });
  }
  return reply.code(201).send(data);
});

app.patch("/projects/:id", async (request, reply) => {
  const params = idParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid project id" });

  const parsed = updateProjectSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.code(400).send({ error: "Invalid project", details: z.flattenError(parsed.error) });
  }

  const { data, error } = await supabase
    .from("projects")
    .update(parsed.data)
    .eq("id", params.data.id)
    .select(projectColumns)
    .maybeSingle();

  if (error) {
    app.log.error({ err: error }, "Could not update project");
    return reply.code(500).send({ error: "Could not update project" });
  }
  if (!data) return reply.code(404).send({ error: "Project not found" });
  return data;
});

try {
  await app.listen({ port: env.PROJECTS_PORT, host: env.PROJECTS_HOST });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
