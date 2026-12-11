import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";

export const INTERNAL_HEADERS = {
  token: "x-internal-token",
  userId: "x-user-id",
  userRole: "x-user-role",
  requestId: "x-request-id"
} as const;

export interface AuthUser {
  id: string;
  role: string;
}

declare module "fastify" {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function requireGateway(app: FastifyInstance, internalToken: string): void {
  app.decorateRequest("user", null);

  app.addHook("onRequest", async (request, reply) => {
    if (request.routeOptions.url === "/health" || request.routeOptions.url?.startsWith("/public/")) return;

    const token = headerValue(request.headers[INTERNAL_HEADERS.token]);
    if (!token || !safeEqual(token, internalToken)) {
      return reply.code(401).send({ error: "Requests must come through the API gateway" });
    }

    const userId = headerValue(request.headers[INTERNAL_HEADERS.userId]);
    const role = headerValue(request.headers[INTERNAL_HEADERS.userRole]);
    if (!userId || !role) {
      return reply.code(401).send({ error: "Missing user context" });
    }

    request.user = { id: userId, role };
  });
}
