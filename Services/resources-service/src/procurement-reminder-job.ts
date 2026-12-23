import { timingSafeEqual } from "node:crypto";
import {
  daysLate, deliver, DIRECTOR_PERMISSION, digestEmail, escalationEmail, isSnoozed, loadDraftLinks, loadProcurementActions, planAutoDrafts, Prisma, shouldSendDigest,
  todayUtc, usersWithPermission, type DigestItem, type LiveAction, type MaterialPlanRow, type Service
} from "@cems/shared";

type Db = Service["db"];
const ESCALATION_PERMISSION = "procurement_escalations.view";

function sameSecret(given: unknown, expected: string) {
  return typeof given === "string" && expected.length > 0 && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

async function companyAdmins(db: Db) {
  const rows = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    select distinct user_role.user_id::text as id from public.user_roles user_role
    join public.roles role on role.id = user_role.role_id
    join public.users person on person.id = user_role.user_id and person.is_active
    where role.key = 'company_admin'`);
  return rows.map((row) => row.id);
}

export async function syncAutoDrafts(db: Db, projectId: string, lines: readonly MaterialPlanRow[]) {
  const drafts = await loadDraftLinks(db, projectId);
  const { create, keep } = planAutoDrafts(lines, new Set(drafts.keys()));
  const removed = await db.$executeRaw(Prisma.sql`
    delete from public.requisitions r
    where r.project_id = ${projectId}::uuid and r.auto_drafted and r.status = 'Draft'
      and not exists (
        select 1 from public.requisition_lines l
        where l.requisition_id = r.id and l.material_requirement_id = any(${[...keep]}::uuid[])
      )`);
  for (const line of lines) {
    if (!drafts.has(line.id) || !keep.has(line.id)) continue;
    await db.$executeRaw(Prisma.sql`
      update public.requisition_lines l set qty = ${line.short_qty}, need_by = ${line.need_by}::date
      from public.requisitions r
      where r.id = l.requisition_id and r.auto_drafted and r.status = 'Draft' and l.material_requirement_id = ${line.id}::uuid and l.qty <> ${line.short_qty}`);
  }
  let created = 0;
  for (const [ownerId, ownerLines] of create) {
    const needBy = ownerLines.map((line) => line.need_by).filter(Boolean).sort()[0] ?? null;
    await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        insert into public.requisitions (project_id, status, need_by, requested_by, auto_drafted)
        values (${projectId}::uuid, 'Draft', ${needBy}::date, ${ownerId}::uuid, true) returning id::text`);
      for (const line of ownerLines) {
        await tx.$executeRaw(Prisma.sql`
          insert into public.requisition_lines (requisition_id, project_id, material_requirement_id, material_id, qty, need_by, company_supplier_id)
          values (${rows[0].id}::uuid, ${projectId}::uuid, ${line.id}::uuid, ${line.material_id}::uuid, ${line.short_qty}, ${line.need_by}::date,
            (select link.supplier_id from public.supplier_materials link where link.material_id = ${line.material_id}::uuid and link.preferred limit 1))`);
      }
    });
    created += 1;
  }
  return { created, removed };
}

async function saveReminders(db: Db, projectId: string, actions: readonly LiveAction[]) {
  for (const action of actions) {
    await db.$executeRaw(Prisma.sql`
      insert into public.procurement_reminders (project_id, subject_type, subject_id, stage, due_on, level)
      values (${projectId}::uuid, ${action.subject_type}, ${action.subject_id}::uuid, ${action.stage}, ${action.due_on}::date, ${action.level})
      on conflict (project_id, subject_type, subject_id, stage) do update set
        due_on = case when excluded.stage = 'reorder' then least(public.procurement_reminders.due_on, excluded.due_on) else excluded.due_on end,
        level = excluded.level, updated_at = now()`);
  }
  await db.$executeRaw(Prisma.sql`
    delete from public.procurement_reminders
    where project_id = ${projectId}::uuid
      and not (subject_type || ':' || subject_id::text || ':' || stage = any(${actions.map((action) => action.key)}::text[]))`);
}

export async function runProcurementReminders(service: Pick<Service, "db">, today = todayUtc()) {
  const db = service.db;
  const projects = await db.$queryRaw<Array<{ id: string; name: string }>>(Prisma.sql`
    select id::text, name from public.projects where status in ('planning', 'active') order by name`);
  const admins = await companyAdmins(db);
  const digests = new Map<string, DigestItem[]>();
  const escalations: Array<{ item: DigestItem; to: string[] }> = [];
  const included = new Map<string, Set<string>>();
  const summary = { projects: projects.length, actions: 0, drafts_created: 0, drafts_removed: 0, digests_sent: 0, escalations_sent: 0, emails_failed: 0, emails_off: 0 };
  const monday = new Date(`${today}T00:00:00Z`).getUTCDay() === 1;

  for (const project of projects) {
    const first = await loadProcurementActions(db, project.id, today);
    if (first.plan.rules.auto_draft_requisitions) {
      const result = await syncAutoDrafts(db, project.id, first.plan.lines);
      summary.drafts_created += result.created;
      summary.drafts_removed += result.removed;
    }
    const { actions, plan } = first.plan.rules.auto_draft_requisitions ? await loadProcurementActions(db, project.id, today) : first;
    const permissionUsers = new Map<string, string[]>();
    const holders = async (permission: string) => {
      if (permission === DIRECTOR_PERMISSION) return admins;
      if (!permissionUsers.has(permission)) permissionUsers.set(permission, [...new Set(await usersWithPermission(service, project.id, permission))]);
      return permissionUsers.get(permission)!;
    };
    summary.actions += actions.length;

    for (const action of actions) {
      const state = action.state;
      const base = action.owner_ids.length ? action.owner_ids : await holders(action.permission);
      const item: DigestItem = {
        key: action.key, project_id: project.id, project_name: project.name, stage: action.stage, what: action.what, document: action.document,
        due_on: action.due_on, days_late: daysLate(action.due_on, today), level: action.level, escalated: false,
        is_new: !state?.first_sent_on, too_late: action.too_late, owner_name: action.owner_names.join(", ") || null
      };
      const add = (userId: string, entry: DigestItem) => {
        const list = digests.get(userId) ?? [];
        if (!list.some((existing) => existing.key === entry.key)) list.push(entry);
        digests.set(userId, list);
      };
      if (!isSnoozed(state?.snoozed_until, today)) for (const userId of base) add(userId, item);
      const above = [
        ...(action.level >= 1 && action.permission !== DIRECTOR_PERMISSION ? await holders(ESCALATION_PERMISSION) : []),
        ...(action.level >= 2 ? admins : [])
      ].filter((userId) => !base.includes(userId));
      for (const userId of above) add(userId, { ...item, escalated: true });
      if (action.level > (state?.level ?? 0)) escalations.push({ item, to: [...new Set([...base, ...above])] });
    }

    if (monday) {
      const undated = plan.lines.filter((line) => line.status === "No date").length;
      if (undated > 0) {
        for (const userId of await holders("material_requirements.create")) {
          const list = digests.get(userId) ?? [];
          list.push({ key: `data:${project.id}:undated`, project_id: project.id, project_name: project.name, stage: "data", what: `${undated} material need${undated === 1 ? " has" : "s have"} no date — link each to an activity or set a date, or no reminder can be sent`, document: null, due_on: today, days_late: 0, level: 0, escalated: false, is_new: true });
          digests.set(userId, list);
        }
      }
    }
    await saveReminders(db, project.id, actions);
    included.set(project.id, new Set());
  }

  if (monday && admins.length > 0) {
    const stale = await db.$queryRaw<Array<{ count: number }>>(Prisma.sql`
      select count(*)::int as count from public.supplier_materials link
      join public.company_suppliers supplier on supplier.id = link.supplier_id and supplier.active
      where link.updated_at < now() - interval '90 days'`);
    if ((stale[0]?.count ?? 0) > 0) {
      for (const userId of admins) {
        const list = digests.get(userId) ?? [];
        list.push({ key: "data:lead-times", project_id: "", project_name: "Company lists", stage: "data", what: `${stale[0].count} supplier delivery time${stale[0].count === 1 ? " has" : "s have"} not been checked for 90 days — confirm them with the suppliers`, document: null, due_on: today, days_late: 0, level: 0, escalated: false, is_new: true });
        digests.set(userId, list);
      }
    }
  }

  const appUrl = process.env.APP_URL ?? process.env.CORS_ORIGIN ?? "http://localhost:5173";
  const people = new Map((await db.$queryRaw<Array<{ id: string; name: string }>>(Prisma.sql`
    select id::text, coalesce(nullif(full_name, ''), email) as name from public.users where is_active`)).map((row) => [row.id, row.name]));
  const count = (result: string) => { if (result === "failed" || result === "error") summary.emails_failed += 1; if (result === "off") summary.emails_off += 1; };

  for (const [userId, items] of digests) {
    if (!people.has(userId) || !shouldSendDigest(items)) continue;
    const already = await db.$queryRaw<Array<{ one: number }>>(Prisma.sql`select 1 as one from public.procurement_digest_log where user_id = ${userId}::uuid and sent_on = ${today}::date`);
    if (already.length > 0) continue;
    const email = digestEmail(people.get(userId)!, items, appUrl);
    const result = await deliver(userId, "procurement_digest", null, email.subject, email.text, email);
    count(result);
    if (result === "error") continue;
    await db.$executeRaw(Prisma.sql`insert into public.procurement_digest_log (user_id, sent_on, items) values (${userId}::uuid, ${today}::date, ${items.length}) on conflict do nothing`);
    summary.digests_sent += 1;
    for (const item of items) if (item.project_id && !item.key.startsWith("data:")) included.get(item.project_id)?.add(item.key);
  }

  for (const { item, to } of escalations) {
    const email = escalationEmail(item, appUrl);
    for (const userId of to) {
      if (!people.has(userId)) continue;
      const result = await deliver(userId, "procurement_escalation", item.project_id || null, email.subject, email.text, email);
      count(result);
      if (result !== "error") summary.escalations_sent += 1;
    }
  }

  for (const [projectId, keys] of included) {
    if (keys.size === 0) continue;
    await db.$executeRaw(Prisma.sql`
      update public.procurement_reminders set first_sent_on = coalesce(first_sent_on, ${today}::date), last_sent_on = ${today}::date
      where project_id = ${projectId}::uuid and subject_type || ':' || subject_id::text || ':' || stage = any(${[...keys]}::text[])`);
  }
  return summary;
}

export function registerProcurementReminderJob(service: Service) {
  const run = async (request: { headers: Record<string, unknown> }, reply: { code: (status: number) => { send: (body: unknown) => unknown } }) => {
    if (!sameSecret(request.headers["x-job-token"], process.env.INTERNAL_SERVICE_TOKEN ?? "")) return reply.code(403).send({ error: "Not allowed" });
    return runProcurementReminders(service);
  };
  service.app.post("/public/jobs/procurement-reminders", run);
  service.app.post("/public/jobs/material-alerts", run);
}
