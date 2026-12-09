import { randomUUID } from "node:crypto";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import proxy from "@fastify/http-proxy";
import { z } from "zod";
import { createAnonClient, INTERNAL_HEADERS, loadEnv } from "@cems/shared";

const env = loadEnv(
  z.object({
    PORT: z.coerce.number().int().positive().default(4000),
    GATEWAY_HOST: z.string().default("0.0.0.0"),
    SUPABASE_URL: z.url(),
    SUPABASE_ANON_KEY: z.string().min(1),
    INTERNAL_SERVICE_TOKEN: z.string().min(32, "use at least 32 random characters"),
    UPSTREAM_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
    PROJECTS_SERVICE_URL: z.url().default("http://127.0.0.1:4001")
  })
);

const services = [
  { prefix: "/api/projects", upstream: env.PROJECTS_SERVICE_URL, rewritePrefix: "/projects" }
];

const app = Fastify({
  logger: true,
  requestIdHeader: INTERNAL_HEADERS.requestId,
  genReqId: () => randomUUID()
});

const supabase = createAnonClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);

app.decorateRequest("user", null);

/** Verifies the Supabase access token on every request except /health. */
async function authenticate(request: FastifyRequest, reply: FastifyReply) {
  if (request.routeOptions.url === "/health") return;

  const header = request.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  if (!token) {
    return reply.code(401).send({ error: "Missing bearer token" });
  }

  let claims: { sub?: string; role?: string } | undefined;
  try {
    const { data, error } = await supabase.auth.getClaims(token);
    claims = error ? undefined : data?.claims;
  } catch (err) {
    // Malformed tokens can throw while decoding; treat them as invalid.
    request.log.debug({ err }, "Token verification failed");
  }

  // Only signed-in users. The anon key is also a valid JWT, so check role + sub.
  if (!claims?.sub || claims.role !== "authenticated") {
    return reply.code(401).send({ error: "Invalid or expired token" });
  }

  request.user = { id: claims.sub, role: claims.role };
}

app.addHook("onRequest", authenticate);

app.get("/health", async () => ({ status: "ok", service: "api-gateway" }));

for (const service of services) {
  await app.register(proxy, {
    ...service,
    undici: {
      headersTimeout: env.UPSTREAM_TIMEOUT_MS,
      bodyTimeout: env.UPSTREAM_TIMEOUT_MS
    },
    replyOptions: {
      rewriteRequestHeaders: (request, headers) => {
        // Drop anything the client sent for these headers, then set trusted values.
        const forwarded = { ...headers };
        for (const name of Object.values(INTERNAL_HEADERS)) delete forwarded[name];
        return {
          ...forwarded,
          [INTERNAL_HEADERS.token]: env.INTERNAL_SERVICE_TOKEN,
          [INTERNAL_HEADERS.userId]: request.user?.id ?? "",
          [INTERNAL_HEADERS.userRole]: request.user?.role ?? "",
          [INTERNAL_HEADERS.requestId]: request.id
        };
      }
    }
  });
}

try {
  await app.listen({ port: env.PORT, host: env.GATEWAY_HOST });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
