import { z } from "zod";
import { compareToBaseline, Prisma, type Service } from "@cems/shared";

const createSchema = z.object({
  name: z.string().trim().min(1, "Give the baseline a name").max(120),
  note: z.string().trim().max(1000).nullable().optional()
});

interface BaselineRow {
  id: string; name: string; note: string | null; planned_start: string | null; planned_finish: string | null;
  activity_count: number; created_by_name: string | null; created_at: Date;
}

export function registerBaselineRoutes(service: Service) {
  const { app, db, projectContext } = service;
  const idParams = z.object({ baselineId: z.uuid() });

  const listQuery = (where: Prisma.Sql) => Prisma.sql`
    select base.id, base.name, base.note, base.planned_start::text as planned_start, base.planned_finish::text as planned_finish,
      base.activity_count, coalesce(nullif(person.full_name, ''), person.email) as created_by_name, base.created_at
    from public.schedule_baselines base left join public.users person on person.id = base.created_by
    ${where}
    order by base.created_at desc`;

  app.get("/projects/:projectId/schedule/baselines", async (request, reply) => {
    const context = await projectContext(request, reply, ["schedule_activities.view", "schedule_timeline.view"]);
    if (!context) return;
    return db.$queryRaw<BaselineRow[]>(listQuery(Prisma.sql`where base.project_id = ${context.projectId}::uuid`));
  });

  app.get("/projects/:projectId/schedule/baselines/:baselineId", async (request, reply) => {
    const context = await projectContext(request, reply, ["schedule_activities.view", "schedule_timeline.view"]);
    if (!context) return;
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid baseline" });
    const rows = await db.$queryRaw<BaselineRow[]>(listQuery(Prisma.sql`where base.id = ${params.data.baselineId}::uuid and base.project_id = ${context.projectId}::uuid`));
    if (!rows[0]) return reply.code(404).send({ error: "Baseline not found" });
    const saved = await db.$queryRaw<Array<{ activity_id: string; start_date: string; finish_date: string }>>(Prisma.sql`
      select activity_id, start_date::text as start_date, finish_date::text as finish_date
      from public.schedule_baseline_activities where baseline_id = ${params.data.baselineId}::uuid`);
    const current = await db.$queryRaw<Array<{ id: string; start_date: string; finish_date: string; status: string }>>(Prisma.sql`
      select id, start_date::text as start_date, finish_date::text as finish_date, status
      from public.schedule_activities where project_id = ${context.projectId}::uuid`);
    const { lines, summary } = compareToBaseline(
      current.map((row) => ({ id: row.id, start: row.start_date, finish: row.finish_date, status: row.status })),
      saved.map((row) => ({ activityId: row.activity_id, start: row.start_date, finish: row.finish_date }))
    );
    return {
      ...rows[0],
      summary: {
        planned_finish: summary.plannedFinish, forecast_finish: summary.forecastFinish, finish_slip: summary.finishSlip,
        late: summary.late, early: summary.early, on_plan: summary.onPlan, added: summary.added, removed: summary.removed
      },
      activities: lines.map((line) => ({
        activity_id: line.id, start_date: line.baselineStart, finish_date: line.baselineFinish, start_slip: line.startSlip, finish_slip: line.finishSlip
      }))
    };
  });

  app.post("/projects/:projectId/schedule/baselines", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.approve");
    if (!context) return;
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid baseline" });
    const id = await db.$transaction(async (tx) => {
      const live = Prisma.sql`from public.schedule_activities activity where activity.project_id = ${context.projectId}::uuid and activity.status <> 'Cancelled'`;
      const stats = await tx.$queryRaw<Array<{ count: number; first: Date | null; last: Date | null }>>(Prisma.sql`
        select count(*)::int as count, min(activity.start_date) as first, max(activity.finish_date) as last ${live}`);
      if (stats[0].count === 0) return null;
      const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        insert into public.schedule_baselines (project_id, name, note, created_by, activity_count, planned_start, planned_finish)
        values (${context.projectId}::uuid, ${parsed.data.name}, ${parsed.data.note || null}, ${context.userId}::uuid, ${stats[0].count}, ${stats[0].first}::date, ${stats[0].last}::date)
        returning id`);
      await tx.$executeRaw(Prisma.sql`
        insert into public.schedule_baseline_activities (baseline_id, activity_id, start_date, finish_date, duration_days)
        select ${rows[0].id}::uuid, activity.id, activity.start_date, activity.finish_date, activity.duration_days ${live}`);
      await tx.auditEvent.create({ data: {
        project_id: context.projectId, entity: "schedule_baselines", entity_id: rows[0].id, entity_label: parsed.data.name,
        event_type: "created", changes: { activities: stats[0].count }, actor_id: context.userId
      } });
      return rows[0].id;
    });
    if (!id) return reply.code(409).send({ error: "There are no activities to save yet. Add the schedule first." });
    const rows = await db.$queryRaw<BaselineRow[]>(listQuery(Prisma.sql`where base.id = ${id}::uuid`));
    return reply.code(201).send(rows[0]);
  });

  app.delete("/projects/:projectId/schedule/baselines/:baselineId", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.approve");
    if (!context) return;
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "Invalid baseline" });
    const removed = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; name: string }>>(Prisma.sql`
        delete from public.schedule_baselines where id = ${params.data.baselineId}::uuid and project_id = ${context.projectId}::uuid returning id, name`);
      if (rows[0]) await tx.auditEvent.create({ data: {
        project_id: context.projectId, entity: "schedule_baselines", entity_id: rows[0].id, entity_label: rows[0].name, event_type: "deleted", changes: {}, actor_id: context.userId
      } });
      return rows.length;
    });
    if (removed === 0) return reply.code(404).send({ error: "Baseline not found" });
    return reply.code(204).send();
  });
}
