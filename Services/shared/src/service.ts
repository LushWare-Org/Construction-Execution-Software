import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import Fastify, { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { z } from "zod";
import { createDb, type Db } from "./db.js";
import { loadEnv } from "./env.js";
import { INTERNAL_HEADERS, requireGateway } from "./internal-auth.js";
import type { ProjectAccess } from "./entities/index.js";

export const projectRoleSchema = z.enum(["owner", "manager", "contributor", "viewer"]);
export type ProjectRole = z.infer<typeof projectRoleSchema>;

const allowedRoles: Record<ProjectAccess, ReadonlySet<string>> = {
  read: new Set(projectRoleSchema.options),
  write: new Set(["owner", "manager", "contributor"]),
  manage: new Set(["owner", "manager"])
};

export interface ProjectContext {
  projectId: string;
  userId: string;
  role: ProjectRole;
}

export interface Service {
  name: string;
  app: FastifyInstance;
  db: Db;
  projectContext(request: FastifyRequest, reply: FastifyReply, access?: ProjectAccess): Promise<ProjectContext | null>;
  start(): Promise<void>;
}

const projectParamsSchema = z.object({ projectId: z.uuid() });

export function createService(name: string, defaultPort: number): Service {
  const prefix = name.toUpperCase();
  const env = loadEnv(z.object({
    port: z.coerce.number().int().positive().default(defaultPort),
    host: z.string().default("0.0.0.0"),
    databaseUrl: z.string().min(1, "DATABASE_URL is required"),
    internalToken: z.string().min(32, "INTERNAL_SERVICE_TOKEN must be at least 32 random characters"),
    corsOrigin: z.string().url().default("http://localhost:5173")
  }), {
    port: process.env[`${prefix}_PORT`],
    host: process.env[`${prefix}_HOST`],
    databaseUrl: process.env.DATABASE_URL ?? "",
    internalToken: process.env.INTERNAL_SERVICE_TOKEN ?? "",
    corsOrigin: process.env.CORS_ORIGIN
  });

  const app = Fastify({
    logger: { base: { service: `${name}-service` } },
    logController: new LogController({ disableRequestLogging: true }),
    requestIdHeader: INTERNAL_HEADERS.requestId,
    bodyLimit: 1_048_576
  });
  const db = createDb(env.databaseUrl);

  app.register(helmet);
  app.register(cors, { origin: env.corsOrigin, credentials: true });
  requireGateway(app, env.internalToken);
  app.get("/health", async () => ({ status: "ok", service: `${name}-service` }));
  app.get("/ready", async (_request, reply) => {
    try {
      await db.$queryRawUnsafe("SELECT 1");
      return { status: "ready", service: `${name}-service` };
    } catch {
      return reply.code(503).send({ status: "not_ready", service: `${name}-service` });
    }
  });
  app.setErrorHandler((error: { statusCode?: number; message: string }, request, reply) => {
    if (error.statusCode && error.statusCode < 500) return reply.code(error.statusCode).send({ error: error.message });
    request.log.error({ err: error, method: request.method, url: request.url }, "Request failed");
    return reply.code(500).send({ error: "Internal server error" });
  });
  app.addHook("onResponse", (request, reply, done) => {
    request.log.info({ requestId: request.id, method: request.method, url: request.url, statusCode: reply.statusCode }, "Request completed");
    done();
  });
  app.addHook("onClose", async () => { await db.$disconnect(); });

  async function projectContext(request: FastifyRequest, reply: FastifyReply, access: ProjectAccess = "read") {
    const params = projectParamsSchema.safeParse(request.params);
    if (!params.success) { reply.code(400).send({ error: "Invalid project id" }); return null; }
    const userId = request.user?.id;
    if (!userId) { reply.code(401).send({ error: "Missing user context" }); return null; }
    const membership = await db.projectMembership.findUnique({
      where: { project_id_user_id: { project_id: params.data.projectId, user_id: userId } },
      select: { role: true }
    });
    if (!membership) { reply.code(404).send({ error: "Project not found" }); return null; }
    if (!allowedRoles[access].has(membership.role)) { reply.code(403).send({ error: "Insufficient project permissions" }); return null; }
    return { projectId: params.data.projectId, userId, role: projectRoleSchema.parse(membership.role) };
  }

  async function start() {
    try {
      await app.ready();
      await new Promise<void>((resolve, reject) => {
        app.server.once("error", reject);
        app.server.listen({ port: env.port, host: env.host }, resolve);
      });
      console.log(`${name}-service started on port ${env.port}`);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EADDRINUSE") {
        const healthy = await fetch(`http://127.0.0.1:${env.port}/health`).then((response) => response.ok, () => false);
        if (healthy) process.exit(0);
        console.error(`${name}-service: port ${env.port} is already in use`);
      } else {
        console.error(`${name}-service failed to start`, error);
      }
      process.exit(1);
    }
  }

  return { name, app, db, projectContext, start };
}
