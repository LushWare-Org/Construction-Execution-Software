import { z } from "zod";
import { daysLate, DIRECTOR_PERMISSION, isSnoozed, loadProcurementActions, Prisma, resolveProjectPermission, snoozeLimit, STAGE_LABELS, todayUtc, type LiveAction, type ProjectContext, type Service } from "@cems/shared";

const ESCALATION_PERMISSION = "procurement_escalations.view";

function holds(context: ProjectContext, permission: string) {
  if (permission === DIRECTOR_PERMISSION) return context.companyAdmin;
  return context.companyAdmin || resolveProjectPermission(permission as `${string}.view`, context.permissions, context.role, context.roleId === null);
}

function relevance(context: ProjectContext, action: LiveAction) {
  const mine = action.owner_ids.length ? action.owner_ids.includes(context.userId) : holds(context, action.permission);
  const toPm = action.permission !== DIRECTOR_PERMISSION && action.level >= 1 && holds(context, ESCALATION_PERMISSION);
  const escalated = !mine && (toPm || (action.level >= 2 && context.companyAdmin));
  return { mine, escalated };
}

export function registerProcurementAutomationRoutes(service: Service) {
  const { app, db, projectContext } = service;

  async function isMember(projectId: string, userId: string) {
    const rows = await db.$queryRaw<Array<{ one: number }>>(Prisma.sql`select 1 as one from public.project_memberships where project_id = ${projectId}::uuid and user_id = ${userId}::uuid`);
    return rows.length > 0;
  }

  app.get("/projects/:projectId/procurement-actions", async (request, reply) => {
    const context = await projectContext(request, reply);
    if (!context) return;
    const today = todayUtc();
    const { actions } = await loadProcurementActions(db, context.projectId, today);
    const items = actions.flatMap((action) => {
      const { mine, escalated } = relevance(context, action);
      if (!mine && !escalated) return [];
      return [{
        key: action.key, stage: action.stage, label: STAGE_LABELS[action.stage], what: action.what, document: action.document, document_id: action.document_id,
        due_on: action.due_on, days_late: daysLate(action.due_on, today), level: action.level, too_late: action.too_late, mine, escalated,
        snoozed: mine && isSnoozed(action.state?.snoozed_until, today), snoozed_until: action.state?.snoozed_until ?? null, note: action.state?.note ?? "",
        owner_names: action.owner_names, snooze_limit: snoozeLimit(action.due_on, today)
      }];
    }).sort((a, b) => Number(a.snoozed) - Number(b.snoozed) || b.days_late - a.days_late || a.due_on.localeCompare(b.due_on));
    return { today, items };
  });

  app.post("/projects/:projectId/procurement-actions/snooze", async (request, reply) => {
    const context = await projectContext(request, reply);
    if (!context) return;
    const parsed = z.object({ key: z.string().max(200), until: z.iso.date().nullable(), note: z.string().trim().max(500).optional() }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Choose a date" });
    const today = todayUtc();
    const { actions } = await loadProcurementActions(db, context.projectId, today);
    const action = actions.find((item) => item.key === parsed.data.key);
    if (!action) return reply.code(404).send({ error: "This is already done or no longer needed" });
    const { mine, escalated } = relevance(context, action);
    if (!mine && !escalated) return reply.code(403).send({ error: "This reminder is not yours" });
    const limit = snoozeLimit(action.due_on, today);
    if (parsed.data.until && (parsed.data.until <= today || parsed.data.until > limit)) {
      return reply.code(400).send({ error: `Pick a date after today and no later than ${limit}. After the deadline, the project manager is told anyway.` });
    }
    await db.$executeRaw(Prisma.sql`
      insert into public.procurement_reminders (project_id, subject_type, subject_id, stage, due_on, level, snoozed_until, snoozed_by, note)
      values (${context.projectId}::uuid, ${action.subject_type}, ${action.subject_id}::uuid, ${action.stage}, ${action.due_on}::date, ${action.level},
        ${parsed.data.until}::date, ${context.userId}::uuid, ${parsed.data.note ?? ""})
      on conflict (project_id, subject_type, subject_id, stage) do update set
        snoozed_until = excluded.snoozed_until, snoozed_by = excluded.snoozed_by, note = excluded.note, updated_at = now()`);
    return { key: action.key, snoozed_until: parsed.data.until };
  });

  app.get("/projects/:projectId/procurement-owners", async (request, reply) => {
    const context = await projectContext(request, reply, "projects.view");
    if (!context) return;
    const [categories, members] = await Promise.all([
      db.$queryRaw<Array<{ category: string; user_id: string | null; user_name: string | null }>>(Prisma.sql`
        select category.name as category, owner.user_id::text as user_id, coalesce(nullif(person.full_name, ''), person.email) as user_name
        from (select distinct trim(material.category) as name from public.materials material where material.active) category
        left join public.procurement_owners owner on owner.project_id = ${context.projectId}::uuid and owner.category = category.name
        left join public.users person on person.id = owner.user_id
        order by category.name`),
      db.$queryRaw<Array<{ user_id: string; name: string; role_name: string | null }>>(Prisma.sql`
        select person.id::text as user_id, coalesce(nullif(person.full_name, ''), person.email) as name, role.name as role_name
        from public.project_memberships membership
        join public.users person on person.id = membership.user_id and person.is_active
        left join public.roles role on role.id = membership.role_id
        where membership.project_id = ${context.projectId}::uuid
        order by 2`)
    ]);
    return { categories, members };
  });

  app.put("/projects/:projectId/procurement-owners", async (request, reply) => {
    const context = await projectContext(request, reply, "projects.edit");
    if (!context) return;
    const parsed = z.object({ category: z.string().trim().min(1).max(100), user_id: z.uuid().nullable() }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Choose a category" });
    if (parsed.data.user_id === null) {
      await db.$executeRaw(Prisma.sql`delete from public.procurement_owners where project_id = ${context.projectId}::uuid and category = ${parsed.data.category}`);
      return { category: parsed.data.category, user_id: null };
    }
    if (!(await isMember(context.projectId, parsed.data.user_id))) return reply.code(400).send({ error: "The owner must be on this project" });
    await db.$executeRaw(Prisma.sql`
      insert into public.procurement_owners (project_id, category, user_id, updated_by)
      values (${context.projectId}::uuid, ${parsed.data.category}, ${parsed.data.user_id}::uuid, ${context.userId}::uuid)
      on conflict (project_id, category) do update set user_id = excluded.user_id, updated_by = excluded.updated_by, updated_at = now()`);
    return parsed.data;
  });

  app.put("/projects/:projectId/material-requirements/:id/owner", async (request, reply) => {
    const context = await projectContext(request, reply, "material_requirements.create");
    if (!context) return;
    const params = z.object({ projectId: z.uuid(), id: z.uuid() }).safeParse(request.params);
    const parsed = z.object({ owner_id: z.uuid().nullable() }).safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Choose a person" });
    if (parsed.data.owner_id && !(await isMember(context.projectId, parsed.data.owner_id))) return reply.code(400).send({ error: "The owner must be on this project" });
    const updated = await db.$executeRaw(Prisma.sql`
      update public.material_requirements set owner_id = ${parsed.data.owner_id}::uuid, updated_at = now()
      where id = ${params.data.id}::uuid and project_id = ${context.projectId}::uuid`);
    if (updated === 0) return reply.code(404).send({ error: "Material need not found" });
    return { id: params.data.id, owner_id: parsed.data.owner_id };
  });
}
