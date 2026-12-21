import { randomUUID } from "node:crypto";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { LogController, type FastifyReply, type FastifyRequest } from "fastify";
import { z } from "zod";
import { createDb, INTERNAL_HEADERS, loadEnv, Prisma } from "@cems/shared";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, hashPassword, needsRehash, verifyPassword } from "./passwords.js";
import { createTokenService, hashToken, newRefreshToken } from "./tokens.js";

const env = loadEnv(
  z.object({
    AUTH_PORT: z.coerce.number().int().positive().default(4000),
    AUTH_HOST: z.string().default("0.0.0.0"),
    DATABASE_URL: z.string().min(1),
    AUTH_JWT_SECRET: z.string().min(32, "use at least 32 random characters"),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    // Local development uses HTTP; production must explicitly opt into secure cookies.
    COOKIE_SECURE: z.enum(["true", "false"]).default("false"),
    CORS_ORIGIN: z.string().url().default("http://localhost:5173")
  })
);

const ACCESS_COOKIE = "cems_access";
const REFRESH_COOKIE = "cems_refresh";
const REFRESH_COOKIE_PATH = "/api/auth";
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
const ROTATION_GRACE_MS = 30_000;

const cookieSecure = env.COOKIE_SECURE === "true";
const refreshTtlMs = env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

const app = Fastify({
  logger: { base: {} },
  logController: new LogController({ disableRequestLogging: true }),
  trustProxy: true,
  requestIdHeader: INTERNAL_HEADERS.requestId,
  bodyLimit: 1_048_576
});
await app.register(helmet);
await app.register(cors, { origin: env.CORS_ORIGIN, credentials: true });
await app.register(rateLimit, { global: false });
await app.register(cookie);

app.setErrorHandler((error, request, reply) => {
  app.log.error({ err: error, requestId: request.id, method: request.method, url: request.url }, "Auth request failed");
  reply.code(503).send({ error: "Authentication service is temporarily unavailable" });
});

app.addHook("onResponse", (request, reply, done) => {
  const isExpectedAnonymousSessionCheck = request.method === "GET" && request.url === "/session" && reply.statusCode === 401;
  if (reply.statusCode >= 400 && !isExpectedAnonymousSessionCheck) {
    app.log.warn({ requestId: request.id, method: request.method, url: request.url, statusCode: reply.statusCode }, "Auth request returned an error");
  }
  done();
});

const db = createDb(env.DATABASE_URL);
const tokens = createTokenService(env.AUTH_JWT_SECRET, env.ACCESS_TOKEN_TTL_SECONDS);

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(320).pipe(z.email()),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH)
});
const changePasswordSchema = z.object({
  current_password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  new_password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
    .max(MAX_PASSWORD_LENGTH)
});

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
}

function publicUser(user: UserRow) {
  return { id: user.id, email: user.email, full_name: user.full_name, role: user.role };
}

async function authServiceIsHealthy() {
  try {
    return (await fetch(`http://127.0.0.1:${env.AUTH_PORT}/health`)).ok;
  } catch {
    return false;
  }
}

const cookieBase = { httpOnly: true, secure: cookieSecure, sameSite: "strict" } as const;

function setSessionCookies(reply: FastifyReply, accessToken: string, refreshToken: string) {
  reply.setCookie(ACCESS_COOKIE, accessToken, { ...cookieBase, path: "/", maxAge: env.ACCESS_TOKEN_TTL_SECONDS });
  reply.setCookie(REFRESH_COOKIE, refreshToken, { ...cookieBase, path: REFRESH_COOKIE_PATH, maxAge: Math.floor(refreshTtlMs / 1000) });
}

function clearSessionCookies(reply: FastifyReply) {
  reply.clearCookie(ACCESS_COOKIE, { ...cookieBase, path: "/" });
  reply.clearCookie(REFRESH_COOKIE, { ...cookieBase, path: REFRESH_COOKIE_PATH });
}

/** Access token from the cookie, or from an Authorization header (scripts, mobile apps). */
function accessClaims(request: FastifyRequest) {
  const header = request.headers.authorization;
  const bearer = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  const token = request.cookies[ACCESS_COOKIE] || bearer;
  return token ? tokens.verifyAccessToken(token) : Promise.resolve(null);
}

async function currentUser(request: FastifyRequest) {
  const claims = await accessClaims(request);
  if (!claims) return null;
  const user = await db.user.findUnique({ where: { id: claims.sub } });
  return user?.is_active ? user : null;
}

async function requireCompanyAdmin(request: FastifyRequest, reply: FastifyReply) {
  const user = await currentUser(request);
  if (!user) {
    reply.code(401).send({ error: "Not signed in" });
    return null;
  }
  if (user.role === "admin") return user;
  const adminRole = await db.userRole.findFirst({
    where: { user_id: user.id, role: { key: "company_admin" } },
    select: { role_id: true }
  });
  if (!adminRole) {
    reply.code(403).send({ error: "Company administrator access required" });
    return null;
  }
  return user;
}

/** Stores a new refresh token (a new family unless one is given) and sets both cookies. */
async function startSession(request: FastifyRequest, reply: FastifyReply, user: UserRow, familyId: string = randomUUID()) {
  const refreshToken = newRefreshToken();
  const created = await db.refreshToken.create({
    data: {
      user_id: user.id,
      family_id: familyId,
      token_hash: hashToken(refreshToken),
      expires_at: new Date(Date.now() + refreshTtlMs),
      user_agent: request.headers["user-agent"]?.slice(0, 300) ?? null,
      ip_address: request.ip
    },
    select: { id: true }
  });
  const accessToken = await tokens.signAccessToken({ sub: user.id, role: user.role, email: user.email });
  setSessionCookies(reply, accessToken, refreshToken);
  return created.id;
}

app.get("/health", async () => ({ status: "ok", service: "auth-service" }));
app.get("/ready", async (_request, reply) => {
  try {
    await db.$queryRawUnsafe("SELECT 1");
    return { status: "ready", service: "auth-service" };
  } catch {
    return reply.code(503).send({ status: "not_ready", service: "auth-service" });
  }
});

// Called by nginx before every /api/<service> request. Only checks the token signature and
// expiry (no database call); deactivated users lose access when their access token expires.
app.get("/verify", async (request, reply) => {
  const claims = await accessClaims(request);
  if (!claims) return reply.code(401).send();
  return reply
    .header(INTERNAL_HEADERS.userId, claims.sub)
    .header(INTERNAL_HEADERS.userRole, claims.role)
    .code(204)
    .send();
});

app.post("/login", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
  const parsed = loginSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Enter a valid email and password" });
  const { email, password } = parsed.data;

  const user = await db.user.findUnique({ where: { email } });
  if (user?.locked_until && user.locked_until > new Date()) {
    return reply.code(429).send({ error: "Too many failed attempts. Try again in a few minutes." });
  }

  // Always runs bcrypt, so an unknown email takes as long as a wrong password.
  const passwordOk = await verifyPassword(password, user?.password_hash);
  if (!user || !passwordOk || !user.is_active) {
    if (user) {
      const failures = user.failed_login_count + 1;
      const lock = failures >= MAX_FAILED_LOGINS;
      await db.user.update({
        where: { id: user.id },
        data: {
          failed_login_count: lock ? 0 : failures,
          locked_until: lock ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : user.locked_until
        }
      });
      if (lock) request.log.warn({ userId: user.id }, "Account locked after repeated failed logins");
    }
    return reply.code(401).send({ error: "Invalid email or password" });
  }

  await db.user.update({
    where: { id: user.id },
    data: {
      failed_login_count: 0,
      locked_until: null,
      last_login_at: new Date(),
      // Hashes copied from Supabase Auth use a lower bcrypt cost; upgrade them now.
      ...(user.password_hash && needsRehash(user.password_hash) ? { password_hash: await hashPassword(password) } : {})
    }
  });

  await startSession(request, reply, user);
  return { user: publicUser(user) };
});

app.get("/session", async (request, reply) => {
  const user = await currentUser(request);
  if (!user) return reply.code(401).send({ error: "Not signed in" });
  return publicUser(user);
});

app.post("/refresh", async (request, reply) => {
  const presented = request.cookies[REFRESH_COOKIE];
  if (!presented) return reply.code(401).send({ error: "Not signed in" });

  const stored = await db.refreshToken.findUnique({
    where: { token_hash: hashToken(presented) },
    include: { user: true }
  });
  if (!stored) {
    clearSessionCookies(reply);
    return reply.code(401).send({ error: "Not signed in" });
  }

  if (stored.revoked_at) {
    if (stored.replaced_by && Date.now() - stored.revoked_at.getTime() < ROTATION_GRACE_MS) {
      // Another tab refreshed a moment ago and the browser already has the new cookies.
      return reply.code(409).send({ error: "Session was just refreshed, retry" });
    }
    // A rotated-out token came back: assume it was stolen and end that whole session.
    await db.refreshToken.updateMany({
      where: { family_id: stored.family_id, revoked_at: null },
      data: { revoked_at: new Date() }
    });
    request.log.warn({ userId: stored.user_id, familyId: stored.family_id }, "Refresh token reuse detected");
    clearSessionCookies(reply);
    return reply.code(401).send({ error: "Session expired, sign in again" });
  }

  if (stored.expires_at <= new Date() || !stored.user.is_active || stored.user.password_changed_at > stored.created_at) {
    await db.refreshToken.update({ where: { id: stored.id }, data: { revoked_at: new Date() } });
    clearSessionCookies(reply);
    return reply.code(401).send({ error: "Session expired, sign in again" });
  }

  // Claim the token. If a parallel request claimed it first, that request rotates it.
  const claimed = await db.refreshToken.updateMany({
    where: { id: stored.id, revoked_at: null },
    data: { revoked_at: new Date() }
  });
  if (claimed.count === 0) return reply.code(409).send({ error: "Session was just refreshed, retry" });

  const nextId = await startSession(request, reply, stored.user, stored.family_id);
  await db.refreshToken.update({ where: { id: stored.id }, data: { replaced_by: nextId } });
  return { user: publicUser(stored.user) };
});

app.post("/logout", async (request, reply) => {
  const presented = request.cookies[REFRESH_COOKIE];
  if (presented) {
    const stored = await db.refreshToken.findUnique({ where: { token_hash: hashToken(presented) } });
    if (stored) {
      await db.refreshToken.updateMany({
        where: { family_id: stored.family_id, revoked_at: null },
        data: { revoked_at: new Date() }
      });
    }
  }
  clearSessionCookies(reply);
  return reply.code(204).send();
});

const companyUserCreateSchema = z.object({
  email: z.string().trim().toLowerCase().max(320).pipe(z.email()),
  full_name: z.string().trim().max(200),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  role_key: z.string().trim().min(1).max(100).default("member"),
  project_id: z.uuid().optional(),
  project_role_key: z.string().trim().min(1).max(100).optional(),
  worker_id: z.uuid().optional()
}).refine((value) => !value.project_id || value.project_role_key, "Choose a job role for the project");
const personLinkSchema = z.object({ worker_id: z.uuid().nullable() });

type Person = { worker_id: string; employee_no: string; name: string };
async function peopleOf(userIds: string[]) {
  if (userIds.length === 0) return new Map<string, Person>();
  const rows = await db.$queryRaw<Array<Person & { user_id: string }>>(Prisma.sql`
    select id as worker_id, employee_no, name, user_id from public.company_workers where user_id in (${Prisma.join(userIds.map((id) => Prisma.sql`${id}::uuid`))})`);
  return new Map(rows.map(({ user_id, ...person }) => [user_id, person]));
}
async function withPerson<T extends { id: string }>(users: T[]) {
  const people = await peopleOf(users.map((user) => user.id));
  return users.map((user) => ({ ...user, person: people.get(user.id) ?? null }));
}
const companyUserInclude = {
  user_roles: { include: { role: { select: { id: true, key: true, name: true, scope: true } } } },
  memberships: { orderBy: { created_at: "asc" }, select: { id: true, project_id: true, project: { select: { name: true } }, role_ref: { select: { key: true, name: true } } } }
} as const;
const companyUserUpdateSchema = z.object({
  full_name: z.string().trim().max(200).optional(),
  is_active: z.boolean().optional(),
  role_key: z.string().trim().min(1).max(100).optional()
}).refine((value) => Object.keys(value).length > 0, "Provide at least one field");
const resetPasswordSchema = z.object({
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH)
});
const userIdParamsSchema = z.object({ id: z.uuid() });

function publicCompanyUser(user: {
  id: string;
  email: string;
  full_name: string;
  role: string;
  is_active: boolean;
  failed_login_count: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
  user_roles: Array<{ role: { id: string; key: string; name: string; scope: string } }>;
  memberships: Array<{ id: string; project_id: string; project: { name: string }; role_ref: { key: string; name: string } | null }>;
}) {
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    role: user.role,
    is_active: user.is_active,
    failed_login_count: user.failed_login_count,
    locked_until: user.locked_until,
    last_login_at: user.last_login_at,
    created_at: user.created_at,
    updated_at: user.updated_at,
    company_roles: user.user_roles.filter(({ role }) => role.scope === "company").map(({ role }) => ({ id: role.id, key: role.key, name: role.name })),
    projects: user.memberships.map((membership) => ({
      membership_id: membership.id,
      project_id: membership.project_id,
      project_name: membership.project.name,
      role_key: membership.role_ref?.key ?? null,
      role_name: membership.role_ref?.name ?? null
    }))
  };
}

app.get("/admin/roles", async (request, reply) => {
  if (!await requireCompanyAdmin(request, reply)) return;
  return db.role.findMany({
    where: { scope: "company" },
    orderBy: { name: "asc" },
    select: { id: true, key: true, name: true, system: true }
  });
});

const permissionKey = z.string().regex(/^[a-z][a-z0-9_]*\.(view|create|edit|delete|approve|admin)$/);
const jobIdParamsSchema = z.object({ id: z.string().uuid() });
const jobPermissionsSchema = z.object({ permissions: z.array(permissionKey).max(500) });
const jobNameSchema = z.object({ name: z.string().trim().min(2).max(80) });

async function projectJob(id: string) {
  return db.role.findFirst({ where: { id, scope: "project" }, select: { id: true, key: true, name: true, system: true } });
}

async function logJobChange(tx: Prisma.TransactionClient, input: { roleId: string | null; roleName: string; change: string; added?: string[]; removed?: string[]; note?: string; actorId: string }) {
  await tx.$executeRaw(Prisma.sql`
    insert into public.role_changes (role_id, role_name, change, added, removed, note, actor_id)
    values (${input.roleId}::uuid, ${input.roleName}, ${input.change}, ${input.added ?? []}::text[], ${input.removed ?? []}::text[], ${input.note ?? ""}, ${input.actorId}::uuid)`);
}

app.get("/admin/jobs", async (request, reply) => {
  if (!await requireCompanyAdmin(request, reply)) return;
  const [roles, counts, defaults] = await Promise.all([
    db.role.findMany({ where: { scope: "project" }, orderBy: { name: "asc" }, select: { id: true, key: true, name: true, system: true, permissions: { select: { permission: true } } } }),
    db.$queryRaw<Array<{ role_id: string; people: number; projects: number }>>(Prisma.sql`
      select role_id, count(distinct user_id)::int as people, count(distinct project_id)::int as projects
      from public.project_memberships where role_id is not null group by role_id`),
    db.$queryRaw<Array<{ role_id: string; permission: string }>>(Prisma.sql`select role_id, permission from public.role_permission_defaults`)
  ]);
  return roles.map((role) => {
    const permissions = role.permissions.map(({ permission }) => permission).sort();
    const standard = defaults.filter((row) => row.role_id === role.id).map((row) => row.permission).sort();
    const count = counts.find((row) => row.role_id === role.id);
    return {
      id: role.id, key: role.key, name: role.name, system: role.system, permissions,
      people: count?.people ?? 0, projects: count?.projects ?? 0,
      changed: role.system && standard.length > 0 && standard.join(",") !== permissions.join(",")
    };
  });
});

app.get("/admin/jobs/history", async (request, reply) => {
  if (!await requireCompanyAdmin(request, reply)) return;
  const query = z.object({ role_id: z.string().uuid().optional() }).safeParse(request.query);
  if (!query.success) return reply.code(400).send({ error: "Invalid job" });
  return db.$queryRaw(Prisma.sql`
    select c.id, c.role_id, c.role_name, c.change, c.added, c.removed, c.note, c.created_at, coalesce(u.full_name, u.email, '') as changed_by
    from public.role_changes c left join public.users u on u.id = c.actor_id
    ${query.data.role_id ? Prisma.sql`where c.role_id = ${query.data.role_id}::uuid` : Prisma.empty}
    order by c.created_at desc limit 200`);
});

app.put("/admin/jobs/:id/permissions", async (request, reply) => {
  const admin = await requireCompanyAdmin(request, reply);
  if (!admin) return;
  const params = jobIdParamsSchema.safeParse(request.params);
  const parsed = jobPermissionsSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid permissions" });
  const job = await projectJob(params.data.id);
  if (!job) return reply.code(404).send({ error: "Job not found" });
  const next = [...new Set(parsed.data.permissions)];
  const current = (await db.rolePermission.findMany({ where: { role_id: job.id }, select: { permission: true } })).map(({ permission }) => permission);
  const added = next.filter((permission) => !current.includes(permission)).sort();
  const removed = current.filter((permission) => !next.includes(permission)).sort();
  if (added.length === 0 && removed.length === 0) return { added, removed };
  await db.$transaction(async (tx) => {
    if (removed.length) await tx.rolePermission.deleteMany({ where: { role_id: job.id, permission: { in: removed } } });
    if (added.length) await tx.rolePermission.createMany({ data: added.map((permission) => ({ role_id: job.id, permission })), skipDuplicates: true });
    await logJobChange(tx, { roleId: job.id, roleName: job.name, change: "Changed", added, removed, actorId: admin.id });
  });
  return { added, removed };
});

app.post("/admin/jobs/:id/reset", async (request, reply) => {
  const admin = await requireCompanyAdmin(request, reply);
  if (!admin) return;
  const params = jobIdParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid job" });
  const job = await projectJob(params.data.id);
  if (!job) return reply.code(404).send({ error: "Job not found" });
  if (!job.system) return reply.code(400).send({ error: "Only standard jobs can be reset. A copied job has no standard settings." });
  const standard = (await db.$queryRaw<Array<{ permission: string }>>(Prisma.sql`select permission from public.role_permission_defaults where role_id = ${job.id}::uuid`)).map(({ permission }) => permission);
  if (standard.length === 0) return reply.code(400).send({ error: "No standard settings are stored for this job." });
  const current = (await db.rolePermission.findMany({ where: { role_id: job.id }, select: { permission: true } })).map(({ permission }) => permission);
  const added = standard.filter((permission) => !current.includes(permission)).sort();
  const removed = current.filter((permission) => !standard.includes(permission)).sort();
  await db.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { role_id: job.id } });
    await tx.rolePermission.createMany({ data: standard.map((permission) => ({ role_id: job.id, permission })) });
    await logJobChange(tx, { roleId: job.id, roleName: job.name, change: "Reset", added, removed, actorId: admin.id });
  });
  return { added, removed };
});

app.post("/admin/jobs/:id/copy", async (request, reply) => {
  const admin = await requireCompanyAdmin(request, reply);
  if (!admin) return;
  const params = jobIdParamsSchema.safeParse(request.params);
  const parsed = jobNameSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Give the new job a name (2 to 80 letters)." });
  const job = await projectJob(params.data.id);
  if (!job) return reply.code(404).send({ error: "Job not found" });
  if (await db.role.findFirst({ where: { scope: "project", name: { equals: parsed.data.name, mode: "insensitive" } }, select: { id: true } })) {
    return reply.code(409).send({ error: "A job with this name already exists." });
  }
  const permissions = (await db.rolePermission.findMany({ where: { role_id: job.id }, select: { permission: true } })).map(({ permission }) => permission);
  const created = await db.$transaction(async (tx) => {
    const role = await tx.role.create({ data: { key: `job_${randomUUID().replaceAll("-", "").slice(0, 12)}`, name: parsed.data.name, scope: "project", system: false }, select: { id: true, key: true, name: true } });
    if (permissions.length) await tx.rolePermission.createMany({ data: permissions.map((permission) => ({ role_id: role.id, permission })) });
    await logJobChange(tx, { roleId: role.id, roleName: role.name, change: "Copied", added: permissions.sort(), note: `Copied from ${job.name}`, actorId: admin.id });
    return role;
  });
  return reply.code(201).send(created);
});

app.patch("/admin/jobs/:id", async (request, reply) => {
  const admin = await requireCompanyAdmin(request, reply);
  if (!admin) return;
  const params = jobIdParamsSchema.safeParse(request.params);
  const parsed = jobNameSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Give the job a name (2 to 80 letters)." });
  const job = await projectJob(params.data.id);
  if (!job) return reply.code(404).send({ error: "Job not found" });
  if (job.system) return reply.code(400).send({ error: "Standard jobs keep their names. Copy the job to make one with a new name." });
  if (await db.role.findFirst({ where: { scope: "project", id: { not: job.id }, name: { equals: parsed.data.name, mode: "insensitive" } }, select: { id: true } })) {
    return reply.code(409).send({ error: "A job with this name already exists." });
  }
  await db.$transaction(async (tx) => {
    await tx.role.update({ where: { id: job.id }, data: { name: parsed.data.name } });
    await logJobChange(tx, { roleId: job.id, roleName: parsed.data.name, change: "Renamed", note: `Was ${job.name}`, actorId: admin.id });
  });
  return { id: job.id, name: parsed.data.name };
});

app.delete("/admin/jobs/:id", async (request, reply) => {
  const admin = await requireCompanyAdmin(request, reply);
  if (!admin) return;
  const params = jobIdParamsSchema.safeParse(request.params);
  if (!params.success) return reply.code(400).send({ error: "Invalid job" });
  const job = await projectJob(params.data.id);
  if (!job) return reply.code(404).send({ error: "Job not found" });
  if (job.system) return reply.code(400).send({ error: "Standard jobs cannot be deleted." });
  const inUse = await db.projectMembership.count({ where: { role_id: job.id } });
  if (inUse > 0) return reply.code(409).send({ error: `${inUse} ${inUse === 1 ? "person has" : "people have"} this job. Give them another job first.` });
  await db.$transaction(async (tx) => {
    await logJobChange(tx, { roleId: null, roleName: job.name, change: "Deleted", actorId: admin.id });
    await tx.role.delete({ where: { id: job.id } });
  });
  return reply.code(204).send();
});

app.get("/admin/users", async (request, reply) => {
  if (!await requireCompanyAdmin(request, reply)) return;
  const users = await db.user.findMany({
    orderBy: [{ full_name: "asc" }, { email: "asc" }],
    include: companyUserInclude
  });
  return withPerson(users.map(publicCompanyUser));
});

app.put("/admin/users/:id/person", async (request, reply) => {
  if (!await requireCompanyAdmin(request, reply)) return;
  const params = userIdParamsSchema.safeParse(request.params);
  const parsed = personLinkSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid person" });
  const user = await db.user.findUnique({ where: { id: params.data.id }, select: { id: true } });
  if (!user) return reply.code(404).send({ error: "Login not found" });
  if (parsed.data.worker_id) {
    const taken = await db.$queryRaw<Array<{ user_id: string | null }>>(Prisma.sql`select user_id from public.company_workers where id = ${parsed.data.worker_id}::uuid`);
    if (!taken[0]) return reply.code(404).send({ error: "Person not found" });
    if (taken[0].user_id && taken[0].user_id !== params.data.id) return reply.code(409).send({ error: "This person already has another login" });
  }
  await db.$transaction([
    db.$executeRaw(Prisma.sql`update public.company_workers set user_id = null where user_id = ${params.data.id}::uuid`),
    ...(parsed.data.worker_id ? [db.$executeRaw(Prisma.sql`update public.company_workers set user_id = ${params.data.id}::uuid where id = ${parsed.data.worker_id}::uuid`)] : [])
  ]);
  const [result] = await withPerson([publicCompanyUser(await db.user.findUniqueOrThrow({ where: { id: params.data.id }, include: companyUserInclude }))]);
  return result;
});

app.post("/admin/users", async (request, reply) => {
  if (!await requireCompanyAdmin(request, reply)) return;
  const parsed = companyUserCreateSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid user" });
  const existing = await db.user.findUnique({ where: { email: parsed.data.email }, select: { id: true } });
  if (existing) return reply.code(409).send({ error: "A user with this email already exists" });

  const roleKey = parsed.data.role_key;
  const role = roleKey === "member" ? null : await db.role.findUnique({ where: { key: roleKey }, select: { id: true, key: true, scope: true } });
  if (roleKey !== "member" && (!role || role.scope !== "company")) {
    return reply.code(400).send({ error: "Invalid company role" });
  }
  const projectRole = parsed.data.project_role_key
    ? await db.role.findUnique({ where: { key: parsed.data.project_role_key }, select: { id: true, key: true, scope: true } })
    : null;
  if (parsed.data.project_id) {
    if (!projectRole || projectRole.scope !== "project") return reply.code(400).send({ error: "Invalid job role" });
    const project = await db.project.findUnique({ where: { id: parsed.data.project_id }, select: { id: true } });
    if (!project) return reply.code(400).send({ error: "Project not found" });
  }
  if (parsed.data.worker_id) {
    const person = await db.$queryRaw<Array<{ user_id: string | null }>>(Prisma.sql`select user_id from public.company_workers where id = ${parsed.data.worker_id}::uuid`);
    if (!person[0]) return reply.code(400).send({ error: "Person not found" });
    if (person[0].user_id) return reply.code(409).send({ error: "This person already has a login" });
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const user = await db.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        email: parsed.data.email,
        full_name: parsed.data.full_name,
        role: roleKey === "company_admin" ? "admin" : "member",
        password_hash: passwordHash
      }
    });
    if (role) await tx.userRole.create({ data: { user_id: created.id, role_id: role.id } });
    if (parsed.data.project_id && projectRole) {
      const legacy = projectRole.key === "project_manager" ? "manager" : projectRole.key === "viewer" ? "viewer" : "contributor";
      await tx.projectMembership.create({ data: { project_id: parsed.data.project_id, user_id: created.id, role: legacy, role_id: projectRole.id } });
    }
    if (parsed.data.worker_id) await tx.$executeRaw(Prisma.sql`update public.company_workers set user_id = ${created.id}::uuid where id = ${parsed.data.worker_id}::uuid`);
    return tx.user.findUniqueOrThrow({
      where: { id: created.id },
      include: companyUserInclude
    });
  });
  const [result] = await withPerson([publicCompanyUser(user)]);
  return reply.code(201).send(result);
});

app.patch("/admin/users/:id", async (request, reply) => {
  const admin = await requireCompanyAdmin(request, reply);
  if (!admin) return;
  const params = userIdParamsSchema.safeParse(request.params);
  const parsed = companyUserUpdateSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid user update" });
  if (params.data.id === admin.id && (parsed.data.role_key !== undefined || parsed.data.is_active === false)) {
    return reply.code(403).send({ error: "You cannot change your own role or deactivate yourself. Ask another company admin." });
  }

  let roleId: string | null = null;
  if (parsed.data.role_key) {
    if (parsed.data.role_key === "member") roleId = null;
    else {
      const role = await db.role.findUnique({ where: { key: parsed.data.role_key }, select: { id: true, scope: true } });
      if (!role || role.scope !== "company") return reply.code(400).send({ error: "Invalid company role" });
      roleId = role.id;
    }
  }

  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: params.data.id },
      data: {
        ...(parsed.data.full_name !== undefined ? { full_name: parsed.data.full_name } : {}),
        ...(parsed.data.is_active !== undefined ? { is_active: parsed.data.is_active } : {}),
        ...(parsed.data.role_key !== undefined ? { role: parsed.data.role_key === "company_admin" ? "admin" : "member" } : {})
      }
    });
    if (parsed.data.role_key) {
      const companyRoles = await tx.role.findMany({ where: { scope: "company" }, select: { id: true } });
      await tx.userRole.deleteMany({ where: { user_id: params.data.id, role_id: { in: companyRoles.map(({ id }) => id) } } });
      if (roleId) await tx.userRole.create({ data: { user_id: params.data.id, role_id: roleId } });
    }
  });

  const user = await db.user.findUniqueOrThrow({
    where: { id: params.data.id },
    include: companyUserInclude
  });
  if (parsed.data.is_active === false) {
    await db.refreshToken.updateMany({ where: { user_id: params.data.id, revoked_at: null }, data: { revoked_at: new Date() } });
  }
  const [result] = await withPerson([publicCompanyUser(user)]);
  return result;
});

app.post("/admin/users/:id/reset-password", async (request, reply) => {
  if (!await requireCompanyAdmin(request, reply)) return;
  const params = userIdParamsSchema.safeParse(request.params);
  const parsed = resetPasswordSchema.safeParse(request.body);
  if (!params.success || !parsed.success) return reply.code(400).send({ error: "Invalid password" });
  const passwordHash = await hashPassword(parsed.data.password);
  await db.$transaction([
    db.user.update({
      where: { id: params.data.id },
      data: { password_hash: passwordHash, password_changed_at: new Date(), failed_login_count: 0, locked_until: null }
    }),
    db.refreshToken.updateMany({ where: { user_id: params.data.id, revoked_at: null }, data: { revoked_at: new Date() } })
  ]);
  return { status: "password_reset" };
});

app.post("/change-password", async (request, reply) => {
  const user = await currentUser(request);
  if (!user) return reply.code(401).send({ error: "Not signed in" });

  const parsed = changePasswordSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid password" });
  if (!(await verifyPassword(parsed.data.current_password, user.password_hash))) {
    return reply.code(400).send({ error: "Current password is incorrect" });
  }

  const newHash = await hashPassword(parsed.data.new_password);
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { password_hash: newHash, password_changed_at: new Date() } }),
    db.refreshToken.updateMany({ where: { user_id: user.id, revoked_at: null }, data: { revoked_at: new Date() } })
  ]);

  await startSession(request, reply, user);
  return { user: publicUser(user) };
});

// Delete refresh tokens that expired more than a day ago.
const cleanup = setInterval(() => {
  db.refreshToken
    .deleteMany({ where: { expires_at: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } })
    .catch((err: unknown) => app.log.error({ err }, "Refresh token cleanup failed"));
}, 60 * 60 * 1000);
cleanup.unref();

app.addHook("onClose", async () => {
  clearInterval(cleanup);
  await db.$disconnect();
});

try {
  await app.ready();
  await new Promise<void>((resolve, reject) => {
    app.server.once("error", reject);
    app.server.listen({ port: env.AUTH_PORT, host: env.AUTH_HOST }, resolve);
  });
  console.log("auth-service started");
} catch (error) {
  if (error instanceof Error && "code" in error && error.code === "EADDRINUSE") {
    if (await authServiceIsHealthy()) process.exit(0);
    console.error(`auth-service already running on port ${env.AUTH_PORT}`);
  } else {
    console.error("auth-service failed to start");
  }
  process.exit(1);
}
