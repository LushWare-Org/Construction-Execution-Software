import { z } from "zod";
import { calculateCriticalPath, DEFAULT_WORK_DAYS, findLoop, Prisma, type LinkType, type Service } from "@cems/shared";

type Client = Service["db"] | Prisma.TransactionClient;

const LINK_TYPES = ["FS", "SS", "FF", "SF"] as const;
const HOLD_TYPES = ["Inspection", "Approval", "Material", "Drawing", "Permit", "Other"] as const;

const linkSchema = z.object({
  predecessor_id: z.uuid(),
  successor_id: z.uuid(),
  link_type: z.enum(LINK_TYPES).default("FS"),
  lag_days: z.number().int().min(-365).max(365).default(0),
  location_id: z.uuid().nullable().optional()
}).refine((value) => value.predecessor_id !== value.successor_id, "An activity cannot depend on itself");
const linkPatchSchema = z.object({
  link_type: z.enum(LINK_TYPES).optional(),
  lag_days: z.number().int().min(-365).max(365).optional(),
  location_id: z.uuid().nullable().optional()
}).refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");

const holdSchema = z.object({
  type: z.enum(HOLD_TYPES),
  description: z.string().trim().min(1).max(1000),
  required_for: z.enum(["start", "finish"]).default("start"),
  due_date: z.iso.date().nullable().optional(),
  source_entity: z.enum(["inspections", "site_issues"]).nullable().optional(),
  source_id: z.uuid().nullable().optional()
}).refine((value) => !value.source_entity === !value.source_id, "Choose both the record type and the record");

const day = (value: Date | string) => new Date(value).toISOString().slice(0, 10);

interface ActivityRow {
  id: string; activity_code: string | null; title: string; start_date: Date; finish_date: Date; duration_days: number | null;
  status: string; percent_complete: Prisma.Decimal | null; responsible: string | null; wbs_node_id: string | null; wbs_label: string | null;
  location_id: string | null; work_orders: number; work_order_percent: number | null;
}
interface LinkRow { id: string; predecessor_id: string; successor_id: string; link_type: LinkType; lag_days: number; location_id: string | null; location_name: string | null }

async function projectWorkDays(client: Client, projectId: string) {
  const rows = await client.$queryRaw<Array<{ work_days: number[] }>>(Prisma.sql`select work_days from public.project_settings where project_id = ${projectId}::uuid`);
  return rows[0]?.work_days?.length ? rows[0].work_days : DEFAULT_WORK_DAYS;
}

async function scheduleData(client: Client, projectId: string) {
  const activities = await client.$queryRaw<ActivityRow[]>(Prisma.sql`
    select activity.id, activity.activity_code, activity.title, activity.start_date, activity.finish_date, activity.duration_days, activity.status,
      activity.percent_complete, activity.responsible, activity.wbs_node_id, activity.location_id,
      case when node.id is null then null else node.code || ' — ' || node.name end as wbs_label,
      count(wo.id)::int as work_orders,
      avg(case
        when wo.status = 'completed' then 1
        when coalesce(wo.planned_quantity, 0) > 0 then least(1, wo.actual_quantity / wo.planned_quantity)
        else 0 end)::float8 as work_order_percent
    from public.schedule_activities activity
    left join public.wbs_nodes node on node.id = activity.wbs_node_id
    left join public.work_orders wo on wo.activity_id = activity.id
    where activity.project_id = ${projectId}::uuid
    group by activity.id, node.id
    order by activity.start_date, activity.activity_code`);
  const links = await client.$queryRaw<LinkRow[]>(Prisma.sql`
    select dep.id, dep.predecessor_id, dep.successor_id, dep.link_type, dep.lag_days, dep.location_id, location.name as location_name
    from public.schedule_dependencies dep left join public.locations location on location.id = dep.location_id
    where dep.project_id = ${projectId}::uuid`);
  return { activities, links, workDays: await projectWorkDays(client, projectId) };
}

const labelOf = (activities: ActivityRow[]) => {
  const names = new Map(activities.map((activity) => [activity.id, `${activity.activity_code ?? ""} ${activity.title}`.trim()]));
  return (id: string) => names.get(id) ?? "Unknown activity";
};

function loopMessage(activities: ActivityRow[], links: Array<{ predecessor_id: string; successor_id: string }>) {
  const loop = findLoop(activities.map((activity) => activity.id), links.map((link) => ({ predecessorId: link.predecessor_id, successorId: link.successor_id })));
  return loop ? `Links form a loop: ${loop.map(labelOf(activities)).join(" → ")}` : null;
}

async function checkLinkLocation(client: Client, projectId: string, predecessor: ActivityRow, successor: ActivityRow, locationId: string | null | undefined) {
  if (locationId === undefined) return predecessor.location_id && predecessor.location_id === successor.location_id ? predecessor.location_id : null;
  if (locationId === null) return null;
  const rows = await client.$queryRaw<Array<{ found: boolean; predecessor_inside: boolean; successor_inside: boolean }>>(Prisma.sql`
    select true as found,
      (${predecessor.location_id}::uuid is null or exists(select 1 from public.locations inner_loc where inner_loc.id = ${predecessor.location_id}::uuid and inner_loc.path operator(public.<@) chosen.path)) as predecessor_inside,
      (${successor.location_id}::uuid is null or exists(select 1 from public.locations inner_loc where inner_loc.id = ${successor.location_id}::uuid and inner_loc.path operator(public.<@) chosen.path)) as successor_inside
    from public.locations chosen where chosen.id = ${locationId}::uuid and chosen.project_id = ${projectId}::uuid`);
  if (!rows[0]) throw new LinkError(400, "Location not found in this project");
  if (!rows[0].predecessor_inside || !rows[0].successor_inside) throw new LinkError(400, "Both activities must be in the chosen location (or a zone inside it)");
  return locationId;
}

class LinkError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function auditLink(client: Client, projectId: string, id: string, label: string, eventType: string, changes: object, actorId: string) {
  await client.auditEvent.create({ data: { project_id: projectId, entity: "schedule_dependencies", entity_id: id, entity_label: label, event_type: eventType, changes: changes as Prisma.InputJsonValue, actor_id: actorId } });
}

export function registerScheduleRoutes(service: Service) {
  const { app, db, projectContext } = service;

  const fail = (reply: { code: (status: number) => { send: (body: unknown) => unknown } }, error: unknown) => {
    if (error instanceof LinkError) return reply.code(error.status).send({ error: error.message });
    throw error;
  };

  app.get("/projects/:projectId/schedule", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.view");
    if (!context) return;
    const { activities, links, workDays } = await scheduleData(db, context.projectId);
    let cpm: ReturnType<typeof calculateCriticalPath> = { activities: [], projectFinish: null };
    let warning: string | null = null;
    try {
      cpm = calculateCriticalPath(
        activities.filter((activity) => activity.status !== "Cancelled").map((activity) => ({
          id: activity.id, start: day(activity.start_date), finish: day(activity.finish_date), durationDays: activity.duration_days ?? undefined
        })),
        links.map((link) => ({ predecessorId: link.predecessor_id, successorId: link.successor_id, type: link.link_type, lagDays: link.lag_days })),
        { workDays }
      );
    } catch (error) {
      warning = loopMessage(activities, links) ?? (error as Error).message;
    }
    const results = new Map(cpm.activities.map((item) => [item.id, item]));
    return {
      project_finish: cpm.projectFinish,
      work_days: workDays,
      warning,
      links,
      activities: activities.map((activity) => ({
        ...activity,
        start_date: day(activity.start_date),
        finish_date: day(activity.finish_date),
        percent_complete: activity.work_orders > 0 ? Math.round((activity.work_order_percent ?? 0) * 1000) / 10 : activity.percent_complete === null ? 0 : Number(activity.percent_complete),
        percent_from_work_orders: activity.work_orders > 0,
        cpm: results.get(activity.id) ?? null
      }))
    };
  });

  app.post("/projects/:projectId/schedule/links", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.edit");
    if (!context) return;
    const parsed = linkSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid link" });
    const input = parsed.data;
    try {
      const row = await db.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`select pg_advisory_xact_lock(hashtext(${`schedule-links:${context.projectId}`}))::text`);
        const { activities, links } = await scheduleData(tx, context.projectId);
        const predecessor = activities.find((activity) => activity.id === input.predecessor_id);
        const successor = activities.find((activity) => activity.id === input.successor_id);
        if (!predecessor || !successor) throw new LinkError(404, "Activity not found");
        if (links.some((link) => link.predecessor_id === input.predecessor_id && link.successor_id === input.successor_id)) throw new LinkError(409, "These activities are already linked");
        const loop = loopMessage(activities, [...links, input]);
        if (loop) throw new LinkError(409, loop);
        const locationId = await checkLinkLocation(tx, context.projectId, predecessor, successor, input.location_id);
        const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          insert into public.schedule_dependencies (project_id, predecessor_id, successor_id, link_type, lag_days, location_id)
          values (${context.projectId}::uuid, ${input.predecessor_id}::uuid, ${input.successor_id}::uuid, ${input.link_type}, ${input.lag_days}, ${locationId}::uuid)
          returning id`);
        const label = labelOf(activities);
        await auditLink(tx, context.projectId, rows[0].id, `${label(input.predecessor_id)} → ${label(input.successor_id)}`, "created",
          { link_type: input.link_type, lag_days: input.lag_days, location_id: locationId }, context.userId);
        return rows[0];
      });
      return reply.code(201).send(row);
    } catch (error) { return fail(reply, error); }
  });

  app.patch("/projects/:projectId/schedule/links/:linkId", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.edit");
    if (!context) return;
    const params = z.object({ linkId: z.uuid() }).safeParse(request.params);
    const parsed = linkPatchSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: parsed.success ? "Invalid link" : parsed.error.issues[0]?.message ?? "Invalid link" });
    const input = parsed.data;
    try {
      await db.$transaction(async (tx) => {
        const { activities, links } = await scheduleData(tx, context.projectId);
        const link = links.find((item) => item.id === params.data.linkId);
        if (!link) throw new LinkError(404, "Link not found");
        const predecessor = activities.find((activity) => activity.id === link.predecessor_id)!;
        const successor = activities.find((activity) => activity.id === link.successor_id)!;
        const locationId = input.location_id === undefined ? link.location_id : await checkLinkLocation(tx, context.projectId, predecessor, successor, input.location_id);
        const next = { link_type: input.link_type ?? link.link_type, lag_days: input.lag_days ?? link.lag_days, location_id: locationId };
        await tx.$executeRaw(Prisma.sql`
          update public.schedule_dependencies set link_type = ${next.link_type}, lag_days = ${next.lag_days}, location_id = ${next.location_id}::uuid
          where id = ${link.id}::uuid`);
        const changes: Record<string, { from: unknown; to: unknown }> = {};
        for (const key of ["link_type", "lag_days", "location_id"] as const) if (link[key] !== next[key]) changes[key] = { from: link[key], to: next[key] };
        const label = labelOf(activities);
        if (Object.keys(changes).length) await auditLink(tx, context.projectId, link.id, `${label(link.predecessor_id)} → ${label(link.successor_id)}`, "updated", changes, context.userId);
      });
      return { id: params.data.linkId };
    } catch (error) { return fail(reply, error); }
  });

  app.delete("/projects/:projectId/schedule/links/:linkId", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.edit");
    if (!context) return;
    const params = z.object({ linkId: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid link" });
    const removed = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; label: string; link_type: string; lag_days: number }>>(Prisma.sql`
        delete from public.schedule_dependencies dep
        using public.schedule_activities pred, public.schedule_activities succ
        where dep.id = ${params.data.linkId}::uuid and dep.project_id = ${context.projectId}::uuid and pred.id = dep.predecessor_id and succ.id = dep.successor_id
        returning dep.id, concat_ws(' ', pred.activity_code, pred.title) || ' → ' || concat_ws(' ', succ.activity_code, succ.title) as label, dep.link_type, dep.lag_days`);
      if (rows[0]) await auditLink(tx, context.projectId, rows[0].id, rows[0].label, "deleted", { link_type: rows[0].link_type, lag_days: rows[0].lag_days }, context.userId);
      return rows.length;
    });
    if (removed === 0) return reply.code(404).send({ error: "Link not found" });
    return reply.code(204).send();
  });

  const holdSelect = (where: Prisma.Sql) => Prisma.sql`
    select con.id, con.activity_id, con.type, con.description, con.required_for, con.due_date::text as due_date, con.status,
      con.source_entity, con.source_id, coalesce(inspection.title, issue.title) as source_title, coalesce(inspection.status, issue.status) as source_status,
      con.created_at, con.updated_at
    from public.work_order_constraints con
    left join public.inspections inspection on con.source_entity = 'inspections' and inspection.id = con.source_id
    left join public.site_issues issue on con.source_entity = 'site_issues' and issue.id = con.source_id
    ${where}
    order by (con.status = 'Open') desc, con.due_date nulls last, con.created_at`;

  const sourceCleared = (entity: string | null, status: string | null) =>
    entity === "inspections" ? status === "Passed" : ["Answered", "Closed"].includes(status ?? "");

  app.get("/projects/:projectId/activities/:id/hold-points", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.view");
    if (!context) return;
    const params = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid activity" });
    return db.$queryRaw(holdSelect(Prisma.sql`where con.project_id = ${context.projectId}::uuid and con.activity_id = ${params.data.id}::uuid`));
  });

  app.post("/projects/:projectId/activities/:id/hold-points", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.edit");
    if (!context) return;
    const params = z.object({ id: z.uuid() }).safeParse(request.params);
    const parsed = holdSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: parsed.success ? "Invalid activity" : parsed.error.issues[0]?.message ?? "Invalid hold point" });
    const input = parsed.data;
    const activity = await db.$queryRaw<Array<{ label: string }>>(Prisma.sql`
      select concat_ws(' ', activity_code, title) as label from public.schedule_activities where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid`);
    if (!activity[0]) return reply.code(404).send({ error: "Activity not found" });
    let status = "Open";
    if (input.source_entity && input.source_id) {
      const source = await db.$queryRaw<Array<{ status: string }>>(Prisma.sql`
        select status from ${Prisma.raw(`public.${input.source_entity}`)} where id = ${input.source_id}::uuid and project_id = ${context.projectId}::uuid`);
      if (!source[0]) return reply.code(404).send({ error: "Linked inspection or issue not found" });
      if (sourceCleared(input.source_entity, source[0].status)) status = "Cleared";
    }
    const id = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        insert into public.work_order_constraints (project_id, activity_id, type, description, required_for, source_entity, source_id, due_date, owner_user_id, status)
        values (${context.projectId}::uuid, ${params.data.id}::uuid, ${input.type}, ${input.description}, ${input.required_for},
          ${input.source_entity ?? null}, ${input.source_id ?? null}::uuid, ${input.due_date ?? null}::date, ${context.userId}::uuid, ${status})
        returning id`);
      await tx.auditEvent.create({ data: {
        project_id: context.projectId, entity: "schedule_activities", entity_id: params.data.id, entity_label: activity[0].label, event_type: "hold_point_added",
        changes: { type: input.type, description: input.description, required_for: input.required_for, status }, actor_id: context.userId
      } });
      return rows[0].id;
    });
    const rows = await db.$queryRaw<unknown[]>(holdSelect(Prisma.sql`where con.id = ${id}::uuid`));
    return reply.code(201).send(rows[0]);
  });

  app.post("/projects/:projectId/hold-points/:holdId/:command", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.edit");
    if (!context) return;
    const params = z.object({ holdId: z.uuid(), command: z.enum(["clear", "reopen"]) }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid hold point command" });
    const rows = await db.$queryRaw<Array<{ id: string; activity_id: string | null; type: string; description: string; status: string; source_entity: string | null; source_title: string | null; source_status: string | null }>>(
      holdSelect(Prisma.sql`where con.id = ${params.data.holdId}::uuid and con.project_id = ${context.projectId}::uuid`));
    const hold = rows[0];
    if (!hold) return reply.code(404).send({ error: "Hold point not found" });
    if (params.data.command === "clear" && hold.source_entity && !sourceCleared(hold.source_entity, hold.source_status)) {
      return reply.code(409).send({ error: `This clears by itself when "${hold.source_title}" is ${hold.source_entity === "inspections" ? "passed" : "answered or closed"}` });
    }
    const status = params.data.command === "clear" ? "Cleared" : "Open";
    await db.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`update public.work_order_constraints set status = ${status} where id = ${hold.id}::uuid`);
      if (hold.activity_id && hold.status !== status) {
        await tx.auditEvent.create({ data: {
          project_id: context.projectId, entity: "schedule_activities", entity_id: hold.activity_id, entity_label: `${hold.type}: ${hold.description}`.slice(0, 200),
          event_type: params.data.command === "clear" ? "hold_point_cleared" : "hold_point_reopened", changes: { hold_point: hold.id }, actor_id: context.userId
        } });
      }
    });
    return { id: hold.id, status };
  });

  app.delete("/projects/:projectId/hold-points/:holdId", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.edit");
    if (!context) return;
    const params = z.object({ holdId: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid hold point" });
    const removed = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ activity_id: string | null; type: string; description: string }>>(Prisma.sql`
        delete from public.work_order_constraints where id = ${params.data.holdId}::uuid and project_id = ${context.projectId}::uuid and work_order_id is null
        returning activity_id, type, description`);
      if (rows[0]?.activity_id) {
        await tx.auditEvent.create({ data: {
          project_id: context.projectId, entity: "schedule_activities", entity_id: rows[0].activity_id, entity_label: `${rows[0].type}: ${rows[0].description}`.slice(0, 200),
          event_type: "hold_point_removed", changes: { type: rows[0].type, description: rows[0].description }, actor_id: context.userId
        } });
      }
      return rows.length;
    });
    if (removed === 0) return reply.code(404).send({ error: "Hold point not found (hold points raised on a work order are managed there)" });
    return reply.code(204).send();
  });
}
