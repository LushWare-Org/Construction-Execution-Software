import { z } from "zod";
import { planSequence, Prisma, type SequenceStep, type Service } from "@cems/shared";
import { projectWorkDays } from "./activity-data.js";

type Tx = Prisma.TransactionClient;
type Client = Tx | Service["db"];

const stepSchema = z.object({
  title: z.string().trim().min(1, "Every step needs a name").max(200),
  duration_days: z.number().int().min(0).max(3650),
  link_type: z.enum(["FS", "SS"]).default("FS"),
  lag_days: z.number().int().min(0).max(365).default(0),
  hold: z.string().trim().max(300).nullable().optional()
});
const templateSchema = z.object({
  name: z.string().trim().min(1, "Name the sequence").max(120),
  description: z.string().trim().max(1000).optional().default(""),
  steps: z.array(stepSchema).min(1, "Add at least one step").max(60)
});
const applySchema = z.object({ template_id: z.uuid(), start_date: z.iso.date(), dry_run: z.boolean().optional() });

class SequenceError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const templateSelect = Prisma.sql`
  select template.id, template.name, template.description, template.steps, template.updated_at,
    coalesce(nullif(person.full_name, ''), person.email) as updated_by_name
  from public.sequence_templates template left join public.users person on person.id = template.updated_by`;

const duplicateName = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || JSON.stringify(error.meta ?? {}).includes("23505"));

async function packageData(client: Client, projectId: string, packageId: string) {
  const nodes = await client.$queryRaw<Array<{ type: string; status: string | null; label: string }>>(Prisma.sql`
    select type, status, concat_ws(' ', code, name) as label from public.wbs_nodes where id = ${packageId}::uuid and project_id = ${projectId}::uuid`);
  if (!nodes[0]) throw new SequenceError(404, "WBS item not found");
  if (nodes[0].type === "phase") throw new SequenceError(400, "Apply a sequence to a work package, not a phase");
  if (nodes[0].status === "Cancelled") throw new SequenceError(400, "This work package is cancelled");
  const activities = await client.$queryRaw<Array<{ id: string; title: string; code: string | null; start: string; finish: string; status: string }>>(Prisma.sql`
    select id, title, activity_code as code, start_date::text as start, finish_date::text as finish, status
    from public.schedule_activities where wbs_node_id = ${packageId}::uuid and project_id = ${projectId}::uuid
    order by start_date, activity_code`);
  const links = await client.$queryRaw<Array<{ predecessor_id: string; successor_id: string }>>(Prisma.sql`
    select predecessor_id, successor_id from public.schedule_dependencies where project_id = ${projectId}::uuid`);
  return { label: nodes[0].label, activities, links, workDays: await projectWorkDays(client, projectId) };
}

async function loadTemplate(client: Client, id: string) {
  const rows = await client.$queryRaw<Array<{ name: string; steps: SequenceStep[] }>>(Prisma.sql`select name, steps from public.sequence_templates where id = ${id}::uuid`);
  if (!rows[0]) throw new SequenceError(404, "Sequence not found");
  return rows[0];
}

export function registerSequenceRoutes(service: Service) {
  const { app, db, projectContext, companyContext } = service;

  const fail = (reply: { code: (status: number) => { send: (body: unknown) => unknown } }, error: unknown) => {
    if (error instanceof SequenceError) return reply.code(error.status).send({ error: error.message });
    if (duplicateName(error)) return reply.code(409).send({ error: "A sequence with this name already exists" });
    throw error;
  };

  app.get("/projects/sequence-templates", async (request, reply) => {
    if (!request.user?.id) return reply.code(401).send({ error: "Missing user context" });
    return db.$queryRaw(Prisma.sql`${templateSelect} order by template.name`);
  });

  app.post("/projects/sequence-templates", async (request, reply) => {
    const context = await companyContext(request, reply, "company_resources.create");
    if (!context) return;
    const parsed = templateSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid sequence" });
    const input = parsed.data;
    try {
      const rows = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        insert into public.sequence_templates (name, description, steps, created_by, updated_by)
        values (${input.name}, ${input.description}, ${JSON.stringify(input.steps)}::jsonb, ${context.userId}::uuid, ${context.userId}::uuid)
        returning id`);
      const saved = await db.$queryRaw<unknown[]>(Prisma.sql`${templateSelect} where template.id = ${rows[0].id}::uuid`);
      return reply.code(201).send(saved[0]);
    } catch (error) { return fail(reply, error); }
  });

  app.put("/projects/sequence-templates/:id", async (request, reply) => {
    const context = await companyContext(request, reply, "company_resources.edit");
    if (!context) return;
    const params = z.object({ id: z.uuid() }).safeParse(request.params);
    const parsed = templateSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: parsed.success ? "Invalid sequence" : parsed.error.issues[0]?.message ?? "Invalid sequence" });
    const input = parsed.data;
    try {
      const updated = await db.$executeRaw(Prisma.sql`
        update public.sequence_templates set name = ${input.name}, description = ${input.description}, steps = ${JSON.stringify(input.steps)}::jsonb, updated_by = ${context.userId}::uuid
        where id = ${params.data.id}::uuid`);
      if (!updated) return reply.code(404).send({ error: "Sequence not found" });
      const saved = await db.$queryRaw<unknown[]>(Prisma.sql`${templateSelect} where template.id = ${params.data.id}::uuid`);
      return saved[0];
    } catch (error) { return fail(reply, error); }
  });

  app.delete("/projects/sequence-templates/:id", async (request, reply) => {
    const context = await companyContext(request, reply, "company_resources.delete");
    if (!context) return;
    const params = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid sequence" });
    const removed = await db.$executeRaw(Prisma.sql`delete from public.sequence_templates where id = ${params.data.id}::uuid`);
    if (!removed) return reply.code(404).send({ error: "Sequence not found" });
    return reply.code(204).send();
  });

  app.post("/projects/:projectId/wbs/:id/apply-sequence", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.create");
    if (!context) return;
    const params = z.object({ id: z.uuid() }).safeParse(request.params);
    const parsed = applySchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: parsed.success ? "Invalid work package" : parsed.error.issues[0]?.message ?? "Invalid request" });
    const input = parsed.data;
    const packageId = params.data.id;
    try {
      const result = await db.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`select pg_advisory_xact_lock(hashtext(${`schedule-links:${context.projectId}`}))::text`);
        const template = await loadTemplate(tx, input.template_id);
        const data = await packageData(tx, context.projectId, packageId);
        const steps = z.array(stepSchema).parse(template.steps);
        const plan = planSequence(steps, data.activities, data.links, { start: input.start_date, workDays: data.workDays });
        const labels = new Map(data.activities.map((activity) => [activity.id, [activity.code, activity.title].filter(Boolean).join(" ")]));
        const preview = { template: template.name, package: data.label, ...plan, steps: plan.steps.map((step) => ({ ...step, existing_label: step.existing_id ? labels.get(step.existing_id) ?? step.title : null })) };
        if (input.dry_run) return preview;

        const ids = new Map<number, { id: string; label: string }>();
        for (const step of plan.steps) {
          if (step.existing_id) { ids.set(step.index, { id: step.existing_id, label: labels.get(step.existing_id) ?? step.title }); continue; }
          const rows = await tx.$queryRaw<Array<{ id: string; activity_code: string }>>(Prisma.sql`
            insert into public.schedule_activities (project_id, title, description, wbs_node_id, start_date, finish_date, duration_days, percent_complete, status, created_by, updated_by)
            values (${context.projectId}::uuid, ${step.title}, '', ${packageId}::uuid, ${step.start}::date, ${step.finish}::date, ${step.duration_days}, 0, 'Not started', ${context.userId}::uuid, ${context.userId}::uuid)
            returning id, activity_code`);
          const label = `${rows[0].activity_code} ${step.title}`;
          ids.set(step.index, { id: rows[0].id, label });
          await tx.auditEvent.create({ data: {
            project_id: context.projectId, entity: "schedule_activities", entity_id: rows[0].id, entity_label: label, event_type: "created",
            changes: { title: step.title, start_date: step.start, finish_date: step.finish, duration_days: step.duration_days, from_sequence: template.name }, actor_id: context.userId
          } });
        }
        for (const link of plan.links.filter((item) => item.status === "new")) {
          const from = ids.get(link.from)!;
          const to = ids.get(link.to)!;
          const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
            insert into public.schedule_dependencies (project_id, predecessor_id, successor_id, link_type, lag_days)
            values (${context.projectId}::uuid, ${from.id}::uuid, ${to.id}::uuid, ${link.link_type}, ${link.lag_days})
            returning id`);
          await tx.auditEvent.create({ data: {
            project_id: context.projectId, entity: "schedule_dependencies", entity_id: rows[0].id, entity_label: `${from.label} → ${to.label}`, event_type: "created",
            changes: { link_type: link.link_type, lag_days: link.lag_days, from_sequence: template.name }, actor_id: context.userId
          } });
        }
        let holds = 0;
        for (const step of plan.steps.filter((item) => item.hold)) {
          const target = ids.get(step.index)!;
          const added = await tx.$executeRaw(Prisma.sql`
            insert into public.work_order_constraints (project_id, activity_id, type, description, required_for, owner_user_id, status)
            select ${context.projectId}::uuid, ${target.id}::uuid, 'Inspection', ${step.hold}, 'start', ${context.userId}::uuid, 'Open'
            where not exists (select 1 from public.work_order_constraints where activity_id = ${target.id}::uuid and description = ${step.hold} and status = 'Open')`);
          if (!added) continue;
          holds += 1;
          await tx.auditEvent.create({ data: {
            project_id: context.projectId, entity: "schedule_activities", entity_id: target.id, entity_label: target.label, event_type: "hold_point_added",
            changes: { type: "Inspection", description: step.hold, required_for: "start", status: "Open", from_sequence: template.name }, actor_id: context.userId
          } });
        }
        return { ...preview, holds_added: holds };
      });
      return result;
    } catch (error) { return fail(reply, error); }
  });
}
