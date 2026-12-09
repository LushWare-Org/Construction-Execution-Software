import Fastify from "fastify";
import { z } from "zod";
import { createAnonClient, INTERNAL_HEADERS, loadEnv } from "@cems/shared";

/**
 * Auth service for nginx `auth_request`.
 * nginx calls GET /verify with the client's Authorization header before
 * forwarding any /api request. 204 = allowed (user id/role returned as
 * headers), 401 = rejected.
 */
const env = loadEnv(
  z.object({
    AUTH_PORT: z.coerce.number().int().positive().default(4000),
    AUTH_HOST: z.string().default("0.0.0.0"),
    SUPABASE_URL: z.url(),
    SUPABASE_ANON_KEY: z.string().min(1)
  })
);

const app = Fastify({ logger: true, requestIdHeader: INTERNAL_HEADERS.requestId });
const supabase = createAnonClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);

app.get("/health", async () => ({ status: "ok", service: "auth-service" }));

app.get("/verify", async (request, reply) => {
  const header = request.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  if (!token) return reply.code(401).send();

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
    return reply.code(401).send();
  }

  return reply
    .header(INTERNAL_HEADERS.userId, claims.sub)
    .header(INTERNAL_HEADERS.userRole, claims.role)
    .code(204)
    .send();
});

try {
  await app.listen({ port: env.AUTH_PORT, host: env.AUTH_HOST });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
