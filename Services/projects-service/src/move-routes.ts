import { z } from "zod";
import { DEFAULT_WORK_DAYS, findLoop, nextWorkingDay, planMove, Prisma, type LinkType, type MovePlan, type Service } from "@cems/shared";

type Tx = Prisma.TransactionClient;

const moveSchema = z.object({
  activity_id: z.uuid(),
  start_date: z.iso.date(),
  duration_days: z.number().int().min(0).max(3650),
  apply: z.boolean().default(false)
});

interface Row { id: string; code: string; title: string; start_date: string; finish_date: string; duration_days: number | null; status: string; started: boolean }

class MoveError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function load(client: Service["db"] | Tx, projectId: string) {
  const activities = await client.$queryRaw<Row[]>(Prisma.sql`
    select id, coalesce(activity_code, '') as code, title, start_date::text as start_date, finish_date::text as finish_date, duration_days, status,
      actual_start is not null as started
    from public.schedule_activities where project_id = ${projectId}::uuid`);
  const links = await client.$queryRaw<Array<{ predecessor_id: string; successor_id: string; link_type: LinkType; lag_days: number }>>(Prisma.sql`
    select predecessor_id, successor_id, link_type, lag_days from public.schedule_dependencies where project_id = ${projectId}::uuid`);
  const settings = await client.$queryRaw<Array<{ work_days: number[] }>>(Prisma.sql`select work_days from public.project_settings where project_id = ${projectId}::uuid`);
  return { activities, links, workDays: settings[0]?.work_days?.length ? settings[0].work_days : DEFAULT_WORK_DAYS };
}

function plan(data: Awaited<ReturnType<typeof load>>, input: z.infer<typeof moveSchema>) {
  const target = data.activities.find((row) => row.id === input.activity_id);
  if (!target) throw new MoveError(404, "Activity not found");
  if (target.status === "Completed" || target.status === "Cancelled") throw new MoveError(409, `${target.code} ${target.title} is ${target.status.toLowerCase()}, so its dates can't be moved.`);
  const start = nextWorkingDay(input.start_date, data.workDays);
  if (target.started && start !== target.start_date) throw new MoveError(409, `${target.code} ${target.title} has already started. You can change how long it takes, but not its start date.`);
  const live = data.activities.filter((row) => row.status !== "Cancelled");
  const loop = findLoop(live.map((row) => row.id), data.links.map((link) => ({ predecessorId: link.predecessor_id, successorId: link.successor_id })));
  if (loop) throw new MoveError(409, "The links between activities form a loop. Fix the order of work first.");
  return planMove(
    live.map((row) => ({ id: row.id, start: row.start_date, finish: row.finish_date, durationDays: row.duration_days ?? 1, status: row.status, started: row.started })),
    data.links.map((link) => ({ predecessorId: link.predecessor_id, successorId: link.successor_id, type: link.link_type, lagDays: link.lag_days })),
    { id: target.id, start, durationDays: target.duration_days === 0 ? 0 : Math.max(1, input.duration_days) },
    data.workDays
  );
}

function describe(result: MovePlan, rows: Row[]) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const label = (id: string) => ({ code: byId.get(id)?.code ?? "", title: byId.get(id)?.title ?? "Unknown activity" });
  return {
    changes: result.changes.map((change) => ({
      id: change.id, ...label(change.id), from_start: change.fromStart, from_finish: change.fromFinish, to_start: change.toStart, to_finish: change.toFinish,
      duration_days: change.durationDays, pushed: change.pushed
    })),
    held: result.held.map((item) => ({ id: item.id, ...label(item.id), status: byId.get(item.id)?.status ?? "", needed_start: item.neededStart })),
    too_early: result.tooEarly.map((item) => ({ id: item.predecessorId, ...label(item.predecessorId), link_type: item.type })),
    finish_before: result.finishBefore,
    finish_after: result.finishAfter
  };
}

export function registerMoveRoutes(service: Service) {
  const { app, db, projectContext } = service;

  app.post("/projects/:projectId/schedule/move", async (request, reply) => {
    const context = await projectContext(request, reply, "schedule_activities.edit");
    if (!context) return;
    const parsed = moveSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid move" });
    const input = parsed.data;
    try {
      if (!input.apply) {
        const data = await load(db, context.projectId);
        return { ...describe(plan(data, input), data.activities), applied: false };
      }
      return await db.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`select pg_advisory_xact_lock(hashtext(${`schedule-links:${context.projectId}`}))::text`);
        const data = await load(tx, context.projectId);
        const result = plan(data, input);
        const byId = new Map(data.activities.map((row) => [row.id, row]));
        const target = byId.get(input.activity_id)!;
        for (const change of result.changes) {
          const row = byId.get(change.id)!;
          await tx.$executeRaw(Prisma.sql`
            update public.schedule_activities set start_date = ${change.toStart}::date, finish_date = ${change.toFinish}::date, duration_days = ${change.durationDays},
              updated_by = ${context.userId}::uuid, updated_at = now()
            where id = ${change.id}::uuid`);
          const changes: Record<string, unknown> = {
            start_date: { from: change.fromStart, to: change.toStart },
            finish_date: { from: change.fromFinish, to: change.toFinish },
            ...(row.duration_days !== change.durationDays ? { duration_days: { from: row.duration_days, to: change.durationDays } } : {}),
            ...(change.pushed ? { pushed_by: `${target.code} ${target.title}`.trim() } : { moved_on: "timeline" })
          };
          await tx.auditEvent.create({ data: {
            project_id: context.projectId, entity: "schedule_activities", entity_id: change.id, entity_label: `${row.code} ${row.title}`.trim(),
            event_type: "rescheduled", changes: changes as Prisma.InputJsonValue, actor_id: context.userId
          } });
        }
        return { ...describe(result, data.activities), applied: true };
      }, { timeout: 60_000 });
    } catch (error) {
      if (error instanceof MoveError) return reply.code(error.status).send({ error: error.message });
      throw error;
    }
  });
}
