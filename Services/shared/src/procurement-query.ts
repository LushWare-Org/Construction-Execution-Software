import { Prisma } from "./generated/prisma/client.js";
import { loadMaterialPlan } from "./material-plan-query.js";
import { loadPoApprovalCheck } from "./po-approval.js";
import { actionKey, buildProcurementActions, escalationLevel, type OpenProcurementDocument, type ProcurementAction } from "./procurement-actions.js";

type Client = { $queryRaw: <T>(query: Prisma.Sql) => Promise<T> };

export interface ReminderState { key: string; due_on: string; level: number; first_sent_on: string | null; snoozed_until: string | null; note: string }
export interface LiveAction extends ProcurementAction { key: string; level: 0 | 1 | 2; owner_names: string[]; state: ReminderState | null }

export const todayUtc = () => new Date().toISOString().slice(0, 10);

export async function loadOpenDocuments(client: Client, projectId: string) {
  return client.$queryRaw<OpenProcurementDocument[]>(Prisma.sql`
    select 'requisition' as kind, r.id::text as id, r.number, r.status, r.requested_by::text as person_id,
      coalesce(r.approved_at, r.submitted_at, r.created_at)::date::text as opened_on, null::text as required_date, null::text as supplier,
      string_agg(distinct m.name, ', ') as materials,
      array_remove(array_agg(distinct l.material_id::text), null) as material_ids
    from public.requisitions r
    left join public.requisition_lines l on l.requisition_id = r.id
    left join public.materials m on m.id = l.material_id
    where r.project_id = ${projectId}::uuid and r.status in ('Submitted', 'Approved')
    group by r.id
    union all
    select 'purchase_order', po.id::text, po.po_number, po.status, po.created_by::text,
      po.created_at::date::text, po.required_date::text, supplier.name,
      coalesce(string_agg(distinct m.name, ', '), po.material),
      array_remove(array_agg(distinct l.material_id::text), null)
    from public.purchase_orders po
    left join public.suppliers supplier on supplier.id = po.supplier_id
    left join public.purchase_order_lines l on l.purchase_order_id = po.id
    left join public.materials m on m.id = l.material_id
    where po.project_id = ${projectId}::uuid and po.status in ('Requested', 'Ordered', 'In transit')
    group by po.id, supplier.id`);
}

export async function loadDraftLinks(client: Client, projectId: string) {
  const rows = await client.$queryRaw<Array<{ requirement_id: string; requisition_id: string }>>(Prisma.sql`
    select distinct on (l.material_requirement_id) l.material_requirement_id::text as requirement_id, r.id::text as requisition_id
    from public.requisition_lines l
    join public.requisitions r on r.id = l.requisition_id
    where r.project_id = ${projectId}::uuid and r.status = 'Draft' and l.material_requirement_id is not null
    order by l.material_requirement_id, r.created_at desc`);
  return new Map(rows.map((row) => [row.requirement_id, row.requisition_id]));
}

export async function loadReminderStates(client: Client, projectId: string) {
  const rows = await client.$queryRaw<Array<ReminderState>>(Prisma.sql`
    select subject_type || ':' || subject_id::text || ':' || stage as key, due_on::text as due_on, level::int as level,
      first_sent_on::text as first_sent_on, snoozed_until::text as snoozed_until, note
    from public.procurement_reminders where project_id = ${projectId}::uuid`);
  return new Map(rows.map((row) => [row.key, row]));
}

export async function loadProcurementActions(client: Client, projectId: string, today = todayUtc()) {
  const [plan, documents, drafts, states, people] = await Promise.all([
    loadMaterialPlan(client, projectId, today),
    loadOpenDocuments(client, projectId),
    loadDraftLinks(client, projectId),
    loadReminderStates(client, projectId),
    client.$queryRaw<Array<{ id: string; name: string }>>(Prisma.sql`
      select person.id::text as id, coalesce(nullif(person.full_name, ''), person.email) as name
      from public.project_memberships membership join public.users person on person.id = membership.user_id
      where membership.project_id = ${projectId}::uuid`)
  ]);
  for (const doc of documents) {
    if (doc.kind === "purchase_order" && doc.status === "Requested") doc.needs_director = (await loadPoApprovalCheck(client, projectId, doc.id)).needs_director;
  }
  const names = new Map(people.map((person) => [person.id, person.name]));
  const actions: LiveAction[] = buildProcurementActions({ today, rules: plan.rules, lines: plan.lines, reorders: plan.reorders, documents, drafts }).map((action) => {
    const key = actionKey(action);
    const state = states.get(key) ?? null;
    const dueOn = action.stage === "reorder" && state && state.due_on < action.due_on ? state.due_on : action.due_on;
    return { ...action, due_on: dueOn, key, state, level: escalationLevel(dueOn, today, plan.rules, action.escalates), owner_names: action.owner_ids.map((id) => names.get(id) ?? "").filter(Boolean) };
  });
  return { today, plan, documents, drafts, actions };
}
