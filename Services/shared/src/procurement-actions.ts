import type { MaterialAlert } from "./material-planning.js";
import { DIRECTOR_PERMISSION } from "./po-approval.js";

export type ProcurementStage = "raise" | "approve_request" | "create_po" | "approve_po" | "reorder" | "confirm_delivery" | "delivery_overdue";
export type ProcurementSubject = "requirement" | "requisition" | "purchase_order" | "material";

export interface EscalationRules { approval_days: number; quote_days: number; escalate_pm_days: number; escalate_director_days: number }

export interface ProcurementAction {
  subject_type: ProcurementSubject;
  subject_id: string;
  stage: ProcurementStage;
  due_on: string;
  what: string;
  document: string | null;
  document_id: string | null;
  owner_ids: string[];
  permission: string;
  escalates: boolean;
  too_late: boolean;
}

export interface ActionLine {
  id: string;
  material_id: string;
  material_name: string;
  unit_code: string | null;
  short_qty: number;
  status: MaterialAlert;
  request_by: string | null;
  approve_by: string | null;
  order_by: string | null;
  need_by: string | null;
  owner_id: string | null;
}

export interface ActionReorder { material_id: string; material_name: string; unit_code: string | null; suggested_qty: number; below: boolean; owner_id: string | null }

export interface OpenProcurementDocument {
  kind: "requisition" | "purchase_order";
  id: string;
  number: string | null;
  status: string;
  person_id: string | null;
  opened_on: string;
  required_date: string | null;
  supplier: string | null;
  materials: string | null;
  material_ids: string[] | null;
  needs_director?: boolean;
}

export const STAGE_LABELS: Record<ProcurementStage, string> = {
  raise: "Raise a material request",
  approve_request: "Approve the material request",
  create_po: "Make the purchase order",
  approve_po: "Approve the purchase order",
  reorder: "Top up stock",
  confirm_delivery: "Check the delivery with the supplier",
  delivery_overdue: "Chase a late delivery"
};

export const RAISE_STATUSES: ReadonlySet<MaterialAlert> = new Set(["Order soon", "Order now", "Overdue", "Too late"]);

const DAY = 86_400_000;
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
export const daysLate = (dueOn: string, today: string) => Math.round((Date.parse(`${today.slice(0, 10)}T00:00:00Z`) - Date.parse(`${dueOn.slice(0, 10)}T00:00:00Z`)) / DAY);
export const actionKey = (action: Pick<ProcurementAction, "subject_type" | "subject_id" | "stage">) => `${action.subject_type}:${action.subject_id}:${action.stage}`;

const qty = (value: number, unit: string | null) => `${+value.toFixed(3)}${unit ? ` ${unit}` : ""}`;
const earliest = (dates: Array<string | null>) => dates.filter((date): date is string => Boolean(date)).sort()[0] ?? null;

export function buildProcurementActions(input: {
  today: string;
  rules: EscalationRules;
  lines: readonly ActionLine[];
  reorders: readonly ActionReorder[];
  documents: readonly OpenProcurementDocument[];
  drafts: ReadonlyMap<string, string>;
}): ProcurementAction[] {
  const { today, rules } = input;
  const actions: ProcurementAction[] = [];

  for (const line of input.lines) {
    if (line.short_qty <= 0 || !RAISE_STATUSES.has(line.status) || !line.request_by) continue;
    const draft = input.drafts.get(line.id) ?? null;
    actions.push({
      subject_type: "requirement", subject_id: line.id, stage: "raise", due_on: line.request_by,
      what: `${line.material_name}: ${qty(line.short_qty, line.unit_code)} still to order${line.need_by ? `, needed on site ${line.need_by}` : ""}`,
      document: draft ? "Draft request ready — check it and send it for approval" : null, document_id: draft,
      owner_ids: line.owner_id ? [line.owner_id] : [], permission: "requisitions.create", escalates: true, too_late: line.status === "Too late"
    });
  }

  for (const line of input.reorders) {
    if (!line.below) continue;
    actions.push({
      subject_type: "material", subject_id: line.material_id, stage: "reorder", due_on: today,
      what: `${line.material_name}: stock will drop below the minimum — order ${qty(line.suggested_qty, line.unit_code)}`,
      document: null, document_id: null, owner_ids: line.owner_id ? [line.owner_id] : [], permission: "requisitions.create", escalates: true, too_late: false
    });
  }

  for (const doc of input.documents) {
    const related = input.lines.filter((line) => line.status === "Requested" && (doc.material_ids ?? []).includes(line.material_id));
    const owners = [...new Set(related.map((line) => line.owner_id).filter((id): id is string => Boolean(id)))];
    const what = doc.materials ?? "Materials";
    const base = { subject_id: doc.id, what, document: doc.number, document_id: doc.id, too_late: false };
    if (doc.kind === "requisition" && doc.status === "Submitted") {
      actions.push({ ...base, subject_type: "requisition", stage: "approve_request", due_on: earliest(related.map((line) => line.approve_by)) ?? addDays(doc.opened_on, rules.approval_days), owner_ids: [], permission: "requisitions.approve", escalates: true });
    } else if (doc.kind === "requisition" && doc.status === "Approved") {
      actions.push({ ...base, subject_type: "requisition", stage: "create_po", due_on: earliest(related.map((line) => line.order_by)) ?? addDays(doc.opened_on, rules.quote_days), owner_ids: owners, permission: "purchase_orders.create", escalates: true });
    } else if (doc.kind === "purchase_order" && doc.status === "Requested") {
      actions.push({ ...base, subject_type: "purchase_order", stage: "approve_po", due_on: earliest(related.map((line) => line.order_by)) ?? addDays(doc.opened_on, 1), owner_ids: [], permission: doc.needs_director ? DIRECTOR_PERMISSION : "purchase_orders.approve", escalates: true });
    } else if (doc.kind === "purchase_order" && doc.required_date && (doc.status === "Ordered" || doc.status === "In transit")) {
      const buyer = doc.person_id ? [doc.person_id] : [];
      const delivery = `${what}${doc.supplier ? ` from ${doc.supplier}` : ""}, due ${doc.required_date}`;
      if (doc.required_date < today) {
        actions.push({ ...base, what: delivery, subject_type: "purchase_order", stage: "delivery_overdue", due_on: doc.required_date, owner_ids: buyer, permission: "purchase_orders.create", escalates: true });
      } else if (addDays(doc.required_date, -2) <= today) {
        actions.push({ ...base, what: delivery, subject_type: "purchase_order", stage: "confirm_delivery", due_on: addDays(doc.required_date, -2), owner_ids: buyer, permission: "purchase_orders.create", escalates: false });
      }
    }
  }
  return actions;
}

export function escalationLevel(dueOn: string, today: string, rules: Pick<EscalationRules, "escalate_pm_days" | "escalate_director_days">, escalates = true): 0 | 1 | 2 {
  if (!escalates) return 0;
  const late = daysLate(dueOn, today);
  return late >= rules.escalate_director_days ? 2 : late >= rules.escalate_pm_days ? 1 : 0;
}

export function snoozeLimit(dueOn: string, today: string) {
  return dueOn > today ? dueOn : addDays(today, 2);
}

export const isSnoozed = (snoozedUntil: string | null | undefined, today: string) => Boolean(snoozedUntil && snoozedUntil > today);

export interface DigestItem {
  key: string;
  project_id: string;
  project_name: string;
  stage: ProcurementStage | "data";
  what: string;
  document: string | null;
  due_on: string;
  days_late: number;
  level: 0 | 1 | 2;
  escalated: boolean;
  is_new: boolean;
  too_late?: boolean;
  owner_name?: string | null;
}

export function shouldSendDigest(items: readonly DigestItem[]) {
  return items.some((item) => item.days_late >= 0 || item.is_new);
}

export function planAutoDrafts<T extends Pick<ActionLine, "id" | "short_qty" | "status" | "owner_id">>(lines: readonly T[], drafted: ReadonlySet<string>) {
  const wanted = lines.filter((line) => line.short_qty > 0 && RAISE_STATUSES.has(line.status) && line.owner_id);
  const create = new Map<string, T[]>();
  for (const line of wanted) {
    if (drafted.has(line.id)) continue;
    create.set(line.owner_id!, [...(create.get(line.owner_id!) ?? []), line]);
  }
  return { create, keep: new Set(wanted.map((line) => line.id)) };
}
