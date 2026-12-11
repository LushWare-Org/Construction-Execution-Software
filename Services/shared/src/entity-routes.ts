import { z } from "zod";
import { Prisma } from "./generated/prisma/client.js";
import type { Db } from "./db.js";
import { ENTITY_KEYS, entitiesOf, entity, type EntityField, type EntityKey, type ServiceName } from "./entities/index.js";
import { permissionFor } from "./permissions.js";
import type { Service } from "./service.js";

export type EntityRow = Record<string, unknown> & { id: string; project_id: string; status: string };
type Client = Db | Prisma.TransactionClient;

export interface EntityListOptions {
  limit: number;
  cursor?: string;
  sort: string;
  direction: "asc" | "desc";
  q?: string;
  filters: Record<string, unknown>;
}

export interface EntityListPage {
  items: EntityRow[];
  next_cursor: string | null;
}

export interface EntityStore {
  list(projectId: string, options: EntityListOptions): Promise<EntityListPage>;
  find(projectId: string, id: string): Promise<EntityRow | null>;
  create(data: Record<string, unknown>): Promise<EntityRow>;
  update(id: string, data: Record<string, unknown>): Promise<EntityRow>;
  remove(id: string): Promise<void>;
  lock(id: string): Promise<void>;
}

interface Delegate {
  findMany(args: object): Promise<EntityRow[]>;
  findFirst(args: object): Promise<EntityRow | null>;
  create(args: object): Promise<EntityRow>;
  update(args: object): Promise<EntityRow>;
  delete(args: object): Promise<EntityRow>;
}

function listWhere(key: EntityKey, projectId: string, options: EntityListOptions) {
  const definition = entity(key);
  const filters = Object.fromEntries(Object.entries(options.filters).map(([name, value]) => {
    const field = definition.fields.find((item) => item.key === name);
    if (field?.type === "number" || field?.type === "money") return [name, Number(value)];
    return [name, value];
  }));
  const searchFields = definition.fields.filter((field) => field.type === "text" || field.type === "longtext" || field.type === "select");
  return {
    project_id: projectId,
    ...filters,
    ...(options.q ? { OR: searchFields.map((field) => ({ [field.key]: { contains: options.q, mode: "insensitive" } })) } : {})
  };
}

export function storeOf(client: Client, key: EntityKey): EntityStore {
  const definition = entity(key);
  const delegate = (client as unknown as Record<string, Delegate>)[definition.model];
  return {
    list: async (projectId, options) => {
      if (options.cursor && !await delegate.findFirst({ where: { id: options.cursor, project_id: projectId }, select: { id: true } })) {
        throw new EntityError(400, "Invalid cursor");
      }
      const rows = await delegate.findMany({
        where: listWhere(key, projectId, options),
        orderBy: [{ [options.sort]: options.direction }, { id: options.direction }],
        take: options.limit + 1,
        ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {})
      });
      const hasMore = rows.length > options.limit;
      const items = hasMore ? rows.slice(0, options.limit) : rows;
      return { items, next_cursor: hasMore ? items.at(-1)?.id ?? null : null };
    },
    find: (projectId, id) => delegate.findFirst({ where: { id, project_id: projectId } }),
    create: (data) => delegate.create({ data }),
    update: (id, data) => delegate.update({ where: { id }, data }),
    remove: async (id) => { await delegate.delete({ where: { id } }); },
    lock: async (id) => { await client.$executeRawUnsafe(`select 1 from public.${definition.table} where id = $1::uuid for update`, id); }
  };
}

const roundMoney = (value: number) => Math.round(value * 100) / 100;

function fieldSchema(field: EntityField) {
  switch (field.type) {
    case "number": return z.number().finite().min(0).max(field.max ?? 1e12);
    case "money": return z.number().finite().min(0).max(1e12).transform(roundMoney);
    case "date": return z.iso.date();
    case "select": return field.lookup
      ? z.string().trim().min(1).max(100)
      : z.enum(field.options as [string, ...string[]]);
    case "ref": return z.uuid();
    case "longtext": return z.string().trim().max(1000);
    default: return z.string().trim().min(1).max(field.max ?? 200);
  }
}

function buildSchemas(key: EntityKey) {
  const definition = entity(key);
  const status = z.enum(definition.statuses.map((item) => item.value) as [string, ...string[]]);
  const create: Record<string, z.ZodType> = { status: status.default(definition.statuses[0].value) };
  const update: Record<string, z.ZodType> = { status: status.optional() };
  for (const field of definition.fields) {
    const schema = fieldSchema(field);
    create[field.key] = field.required ? schema : schema.nullable().optional();
    update[field.key] = field.required ? schema.optional() : schema.nullable().optional();
  }
  return {
    create: z.strictObject(create),
    update: z.strictObject(update).refine((value) => Object.keys(value).length > 0, "Provide at least one field to update")
  };
}

export const entitySchemas = Object.fromEntries(ENTITY_KEYS.map((key) => [key, buildSchemas(key)])) as Record<EntityKey, ReturnType<typeof buildSchemas>>;

const fieldOf = (key: EntityKey, name: string) => entity(key).fields.find((field) => field.key === name);

function toData(key: EntityKey, input: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(input).map(([name, value]) => {
    const type = fieldOf(key, name)?.type;
    if (type === "date") return [name, value ? new Date(`${value}T00:00:00.000Z`) : null];
    if (type === "longtext") return [name, value ?? ""];
    return [name, value];
  }));
}

export function formatNumberingPattern(pattern: string, value: number, date = new Date()) {
  const width = pattern.match(/\{(0+)\}/)?.[1].length ?? 0;
  return pattern
    .replace("{YYYY}", String(date.getUTCFullYear()))
    .replace("{YY}", String(date.getUTCFullYear()).slice(-2))
    .replace("{MM}", String(date.getUTCMonth() + 1).padStart(2, "0"))
    .replace("{DD}", String(date.getUTCDate()).padStart(2, "0"))
    .replace(/\{0+\}/, String(value).padStart(width, "0"));
}

async function applyNumbering(client: Client, key: EntityKey, input: Record<string, unknown>) {
  const numbering = entity(key).numbering;
  if (!numbering || typeof input[numbering.field] === "string") return input;
  const year = new Date().getUTCFullYear();
  const rows = await client.$queryRaw<Array<{ pattern: string; value: bigint }>>(Prisma.sql`
    update public.numbering_sequences
    set next_value = case
      when reset_policy = 'yearly' and reset_year is distinct from ${year} then 2
      else next_value + 1
    end,
    reset_year = case when reset_policy = 'yearly' then ${year} else reset_year end
    where key = ${numbering.key}
    returning pattern, (next_value - 1)::bigint as value
  `);
  const sequence = rows[0];
  if (!sequence) throw new EntityError(409, `Numbering sequence ${numbering.key} is not configured`);
  return { ...input, [numbering.field]: formatNumberingPattern(sequence.pattern, Number(sequence.value)) };
}

export function serializeEntity(key: EntityKey, row: EntityRow): EntityRow {
  const result: EntityRow = { ...row };
  for (const field of entity(key).fields) {
    const value = row[field.key];
    if (value instanceof Prisma.Decimal) result[field.key] = value.toNumber();
    else if (field.type === "date" && value instanceof Date) result[field.key] = value.toISOString().slice(0, 10);
    else if (value === undefined) result[field.key] = field.type === "longtext" ? "" : null;
  }
  return result;
}

async function serializeEntityList(client: Client, key: EntityKey, projectId: string, rows: EntityRow[]): Promise<EntityRow[]> {
  return Promise.all(rows.map(async (row) => {
    const result = serializeEntity(key, row);
    for (const field of entity(key).fields) {
      const refId = row[field.key];
      if (field.type !== "ref" || typeof refId !== "string") continue;
      const target = await storeOf(client, field.ref as EntityKey).find(projectId, refId);
      result[field.key] = target ? { id: target.id, label: await entityLabel(client, field.ref as EntityKey, target) } : { id: refId, label: "Removed" };
    }
    return result;
  }));
}

function snapshot(key: EntityKey, row: EntityRow) {
  return Object.fromEntries(["status", ...entity(key).fields.map((field) => field.key)].map((name) => [name, row[name] ?? null]));
}

export async function entityLabel(client: Client, key: EntityKey, row: EntityRow): Promise<string> {
  const definition = entity(key);
  const labelField = fieldOf(key, definition.labelKey);
  if (labelField?.type !== "ref") return String(row[definition.labelKey] ?? "");
  const refKey = labelField.ref as EntityKey;
  const target = await storeOf(client, refKey).find(row.project_id, String(row[labelField.key]));
  const name = target ? await entityLabel(client, refKey, target) : "Removed";
  const dateField = definition.fields.find((field) => field.type === "date" && field.required);
  const date = dateField && row[dateField.key];
  return date ? `${name} · ${date instanceof Date ? date.toISOString().slice(0, 10) : date}` : name;
}

export class EntityError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}

async function checkRefs(client: Client, key: EntityKey, projectId: string, input: Record<string, unknown>) {
  for (const field of entity(key).fields) {
    const value = input[field.key];
    if (field.type !== "ref" || typeof value !== "string") continue;
    if (!await storeOf(client, field.ref as EntityKey).find(projectId, value)) throw new EntityError(400, `${field.label} not found in this project`);
  }
}

async function checkLookups(client: Client, key: EntityKey, input: Record<string, unknown>) {
  for (const field of entity(key).fields) {
    const value = input[field.key];
    if (field.type !== "select" || !field.lookup || typeof value !== "string") continue;
    const item = await client.lookupItem.findFirst({
      where: { active: true, value, list: { key: field.lookup } },
      select: { id: true }
    });
    if (!item) throw new EntityError(400, `${field.label} is not a valid option`);
  }
}

function checkDateOrder(key: EntityKey, values: Record<string, unknown>) {
  const order = entity(key).dateOrder;
  if (!order) return;
  const [first, second] = order.map((name) => values[name]);
  if (first && second && String(second) < String(first)) {
    throw new EntityError(400, `${fieldOf(key, order[1])?.label} must be on or after ${fieldOf(key, order[0])?.label}`);
  }
}

function friendlyError(key: EntityKey, error: unknown): unknown {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return error;
  const definition = entity(key);
  if (error.code === "P2002") {
    const unique = definition.fields.filter((field) => field.unique).map((field) => field.label.toLowerCase()).join(" / ");
    return new EntityError(409, `A ${definition.recordLabel} with this ${unique || "value"} already exists in this project`);
  }
  if (error.code === "P2003") return new EntityError(409, `This ${definition.recordLabel} is linked to other records, so it cannot be deleted`);
  return error;
}

async function audit(client: Client, key: EntityKey, row: EntityRow, eventType: "created" | "updated" | "deleted", changes: object, actorId: string) {
  await client.auditEvent.create({
    data: {
      project_id: row.project_id, entity: key, entity_id: row.id, entity_label: await entityLabel(client, key, row),
      event_type: eventType, changes: changes as Prisma.InputJsonValue, actor_id: actorId
    }
  });
}

export async function createEntity(client: Client, key: EntityKey, projectId: string, actorId: string, input: Record<string, unknown>) {
  const numbered = await applyNumbering(client, key, input);
  await checkRefs(client, key, projectId, numbered);
  await checkLookups(client, key, numbered);
  checkDateOrder(key, numbered);
  const row = serializeEntity(key, await storeOf(client, key).create({ ...toData(key, numbered), project_id: projectId, created_by: actorId, updated_by: actorId }));
  await audit(client, key, row, "created", snapshot(key, row), actorId);
  return row;
}

async function updateEntity(client: Client, key: EntityKey, projectId: string, actorId: string, id: string, input: Record<string, unknown>) {
  const store = storeOf(client, key);
  await store.lock(id);
  const existing = await store.find(projectId, id);
  if (!existing) throw new EntityError(404, `${entity(key).recordLabel} not found`);
  const before = serializeEntity(key, existing);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [name, value] of Object.entries(input)) {
    const next = value ?? (fieldOf(key, name)?.type === "longtext" ? "" : null);
    if (next !== before[name]) changes[name] = { from: before[name], to: next };
  }
  if (Object.keys(changes).length === 0) return before;
  const patch = Object.fromEntries(Object.keys(changes).map((name) => [name, input[name]]));
  await checkRefs(client, key, projectId, patch);
  await checkLookups(client, key, patch);
  checkDateOrder(key, { ...before, ...patch });
  const updated = serializeEntity(key, await store.update(id, { ...toData(key, patch), updated_by: actorId }));
  await audit(client, key, updated, "updated", changes, actorId);
  return updated;
}

async function deleteEntity(client: Client, key: EntityKey, projectId: string, actorId: string, id: string) {
  const store = storeOf(client, key);
  const existing = await store.find(projectId, id);
  if (!existing) throw new EntityError(404, `${entity(key).recordLabel} not found`);
  const row = serializeEntity(key, existing);
  await audit(client, key, row, "deleted", snapshot(key, row), actorId);
  await store.remove(id);
}

export interface EntitySummary {
  count: number;
  statuses: Record<string, number>;
  totals: Record<string, number>;
}

export async function entitySummary(client: Client, key: EntityKey, projectId: string): Promise<EntitySummary> {
  const definition = entity(key);
  const totalKeys = definition.fields.filter((field) => field.total).map((field) => field.key);
  const summary: EntitySummary = { count: 0, statuses: {}, totals: Object.fromEntries(totalKeys.map((name) => [name, 0])) };
  const delegate = (client as unknown as Record<string, { groupBy(args: object): Promise<Array<{ status: string; _count: { _all: number }; _sum?: Record<string, Prisma.Decimal | number | null> }>> }>)[definition.model];
  const groups = await delegate.groupBy({
    by: ["status"],
    where: { project_id: projectId },
    _count: { _all: true },
    ...(totalKeys.length ? { _sum: Object.fromEntries(totalKeys.map((name) => [name, true])) } : {})
  });
  for (const group of groups) {
    summary.count += group._count._all;
    summary.statuses[group.status] = group._count._all;
    for (const name of totalKeys) summary.totals[name] += Number(group._sum?.[name] ?? 0);
  }
  summary.totals = Object.fromEntries(Object.entries(summary.totals).map(([name, value]) => [name, roundMoney(value)]));
  return summary;
}

const idParamsSchema = z.object({ id: z.uuid() });
const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.uuid().optional(),
  sort: z.string().trim().min(1).max(80).optional(),
  q: z.string().trim().max(200).optional()
}).catchall(z.unknown());
const historyQuerySchema = z.object({
  entity: z.enum(ENTITY_KEYS as [EntityKey, ...EntityKey[]]).optional(),
  entityId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

function parseListOptions(key: EntityKey, query: unknown): EntityListOptions {
  const parsed = listQuerySchema.safeParse(query);
  if (!parsed.success) throw new EntityError(400, "Invalid list query");
  const definition = entity(key);
  const sortValue = parsed.data.sort ?? "-updated_at";
  const direction = sortValue.startsWith("-") ? "desc" : "asc";
  const sort = sortValue.replace(/^[-+]/, "");
  const sortable = new Set(["status", "created_at", "updated_at", ...definition.fields.map((field) => field.key)]);
  if (!sortable.has(sort)) throw new EntityError(400, `Cannot sort by ${sort}`);

  const filters: Record<string, unknown> = {};
  for (const [name, rawValue] of Object.entries(parsed.data)) {
    const match = /^filter\[(.+)]$/.exec(name);
    if (!match) continue;
    const fieldName = match[1];
    const field = definition.fields.find((item) => item.key === fieldName);
    if (fieldName !== "status" && !field) throw new EntityError(400, `Cannot filter by ${fieldName}`);
    if (Array.isArray(rawValue) || rawValue === undefined) throw new EntityError(400, `Invalid filter for ${fieldName}`);
    const schema = fieldName === "status"
      ? z.enum(definition.statuses.map((item) => item.value) as [string, ...string[]])
      : field?.type === "number" || field?.type === "money"
        ? z.coerce.number().finite().min(0).max(field.max ?? 1e12)
        : fieldSchema(field as EntityField);
    const value = schema.safeParse(rawValue);
    if (!value.success) throw new EntityError(400, `Invalid filter for ${fieldName}`);
    filters[fieldName] = value.data;
  }

  return { limit: parsed.data.limit, cursor: parsed.data.cursor, sort, direction, q: parsed.data.q, filters };
}

export function registerEntityRoutes(service: Service, owner: ServiceName) {
  const { app, db, projectContext } = service;
  const keys = entitiesOf(owner);
  if (keys.length === 0) throw new Error(`${service.name}-service owns no entities`);

  for (const key of keys) {
    const definition = entity(key);
    const base = `/projects/:projectId/${definition.path}`;
    const run = async <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => {
      try { return await db.$transaction(work); } catch (error) { throw friendlyError(key, error); }
    };
    const parseId = (params: unknown) => {
      const parsed = idParamsSchema.safeParse(params);
      if (!parsed.success) throw new EntityError(404, `${definition.recordLabel} not found`);
      return parsed.data.id;
    };
    const parseBody = (schema: z.ZodType, body: unknown) => {
      const parsed = schema.safeParse(body);
      if (!parsed.success) throw new EntityError(400, `Invalid ${definition.recordLabel}: ${z.prettifyError(parsed.error)}`);
      return parsed.data as Record<string, unknown>;
    };

    app.get(base, async (request, reply) => {
      const context = await projectContext(request, reply, permissionFor(key, "view"));
      if (!context) return;
      const options = parseListOptions(key, request.query);
      const page = await storeOf(db, key).list(context.projectId, options);
      return { items: await serializeEntityList(db, key, context.projectId, page.items), next_cursor: page.next_cursor };
    });

    app.post(base, async (request, reply) => {
      const context = await projectContext(request, reply, permissionFor(key, "create"));
      if (!context) return;
      const input = parseBody(entitySchemas[key].create, request.body);
      return reply.code(201).send(await run((tx) => createEntity(tx, key, context.projectId, context.userId, input)));
    });

    app.patch(`${base}/:id`, async (request, reply) => {
      const context = await projectContext(request, reply, permissionFor(key, "edit"));
      if (!context) return;
      const id = parseId(request.params);
      const input = parseBody(entitySchemas[key].update, request.body);
      return run((tx) => updateEntity(tx, key, context.projectId, context.userId, id, input));
    });

    app.delete(`${base}/:id`, async (request, reply) => {
      const context = await projectContext(request, reply, permissionFor(key, "delete"));
      if (!context) return;
      const id = parseId(request.params);
      await run((tx) => deleteEntity(tx, key, context.projectId, context.userId, id));
      return reply.code(204).send();
    });
  }

  app.get("/projects/:projectId/history", async (request, reply) => {
    const context = await projectContext(request, reply, "projects.view");
    if (!context) return;
    const query = historyQuerySchema.safeParse(request.query);
    if (!query.success || (query.data.entity && !keys.includes(query.data.entity))) return reply.code(400).send({ error: "Invalid history query" });
    return db.auditEvent.findMany({
      where: {
        project_id: context.projectId,
        entity: query.data.entity ?? { in: keys },
        ...(query.data.entityId ? { entity_id: query.data.entityId } : {})
      },
      orderBy: { created_at: "desc" },
      take: query.data.limit,
      select: { id: true, entity: true, entity_id: true, entity_label: true, event_type: true, changes: true, created_at: true, actor: { select: { email: true, full_name: true } } }
    });
  });
}
