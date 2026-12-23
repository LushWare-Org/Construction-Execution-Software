import { ENTITIES, type EntityKey, type ServiceName } from "@cems/entities";
import { notifySessionExpired, refreshSession } from "./auth";
import { cache } from "./cache";

const baseUrl = import.meta.env.VITE_API_URL ?? "";

export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "cancelled";

export interface Project {
  id: string;
  name: string;
  status: ProjectStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type WorkOrderStatus = "ready" | "in_progress" | "blocked" | "completed";

export interface WorkOrder {
  id: string;
  code: string;
  project_id: string;
  activity: string;
  location: string;
  crew: string;
  planned_quantity: number | null;
  actual_quantity: number;
  unit: string | null;
  wbs_node_id: string | null;
  activity_id: string | null;
  location_id: string | null;
  cost_code_id: string | null;
  crew_id: string | null;
  planned_start: string | null;
  planned_finish: string | null;
  instructions: string | null;
  priority: "Low" | "Normal" | "High" | "Urgent";
  rework: boolean;
  status: WorkOrderStatus;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export type WorkOrderInput = Pick<WorkOrder, "activity" | "location"> & Partial<Pick<WorkOrder,
  "crew" | "planned_quantity" | "unit" | "wbs_node_id" | "activity_id" | "location_id" | "cost_code_id" | "crew_id" | "planned_start" | "planned_finish" | "instructions" | "priority">>;

export type EntityRecord = Record<string, string | number | null> & {
  id: string;
  project_id: string;
  status: string;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
};

export type EntityInput = Record<string, string | number | null>;

export interface HistoryEvent {
  id: string;
  entity: EntityKey;
  entity_id: string;
  entity_label: string;
  event_type: "created" | "updated" | "deleted";
  changes: Record<string, unknown>;
  created_at: string;
  actor: { email: string; full_name: string };
}

export interface ProjectSettings {
  project_id: string;
  name: string;
  timezone: string;
  currency: string;
  notes: string;
  wbs_max_depth: number;
  work_days: number[];
  progress_method: ProgressMethod;
  material_buffer_days: number;
  approval_days: number;
  quote_days: number;
  escalate_pm_days: number;
  escalate_director_days: number;
  procurement_owner_id: string | null;
  auto_draft_requisitions: boolean;
  receipt_tolerance_pct: number;
  po_approval_limit: number | null;
  delivery_address: string;
  delivery_hours: string;
  site_contact_name: string;
  site_contact_phone: string;
  updated_by: string;
  created_at: string | null;
  updated_at: string | null;
}

export type ProjectSettingsInput = Pick<ProjectSettings, "name" | "timezone" | "currency" | "notes" | "wbs_max_depth" | "work_days" | "progress_method" | "material_buffer_days" | "approval_days" | "quote_days" | "escalate_pm_days" | "escalate_director_days" | "procurement_owner_id" | "auto_draft_requisitions" | "receipt_tolerance_pct" | "po_approval_limit" | "delivery_address" | "delivery_hours" | "site_contact_name" | "site_contact_phone">;

export interface StoreInput {
  name: string;
  keeper_user_id: string | null;
  location_id: string | null;
  contact_phone: string | null;
  delivery_address: string | null;
}

export interface PublicBranding {
  name: string;
  logo_url: string | null;
}

export interface CompanySettings {
  singleton: true;
  name: string;
  logo_attachment_id: string | null;
  currency: string;
  timezone: string;
  week_start: "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday" | "Sunday";
  report_header: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ListPage<T> {
  items: T[];
  next_cursor: string | null;
}

export interface ListOptions {
  limit?: number;
  cursor?: string;
  sort?: string;
  q?: string;
  filters?: Record<string, string>;
}

export interface EntitySummary {
  count: number;
  statuses: Record<string, number>;
  totals: Record<string, number>;
}

export interface ProjectSummary {
  entities: Record<EntityKey, EntitySummary>;
  work_orders: Partial<Record<WorkOrderStatus, number>>;
  daily_logs?: Partial<Record<"Draft" | "Submitted" | "Approved" | "Rejected", number>>;
  open_constraints?: number;
  approvals?: { daily_logs: number; timesheets: number; requisitions: number; purchase_orders: number; goods_receipts: number; rejected_logs: number };
  cost?: { budget: number; committed: number; actual: number };
  materials_to_order?: number;
  stock_value?: number;
}

export interface ReadinessListItem { id: string; code: string; title: string; wbs_code: string | null; start: string }
export interface ReadinessSummary {
  today: string;
  counts: { ready: number; waiting_predecessor: number; waiting_material: number; waiting_approval: number; in_execution: number };
  ready_this_week: { total: number; items: ReadinessListItem[] };
  blocked_this_week: { total: number; items: Array<ReadinessListItem & { readiness: string; reason: string | null; ready_from: string | null }> };
  recently_unblocked: { total: number; items: Array<ReadinessListItem & { on: string; because: string }> };
  materials: { order_now: number; delivery_late: number; order_soon: number; no_date: number; to_order: number };
}

export interface ProjectAccess {
  role: ProjectRole;
  role_key: string | null;
  role_name: string | null;
  permissions: string[];
}

export type Row = Record<string, unknown>;

export interface DailyLogLines {
  quantities: Array<{ work_order_id: string | null; wbs_node_id?: string | null; cost_code_id: string | null; qty: number; unit_id?: string | null; notes: string | null }>;
  labour: Array<{ worker_id: string | null; trade_id: string | null; cost_code_id: string | null; regular_hours: number; ot_hours: number; notes: string | null }>;
  equipment: Array<{ equipment_id: string | null; cost_code_id: string | null; worked_hours: number; idle_hours: number; meter_reading?: number | null; notes: string | null }>;
  materials: Array<{ material_id: string | null; store_id: string | null; cost_code_id: string | null; qty: number; unit_id?: string | null; notes: string | null }>;
  delays: Array<{ reason: string; hours: number; note: string | null }>;
}

export interface DailyLogDetail extends DailyLog {
  lines: DailyLogLines;
  attachments: Array<{ id: string; secure_url: string; filename: string | null; created_at: string }>;
}

export interface AppNotification {
  id: string;
  type: string;
  entity_type: string | null;
  entity_id: string | null;
  title: string;
  message: string | null;
  read_at: string | null;
  created_at: string;
}

export type ActivityResourceType = "labour" | "equipment" | "material";

export interface ActivityResource {
  id?: string;
  resource_type: ActivityResourceType;
  resource_id: string | null;
  description: string;
  quantity: number;
  unit: string | null;
  resource_name?: string | null;
}

export interface ActivityRecord {
  id: string;
  activity_code: string;
  title: string;
  description: string;
  wbs_node_id: string | null;
  wbs_code: string | null;
  wbs_name: string | null;
  location_id: string | null;
  location_code: string | null;
  location_name: string | null;
  start_date: string;
  finish_date: string;
  duration_days: number;
  actual_start: string | null;
  actual_finish: string | null;
  status: string;
  percent: number;
  percent_complete: number | null;
  work_orders: number;
  responsible_user_id: string | null;
  responsible_name: string | null;
  resources: number;
  readiness: string;
  waiting_on: string[];
  blockers: ReadinessBlocker[];
  ready_from: string | null;
  sequence_no: string | null;
  sequence_rank: number;
  after: string[];
  late: boolean;
  resource_lines?: ActivityResource[];
  links?: Array<{ id: string; link_type: LinkType; lag_days: number; location_name: string | null; direction: "predecessor" | "successor"; activity_id: string; activity_label: string; activity_status: string; waiting: string | null }>;
  hold_points?: HoldPoint[];
}

export type LinkType = "FS" | "SS" | "FF" | "SF";
export interface SequenceStep { title: string; duration_days: number; link_type: "FS" | "SS"; lag_days: number; hold?: string | null }
export interface SequenceTemplateInput { name: string; description: string; steps: SequenceStep[] }
export interface SequenceTemplate extends SequenceTemplateInput { id: string; updated_at: string; updated_by_name: string | null }
export interface SequencePlan {
  template: string;
  package: string;
  steps: Array<{ index: number; title: string; duration_days: number; existing_id: string | null; existing_label: string | null; start: string; finish: string; hold: string | null }>;
  links: Array<{ from: number; to: number; link_type: "FS" | "SS"; lag_days: number; status: "new" | "exists" | "loop" }>;
  create: number;
  reuse: number;
  new_links: number;
  holds_added?: number;
}
export type MaterialAlert = "Covered" | "On order" | "Requested" | "Delivery late" | "Not due yet" | "Order soon" | "Order now" | "Overdue" | "Too late" | "No date";
export interface MaterialPlanLine {
  id: string; material_id: string; material_code: string; material_name: string; unit_code: string | null; lead_time_days: number; supplier_name: string | null;
  qty: number; covered_qty: number; requested_qty: number; short_qty: number; need_by: string | null; order_by: string | null; approve_by: string | null; request_by: string | null; arrives: string | null; status: MaterialAlert;
  activity_id: string | null; activity_code: string | null; activity_title: string | null; activity_status: string | null; boq_item_id?: string | null; boq_item_no: string | null; wbs_node_id?: string | null; wbs_code?: string | null; wbs_name?: string | null;
  category: string; owner_id: string | null; owner_name: string | null; owner_source: "line" | "category" | "project" | null;
}
export interface ReorderLine {
  material_id: string; material_code: string; material_name: string; unit_code: string | null; lead_time_days: number; supplier_name: string | null;
  min_qty: number; reorder_qty: number | null; on_hand: number; incoming: number; due_use: number; projected: number; suggested_qty: number; below: boolean;
  category: string; owner_id: string | null; owner_name: string | null;
}
export interface MaterialPlan { today: string; buffer_days: number; approval_days: number; quote_days: number; lines: MaterialPlanLine[]; reorders: ReorderLine[] }
export type ProcurementStage = "raise" | "approve_request" | "create_po" | "approve_po" | "reorder" | "confirm_delivery" | "delivery_overdue";
export interface ProcurementActionItem {
  key: string; stage: ProcurementStage; label: string; what: string; document: string | null; document_id: string | null;
  due_on: string; days_late: number; level: 0 | 1 | 2; too_late: boolean; mine: boolean; escalated: boolean;
  snoozed: boolean; snoozed_until: string | null; note: string; owner_names: string[]; snooze_limit: string;
}
export interface ProcurementOwners {
  categories: Array<{ category: string; user_id: string | null; user_name: string | null }>;
  members: Array<{ user_id: string; name: string; role_name: string | null }>;
}
export interface InvoiceOrderLine { id: string; material: string; unit: string | null; ordered: number; rate: number; received: number; billed_before: number }
export interface ChangeableLine { id: string; material: string; unit: string | null; qty: number; rate: number; agreed_rate: number | null; kept: number; cancelled: number; returned_for_credit: number }
export interface ReturnableLine { id: string; material_id: string; material: string; unit: string | null; rate: number; kept: number; awaiting_replacement: number; billed: number; credited: number; on_hand: number; unit_cost: number }
export interface PoApprovalCheck {
  total: number;
  limit: number | null;
  has_budget: boolean;
  over_limit: boolean;
  over_budget: boolean;
  needs_director: boolean;
  can_approve: boolean;
  reasons: string[];
  codes: Array<{ cost_code_id: string | null; code: string | null; name: string | null; budget: number; committed: number; actual: number; this_po: number; left: number; left_after: number; over: boolean }>;
  price_rises: Array<{ line_id: string; material: string; rate: number; agreed_rate: number | null; price_note: string }>;
}
export interface SupplierMaterial { supplier_id: string; material_id: string; lead_time_days: number; rate: number | null; preferred: boolean; supplier_name: string }
export interface ReadinessBlocker { kind: "predecessor" | "gap" | "material" | "approval"; text: string; until?: string }
export const LINK_TYPE_LABELS: Record<LinkType, string> = {
  FS: "Finish to start",
  SS: "Start to start",
  FF: "Finish to finish",
  SF: "Start to finish"
};
export const HOLD_POINT_TYPES = ["Inspection", "Approval", "Material", "Drawing", "Permit", "Other"] as const;

export interface HoldPoint {
  id: string;
  type: string;
  description: string;
  required_for: "start" | "finish";
  due_date: string | null;
  status: "Open" | "Cleared";
  source_entity: string | null;
  source_title: string | null;
  work_order_id?: string | null;
  work_order_code?: string | null;
}

export interface HoldPointInput {
  type: typeof HOLD_POINT_TYPES[number];
  description: string;
  required_for: "start" | "finish";
  due_date?: string | null;
}

export interface ScheduleLink {
  id: string;
  predecessor_id: string;
  successor_id: string;
  link_type: LinkType;
  lag_days: number;
  location_id: string | null;
  location_name: string | null;
}

export interface ScheduleLinkInput {
  link_type?: LinkType;
  lag_days?: number;
  location_id?: string | null;
}

export interface ActivityInput {
  activity_code?: string;
  title?: string;
  description?: string;
  wbs_node_id?: string | null;
  location_id?: string | null;
  start_date?: string;
  duration_days?: number;
  actual_start?: string | null;
  actual_finish?: string | null;
  percent_complete?: number;
  responsible_user_id?: string | null;
  status?: string;
  resources?: Array<Omit<ActivityResource, "id" | "resource_name">>;
  override_reason?: string;
}

export interface ScheduleActivity {
  id: string;
  activity_code?: string;
  title: string;
  start_date: string;
  finish_date: string;
  status: string;
  percent_complete: number;
  responsible: string | null;
  wbs_package_id: string | null;
  wbs_node_id: string | null;
  wbs_label: string | null;
  work_orders: number;
  percent_from_work_orders: boolean;
  cpm: { earlyStart: string; earlyFinish: string; lateStart: string; lateFinish: string; totalFloat: number; critical: boolean } | null;
}

export interface Schedule {
  project_finish: string | null;
  warning: string | null;
  work_days?: number[];
  links: ScheduleLink[];
  activities: ScheduleActivity[];
}

export interface ScheduleBaseline {
  id: string;
  name: string;
  note: string | null;
  planned_start: string | null;
  planned_finish: string | null;
  activity_count: number;
  created_by_name: string | null;
  created_at: string;
}

export interface BaselineActivity { activity_id: string; start_date: string | null; finish_date: string | null; start_slip: number | null; finish_slip: number | null }

export interface BaselineComparison extends ScheduleBaseline {
  summary: { planned_finish: string | null; forecast_finish: string | null; finish_slip: number | null; late: number; early: number; on_plan: number; added: number; removed: number };
  activities: BaselineActivity[];
}

export interface MovePreview {
  changes: Array<{ id: string; code: string; title: string; from_start: string; from_finish: string; to_start: string; to_finish: string; duration_days: number; pushed: boolean }>;
  held: Array<{ id: string; code: string; title: string; status: string; needed_start: string }>;
  too_early: Array<{ id: string; code: string; title: string; link_type: LinkType }>;
  finish_before: string | null;
  finish_after: string | null;
  applied: boolean;
}

export interface Progress {
  as_of: string;
  percent_complete: number;
  planned_percent: number;
  planned_start: string | null;
  planned_finish: string | null;
  earned_value: { bac: number; pv: number; ev: number; ac: number; cv: number; sv: number; cpi: number | null; spi: number | null; eac: number; vac: number };
  wbs: Array<{ id: string; code: string; name: string; work_orders: number; percent_complete: number; planned_percent: number; budget: number; planned_start: string | null; planned_finish: string | null }>;
  work_orders: Array<{ id: string; code: string; activity: string; status: WorkOrderStatus; unit: string | null; planned_quantity: number | null; actual_quantity: number; planned_start: string | null; planned_finish: string | null; wbs_code: string | null; wbs_name: string | null; percent_complete: number; planned_percent: number }>;
  weekly: Array<{ week: string; qty: number; labour_hours: number; logs: number }>;
}

export type ProjectRole = "owner" | "manager" | "contributor" | "viewer";

export interface CompanyRole {
  id: string;
  key: string;
  name: string;
  system: boolean;
}

export interface JobSetup extends CompanyRole {
  permissions: string[];
  people: number;
  projects: number;
  changed: boolean;
}

export interface JobChange {
  id: string;
  role_id: string | null;
  role_name: string;
  change: "Changed" | "Copied" | "Reset" | "Renamed" | "Deleted";
  added: string[];
  removed: string[];
  note: string;
  created_at: string;
  changed_by: string;
}

export type CompanyResourceKey = "units" | "cost-codes" | "trades" | "workers" | "crews" | "equipment" | "suppliers" | "subcontractors" | "materials";
export type CompanyResourceRecord = Record<string, string | number | boolean | null> & { id: string };
export interface CrewMember { crew_id: string; worker_id: string; role: string }

export interface TreeRecord {
  id: string;
  project_id: string;
  parent_id: string | null;
  code: string;
  name: string;
  type: string;
  path: string;
  location_id?: string | null;
  location_ids?: string[];
  responsible_user_id?: string | null;
  responsible_department?: string | null;
  description?: string;
  priority?: string;
  remarks?: string;
  activities?: number;
  activities_total?: number;
  progress_percent?: number | null;
  progress_basis?: ProgressMethod;
  progress_method?: ProgressMethod;
  progress_weight?: number | null;
  status_set?: string;
  activities_open?: number;
  activities_completed?: number;
  planned_start?: string | null;
  planned_finish?: string | null;
  status?: string;
  created_at: string;
  updated_at: string;
}

export interface WbsDetail extends TreeRecord {
  related: {
    activities: Array<{ id: string; activity_code: string; title: string; start_date: string; finish_date: string; status: string; percent: number; wbs_code: string; readiness: string; waiting_on: string[]; blockers: ReadinessBlocker[]; ready_from: string | null; sequence_no: string | null; sequence_rank: number; after: string[] }>;
    boq_items: Array<{ id: string; item_no: string; description: string; qty: string | number; rate: string | number; amount: string | number; unit: string | null }>;
    work_orders: Array<{ status: string; count: number }>;
    documents: Array<{ id: string; secure_url: string; filename: string | null; mime_type: string | null; created_at: string }>;
    progress_percent: number | null;
    work_order_list: Array<{ id: string; code: string; title: string; status: string; activity_id: string | null; planned_start: string | null; open_constraints: string[] }>;
    materials: MaterialPlanLine[];
    predecessors: Array<WbsLink & { waiting: string | null }>;
    successors: WbsLink[];
    internal_links: number;
    hold_points: Array<{ id: string; type: string; description: string; due_date: string | null; source_entity: string | null; required_for?: string; activity_label?: string | null; work_order_code?: string | null; source_title?: string | null }>;
  };
}

export type ProgressMethod = "duration" | "budget" | "manual";
export const PROGRESS_METHOD_LABELS: Record<ProgressMethod, string> = {
  duration: "Planned duration (working days)",
  budget: "Approved budget value",
  manual: "Configured weights"
};

export interface WbsProgressItem {
  kind: "package" | "activity";
  id: string;
  code: string;
  name: string;
  status: string;
  progress: number;
  weight: number;
  share: number;
  activities?: number;
  budget?: number | null;
  manual_weight?: number | null;
  duration_days?: number | null;
  source?: "work_orders" | "completed" | "manual";
  work_orders?: Array<{ code: string; activity: string; status: string; planned_quantity: number | null; actual_quantity: number; unit: string | null; approved_logs: number }>;
}

export interface WbsProgress {
  id: string;
  code: string;
  name: string;
  progress: number | null;
  status: string;
  method: ProgressMethod;
  basis: ProgressMethod;
  activities: number;
  completed: number;
  items: WbsProgressItem[];
}

export interface WbsLink {
  id: string;
  lag_days: number;
  link_type?: LinkType;
  location_name?: string | null;
  predecessor_started?: boolean;
  predecessor_id: string;
  predecessor_title: string;
  predecessor_status: string;
  predecessor_wbs: string | null;
  successor_id: string;
  successor_title: string;
  successor_status: string;
  successor_wbs: string | null;
}

export interface WbsImpact { children: number; links: Array<{ table: string; label: string; count: number }> }
export interface WbsHistoryEvent { id: string; event_type: string; changes: Record<string, unknown>; created_at: string; actor: string }

export type AssignmentResourceType = "worker" | "crew" | "equipment" | "supplier" | "subcontractor" | "material";
export interface ProjectResourceAssignment {
  id: string;
  project_id: string;
  resource_type: AssignmentResourceType;
  resource_id: string;
  from_date: string | null;
  to_date: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CompanyUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
  is_active: boolean;
  failed_login_count: number;
  locked_until: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
  company_roles: Array<{ id: string; key: string; name: string }>;
  projects: Array<{ membership_id: string; project_id: string; project_name: string; role_key: string | null; role_name: string | null }>;
  person: { worker_id: string; employee_no: string; name: string } | null;
}

export interface PersonInfo {
  worker_id: string; user_id: string | null; email: string | null; login_active: boolean | null;
  projects: Array<{ project_id: string; project_name: string; job: string | null }>;
}

export interface DailyLog {
  id: string;
  project_id: string;
  work_order_id: string | null;
  crew_id: string | null;
  log_date: string;
  foreman_user_id: string;
  weather: string | null;
  shift: string | null;
  summary: string | null;
  status: "Draft" | "Submitted" | "Approved" | "Rejected";
  submitted_at: string | null;
  approved_at: string | null;
  approved_by: string | null;
  rejected_at: string | null;
  rejected_by: string | null;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
  work_order_code?: string | null;
  work_order_activity?: string | null;
  crew_name?: string | null;
  foreman_name?: string | null;
  approved_by_name?: string | null;
  warnings?: string[];
}

export interface ProjectMembership {
  id: string;
  project_id: string;
  user_id: string;
  role: ProjectRole;
  role_id: string | null;
  role_key: string | null;
  role_name: string | null;
  created_at: string;
  user: { email: string; full_name: string };
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: Record<string, unknown> | null) { super(message); }
}

export interface ServiceRecordInput {
  equipment_id: string; service_date: string; service_type: "Scheduled service" | "Repair" | "Inspection" | "Breakdown";
  status: "Scheduled" | "Completed"; performed_by: string | null; cost: number | null; notes: string;
}

let previewJob: string | null = null;
export function setPreviewJob(name: string | null) { previewJob = name; }

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (previewJob && (init.method ?? "GET").toUpperCase() !== "GET" && !path.startsWith("/platform/notifications")) {
    throw new ApiError(`You are seeing the system as ${previewJob}. Nothing is saved in a preview — press Stop preview at the top first.`, 423, null);
  }
  const send = () => fetch(`${baseUrl}/api${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      ...init.headers
    }
  });

  let response = await send();
  if (response.status === 401) {
    if (await refreshSession()) {
      response = await send();
    } else {
      notifySessionExpired();
    }
  }

  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(body?.error ?? `Request failed (${response.status})`, response.status, body);
  }
  if ((init.method ?? "GET").toUpperCase() !== "GET" && !path.startsWith("/platform/notifications")) cache.expireAll();
  return body as T;
}

const servicePath = (service: string, projectId: string) => service === "projects" ? `/projects/${projectId}` : `/${service}/projects/${projectId}`;

function listQuery(options: ListOptions = {}) {
  const query = new URLSearchParams();
  if (options.limit) query.set("limit", String(options.limit));
  if (options.cursor) query.set("cursor", options.cursor);
  if (options.q) query.set("q", options.q);
  if (options.sort) query.set("sort", options.sort);
  for (const [key, value] of Object.entries(options.filters ?? {})) query.set(`filter[${key}]`, value);
  const value = query.toString();
  return value ? `?${value}` : "";
}

function normalizeListPage<T>(value: ListPage<T> | T[] | null | undefined): ListPage<T> {
  if (Array.isArray(value)) return { items: value, next_cursor: null };
  return { items: Array.isArray(value?.items) ? value.items : [], next_cursor: value?.next_cursor ?? null };
}

export const api = {
  getPublicBranding: () => request<PublicBranding>("/public/branding"),
  getCompanySettings: () => request<CompanySettings>("/platform/admin/settings"),
  listCompanyRoles: () => request<CompanyRole[]>("/auth/admin/roles"),
  listJobs: () => request<JobSetup[]>("/auth/admin/jobs"),
  listJobChanges: (roleId?: string) => request<JobChange[]>(`/auth/admin/jobs/history${roleId ? `?role_id=${roleId}` : ""}`),
  saveJobPermissions: (id: string, permissions: string[]) => request<{ added: string[]; removed: string[] }>(`/auth/admin/jobs/${id}/permissions`, { method: "PUT", body: JSON.stringify({ permissions }) }),
  resetJob: (id: string) => request<{ added: string[]; removed: string[] }>(`/auth/admin/jobs/${id}/reset`, { method: "POST", body: "{}" }),
  copyJob: (id: string, name: string) => request<CompanyRole>(`/auth/admin/jobs/${id}/copy`, { method: "POST", body: JSON.stringify({ name }) }),
  renameJob: (id: string, name: string) => request<{ id: string; name: string }>(`/auth/admin/jobs/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  deleteJob: (id: string) => request<void>(`/auth/admin/jobs/${id}`, { method: "DELETE" }),
  listCompanyUsers: () => request<CompanyUser[]>("/auth/admin/users"),
  createCompanyUser: (input: { email: string; full_name: string; password: string; role_key: string; project_id?: string; project_role_key?: string; worker_id?: string }) =>
    request<CompanyUser>("/auth/admin/users", { method: "POST", body: JSON.stringify(input) }),
  linkLoginToPerson: (userId: string, workerId: string | null) =>
    request<CompanyUser>(`/auth/admin/users/${userId}/person`, { method: "PUT", body: JSON.stringify({ worker_id: workerId }) }),
  listPeople: () => request<PersonInfo[]>("/resources/company/people"),
  updateCompanyUser: (id: string, input: { full_name?: string; is_active?: boolean; role_key?: string }) =>
    request<CompanyUser>(`/auth/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  resetCompanyUserPassword: (id: string, password: string) =>
    request<{ status: string }>(`/auth/admin/users/${id}/reset-password`, { method: "POST", body: JSON.stringify({ password }) }),
  listCompanyResources: (resource: CompanyResourceKey) =>
    request<CompanyResourceRecord[]>(`/resources/company/${resource}`),
  createCompanyResource: (resource: CompanyResourceKey, input: Record<string, unknown>) =>
    request<CompanyResourceRecord>(`/resources/company/${resource}`, { method: "POST", body: JSON.stringify(input) }),
  updateCompanyResource: (resource: CompanyResourceKey, id: string, input: Record<string, unknown>) =>
    request<CompanyResourceRecord>(`/resources/company/${resource}/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteCompanyResource: (resource: CompanyResourceKey, id: string) =>
    request<null>(`/resources/company/${resource}/${id}`, { method: "DELETE" }),
  listCrewMembers: () =>
    request<CrewMember[]>("/resources/company/crew-members"),
  listSupplierMaterials: () =>
    request<SupplierMaterial[]>("/resources/company/supplier-materials"),
  setMaterialSuppliers: (materialId: string, suppliers: Array<Pick<SupplierMaterial, "supplier_id" | "lead_time_days" | "rate" | "preferred">>) =>
    request<SupplierMaterial[]>(`/resources/company/materials/${materialId}/suppliers`, { method: "PUT", body: JSON.stringify({ suppliers }) }),
  setCrewMembers: (crewId: string, workerIds: string[]) =>
    request<CrewMember[]>(`/resources/company/crews/${crewId}/members`, { method: "PUT", body: JSON.stringify({ worker_ids: workerIds }) }),
  listLocations: (projectId: string) => request<TreeRecord[]>(`/projects/${projectId}/locations`),
  createLocation: (projectId: string, input: { parent_id?: string | null; name: string; type: "site" | "building" | "level" | "zone" }) =>
    request<TreeRecord>(`/projects/${projectId}/locations`, { method: "POST", body: JSON.stringify(input) }),
  updateLocation: (projectId: string, id: string, input: Record<string, unknown>) =>
    request<TreeRecord>(`/projects/${projectId}/locations/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteLocation: (projectId: string, id: string) =>
    request<null>(`/projects/${projectId}/locations/${id}`, { method: "DELETE" }),
  listWbs: (projectId: string) => request<TreeRecord[]>(`/projects/${projectId}/wbs`),
  createWbs: (projectId: string, input: Record<string, unknown>) =>
    request<TreeRecord>(`/projects/${projectId}/wbs`, { method: "POST", body: JSON.stringify(input) }),
  updateWbs: (projectId: string, id: string, input: Record<string, unknown>) =>
    request<TreeRecord>(`/projects/${projectId}/wbs/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteWbs: (projectId: string, id: string) =>
    request<null>(`/projects/${projectId}/wbs/${id}`, { method: "DELETE" }),
  getWbs: (projectId: string, id: string) => request<WbsDetail>(`/projects/${projectId}/wbs/${id}`),
  getWbsImpact: (projectId: string, id: string) => request<WbsImpact>(`/projects/${projectId}/wbs/${id}/impact`),
  getWbsProgress: (projectId: string, id: string) => request<WbsProgress>(`/projects/${projectId}/wbs/${id}/progress`),
  getWbsHistory: (projectId: string, id: string) => request<WbsHistoryEvent[]>(`/projects/${projectId}/wbs/${id}/history`),
  duplicateWbs: (projectId: string, id: string, includeChildren: boolean) =>
    request<TreeRecord>(`/projects/${projectId}/wbs/${id}/duplicate`, { method: "POST", body: JSON.stringify({ include_children: includeChildren }) }),
  listAssignments: (projectId: string) => request<ProjectResourceAssignment[]>(`/projects/${projectId}/assignments`),
  createAssignment: (projectId: string, input: { resource_type: AssignmentResourceType; resource_id: string; from_date?: string | null; to_date?: string | null; active?: boolean }) =>
    request<ProjectResourceAssignment>(`/projects/${projectId}/assignments`, { method: "POST", body: JSON.stringify(input) }),
  deleteAssignment: (projectId: string, id: string) =>
    request<null>(`/projects/${projectId}/assignments/${id}`, { method: "DELETE" }),
  getProjectAccess: (projectId: string) => request<ProjectAccess>(`/projects/${projectId}/access`),
  listProjectRoles: (projectId: string) => request<Array<{ id: string; key: string; name: string }>>(`/projects/${projectId}/roles`),
  listDailyLogs: (projectId: string) => request<DailyLog[]>(`/field/projects/${projectId}/daily-logs`),
  getDailyLog: (projectId: string, logId: string) => request<DailyLogDetail>(`/field/projects/${projectId}/daily-logs/${logId}`),
  createDailyLog: (projectId: string, input: { log_date: string; work_order_id?: string | null; crew_id?: string | null; weather?: string | null; shift?: string | null; summary?: string | null }) =>
    request<DailyLog>(`/field/projects/${projectId}/daily-logs`, { method: "POST", body: JSON.stringify(input) }),
  updateDailyLog: (projectId: string, logId: string, input: { log_date?: string; work_order_id?: string | null; crew_id?: string | null; weather?: string | null; shift?: string | null; summary?: string | null }) =>
    request<{ status: string }>(`/field/projects/${projectId}/daily-logs/${logId}`, { method: "PATCH", body: JSON.stringify(input) }),
  saveDailyLogLines: (projectId: string, logId: string, input: DailyLogLines) =>
    request<{ status: string }>(`/field/projects/${projectId}/daily-logs/${logId}/lines`, { method: "PUT", body: JSON.stringify(input) }),
  commandDailyLog: (projectId: string, logId: string, command: "submit" | "approve" | "reject" | "reopen", body?: Record<string, unknown>) =>
    request<DailyLog>(`/field/projects/${projectId}/daily-logs/${logId}/${command}`, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  signProjectAttachment: (projectId: string) =>
    request<{ cloud_name: string; api_key: string; timestamp: number; signature: string; folder: string }>(`/platform/projects/${projectId}/attachments/sign`, { method: "POST" }),
  confirmProjectAttachment: (projectId: string, input: { entity_type: "daily_log" | "work_order" | "inspection" | "issue" | "wbs_node"; entity_id: string; public_id: string; secure_url: string; resource_type: "image" | "raw" | "video"; format?: string; filename?: string; mime_type?: string; size_bytes?: number }) =>
    request<Record<string, unknown>>(`/platform/projects/${projectId}/attachments`, { method: "POST", body: JSON.stringify(input) }),
  listNotifications: () => request<AppNotification[]>("/platform/notifications"),
  markNotificationRead: (id: string) => request<{ status: string }>(`/platform/notifications/${id}/read`, { method: "POST" }),
  markAllNotificationsRead: () => request<{ status: string }>("/platform/notifications/read-all", { method: "POST" }),
  listTimesheets: (projectId: string) => request<Row[]>(`/field/projects/${projectId}/timesheets`),
  listTimesheetLines: (projectId: string, id: string) => request<Row[]>(`/field/projects/${projectId}/timesheets/${id}/lines`),
  commandTimesheet: (projectId: string, id: string, command: "submit" | "approve" | "reject" | "reopen") =>
    request<{ id: string; status: string }>(`/field/projects/${projectId}/timesheets/${id}/${command}`, { method: "POST" }),
  getSchedule: (projectId: string) => request<Schedule>(`/projects/${projectId}/schedule`),
  moveActivity: (projectId: string, input: { activity_id: string; start_date: string; duration_days: number; apply: boolean }) =>
    request<MovePreview>(`/projects/${projectId}/schedule/move`, { method: "POST", body: JSON.stringify(input) }),
  listBaselines: (projectId: string) => request<ScheduleBaseline[]>(`/projects/${projectId}/schedule/baselines`),
  getBaseline: (projectId: string, id: string) => request<BaselineComparison>(`/projects/${projectId}/schedule/baselines/${id}`),
  createBaseline: (projectId: string, input: { name: string; note?: string | null }) =>
    request<ScheduleBaseline>(`/projects/${projectId}/schedule/baselines`, { method: "POST", body: JSON.stringify(input) }),
  deleteBaseline: (projectId: string, id: string) => request<null>(`/projects/${projectId}/schedule/baselines/${id}`, { method: "DELETE" }),
  listActivities: (projectId: string, wbsNodeId?: string) => request<ActivityRecord[]>(`/projects/${projectId}/activities${wbsNodeId ? `?wbs_node_id=${wbsNodeId}` : ""}`),
  getActivity: (projectId: string, id: string) => request<ActivityRecord>(`/projects/${projectId}/activities/${id}`),
  createActivity: (projectId: string, input: ActivityInput) => request<ActivityRecord>(`/projects/${projectId}/activities`, { method: "POST", body: JSON.stringify(input) }),
  updateActivity: (projectId: string, id: string, input: ActivityInput) => request<ActivityRecord>(`/projects/${projectId}/activities/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteActivity: (projectId: string, id: string) => request<null>(`/projects/${projectId}/activities/${id}`, { method: "DELETE" }),
  addScheduleLink: (projectId: string, input: ScheduleLinkInput & { predecessor_id: string; successor_id: string }) =>
    request<Row>(`/projects/${projectId}/schedule/links`, { method: "POST", body: JSON.stringify(input) }),
  updateScheduleLink: (projectId: string, linkId: string, input: ScheduleLinkInput) =>
    request<Row>(`/projects/${projectId}/schedule/links/${linkId}`, { method: "PATCH", body: JSON.stringify(input) }),
  addHoldPoint: (projectId: string, activityId: string, input: HoldPointInput) =>
    request<HoldPoint>(`/projects/${projectId}/activities/${activityId}/hold-points`, { method: "POST", body: JSON.stringify(input) }),
  setHoldPoint: (projectId: string, holdId: string, command: "clear" | "reopen") =>
    request<Row>(`/projects/${projectId}/hold-points/${holdId}/${command}`, { method: "POST" }),
  deleteHoldPoint: (projectId: string, holdId: string) => request<null>(`/projects/${projectId}/hold-points/${holdId}`, { method: "DELETE" }),
  deleteScheduleLink: (projectId: string, linkId: string) => request<null>(`/projects/${projectId}/schedule/links/${linkId}`, { method: "DELETE" }),
  getReadinessSummary: (projectId: string) => request<ReadinessSummary>(`/projects/${projectId}/readiness-summary`),
  listSequenceTemplates: () => request<SequenceTemplate[]>("/projects/sequence-templates"),
  createSequenceTemplate: (input: SequenceTemplateInput) => request<SequenceTemplate>("/projects/sequence-templates", { method: "POST", body: JSON.stringify(input) }),
  updateSequenceTemplate: (id: string, input: SequenceTemplateInput) => request<SequenceTemplate>(`/projects/sequence-templates/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteSequenceTemplate: (id: string) => request<null>(`/projects/sequence-templates/${id}`, { method: "DELETE" }),
  applySequence: (projectId: string, packageId: string, input: { template_id: string; start_date: string; dry_run?: boolean }) =>
    request<SequencePlan>(`/projects/${projectId}/wbs/${packageId}/apply-sequence`, { method: "POST", body: JSON.stringify(input) }),
  getProgress: (projectId: string) => request<Progress>(`${servicePath("reporting", projectId)}/progress`),
  listPlant: (projectId: string) => request<Row[]>(`/resources/projects/${projectId}/plant`),
  listServiceRecords: (projectId: string) => request<Row[]>(`/resources/projects/${projectId}/service-records`),
  saveServiceRecord: (projectId: string, id: string | null, input: ServiceRecordInput) =>
    request<{ id: string }>(`/resources/projects/${projectId}/service-records${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(input) }),
  deleteServiceRecord: (projectId: string, id: string) => request<null>(`/resources/projects/${projectId}/service-records/${id}`, { method: "DELETE" }),
  listRequisitionLines: (projectId: string, id: string) => request<Row[]>(`/resources/projects/${projectId}/requisitions/${id}/lines`),
  listProcurementPurchaseOrders: (projectId: string) => request<Row[]>(`/resources/projects/${projectId}/procurement/purchase-orders`),
  deleteMaterialRequirement: (projectId: string, id: string) => request<null>(`/resources/projects/${projectId}/material-requirements/${id}`, { method: "DELETE" }),
  updateBoqItem: (projectId: string, id: string, input: Row) => request<Row>(`/resources/projects/${projectId}/boq/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  listSubcontractClaims: (projectId: string, id: string) => request<Row[]>(`/resources/projects/${projectId}/subcontracts/${id}/claims`),
  createSubcontractClaim: (projectId: string, id: string, input: { claim_date: string; gross_amount: number; retention_amount?: number; approve?: boolean }) =>
    request<Row>(`/resources/projects/${projectId}/subcontracts/${id}/claims`, { method: "POST", body: JSON.stringify(input) }),
  listBudgetLines: (projectId: string) => request<Row[]>(`/cost/projects/${projectId}/budget-lines`),
  createBudgetLine: (projectId: string, input: { cost_code_id: string; wbs_node_id?: string | null; category: string; amount: number; qty?: number; hours?: number }) =>
    request<Row>(`/cost/projects/${projectId}/budget-lines`, { method: "POST", body: JSON.stringify(input) }),
  updateBudgetLine: (projectId: string, id: string, input: Row) => request<Row>(`/cost/projects/${projectId}/budget-lines/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteBudgetLine: (projectId: string, id: string) => request<null>(`/cost/projects/${projectId}/budget-lines/${id}`, { method: "DELETE" }),
  createLabourRate: (input: { worker_id?: string | null; trade_id?: string | null; regular: number; overtime: number; effective_from: string; effective_to?: string | null }) =>
    request<Row>("/cost/company/labour-rates", { method: "POST", body: JSON.stringify(input) }),
  createEquipmentRate: (input: { equipment_id?: string | null; equipment_class?: string | null; hourly: number; idle_hourly: number; effective_from: string; effective_to?: string | null }) =>
    request<Row>("/cost/company/equipment-rates", { method: "POST", body: JSON.stringify(input) }),
  saveCompanySettings: (input: Pick<CompanySettings, "name" | "currency" | "timezone" | "week_start" | "report_header">) =>
    request<CompanySettings>("/platform/admin/settings", { method: "PUT", body: JSON.stringify(input) }),
  listProjects: () => request<Project[]>("/projects"),
  createProject: (input: { name: string; status?: ProjectStatus }) =>
    request<Project>("/projects", { method: "POST", body: JSON.stringify(input) }),
  updateProject: (id: string, input: Partial<Pick<Project, "name" | "status">>) =>
    request<Project>(`/projects/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  listWorkOrders: (projectId: string, options: ListOptions = {}) =>
    request<ListPage<WorkOrder> | WorkOrder[]>(`${servicePath("field", projectId)}/work-orders${listQuery(options)}`).then(normalizeListPage),
  createWorkOrder: (projectId: string, input: WorkOrderInput) =>
    request<WorkOrder>(`${servicePath("field", projectId)}/work-orders`, { method: "POST", body: JSON.stringify(input) }),
  updateWorkOrder: (projectId: string, id: string, input: Partial<WorkOrderInput> & Partial<Pick<WorkOrder, "status">>) =>
    request<WorkOrder>(`${servicePath("field", projectId)}/work-orders/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  updateWorkOrderQuantity: (projectId: string, id: string, actual_quantity: number) =>
    request<WorkOrder>(`${servicePath("field", projectId)}/work-orders/${id}/quantity`, { method: "POST", body: JSON.stringify({ actual_quantity }) }),
  commandWorkOrder: (projectId: string, id: string, command: "release" | "start" | "hold" | "complete" | "close" | "reopen") =>
    request<WorkOrder>(`${servicePath("field", projectId)}/work-orders/${id}/${command}`, { method: "POST" }),
  getProjectSummary: (projectId: string) => request<ProjectSummary>(`${servicePath("reporting", projectId)}/summary`),
  listCostLedger: (projectId: string) => request<Array<Record<string, unknown>>>(`/cost/projects/${projectId}/cost-ledger`),
  getCostReport: (projectId: string) => request<Array<Record<string, unknown>>>(`/cost/projects/${projectId}/cost-report`),
  listCommitments: (projectId: string) => request<Array<Record<string, unknown>>>(`/cost/projects/${projectId}/commitments`),
  listBoq: (projectId: string) => request<Array<Record<string, unknown>>>(`/resources/projects/${projectId}/boq`),
  createBoqItem: (projectId: string, input: { item_no: string; description: string; qty: number; rate: number; wbs_node_id?: string | null; cost_code_id?: string | null; unit_id?: string | null }) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/boq`, { method: "POST", body: JSON.stringify(input) }),
  deleteBoqItem: (projectId: string, id: string) => request<null>(`/resources/projects/${projectId}/boq/${id}`, { method: "DELETE" }),
  listMaterialRequirements: (projectId: string) => request<Array<Record<string, unknown>>>(`/resources/projects/${projectId}/material-requirements`),
  createMaterialRequirement: (projectId: string, input: { material_id?: string | null; boq_item_id?: string | null; activity_id?: string | null; qty: number; need_by?: string | null }) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/material-requirements`, { method: "POST", body: JSON.stringify(input) }),
  getMaterialPlan: (projectId: string) => request<MaterialPlan>(`/resources/projects/${projectId}/material-requirements/plan`),
  getProcurementActions: (projectId: string) => request<{ today: string; items: ProcurementActionItem[] }>(`/resources/projects/${projectId}/procurement-actions`),
  snoozeProcurementAction: (projectId: string, input: { key: string; until: string | null; note?: string }) =>
    request<{ key: string; snoozed_until: string | null }>(`/resources/projects/${projectId}/procurement-actions/snooze`, { method: "POST", body: JSON.stringify(input) }),
  getProcurementOwners: (projectId: string) => request<ProcurementOwners>(`/resources/projects/${projectId}/procurement-owners`),
  setProcurementOwner: (projectId: string, category: string, userId: string | null) =>
    request<{ category: string; user_id: string | null }>(`/resources/projects/${projectId}/procurement-owners`, { method: "PUT", body: JSON.stringify({ category, user_id: userId }) }),
  setRequirementOwner: (projectId: string, requirementId: string, ownerId: string | null) =>
    request<{ id: string; owner_id: string | null }>(`/resources/projects/${projectId}/material-requirements/${requirementId}/owner`, { method: "PUT", body: JSON.stringify({ owner_id: ownerId }) }),
  getEmailStatus: () => request<{ configured: boolean }>("/platform/notifications/email-status"),
  listReorderLevels: (projectId: string) => request<ReorderLine[]>(`/resources/projects/${projectId}/stock/reorder-levels`),
  setReorderLevel: (projectId: string, materialId: string, input: { min_qty: number; reorder_qty: number | null }) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/stock/reorder-levels/${materialId}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteReorderLevel: (projectId: string, materialId: string) =>
    request<null>(`/resources/projects/${projectId}/stock/reorder-levels/${materialId}`, { method: "DELETE" }),
  listRequisitions: (projectId: string) => request<Array<Record<string, unknown>>>(`/resources/projects/${projectId}/requisitions`),
  createRequisition: (projectId: string, input: { need_by?: string | null; lines: Array<Record<string, unknown>> }) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/requisitions`, { method: "POST", body: JSON.stringify(input) }),
  commandRequisition: (projectId: string, id: string, command: "submit" | "approve" | "reject" | "convert-to-po", body?: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/requisitions/${id}/${command}`, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  listPurchaseOrderLines: (projectId: string, poId: string) => request<Array<Record<string, unknown>>>(`/resources/projects/${projectId}/purchase-orders/${poId}/lines`),
  createPurchaseOrderLine: (projectId: string, poId: string, input: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/purchase-orders/${poId}/lines`, { method: "POST", body: JSON.stringify(input) }),
  approvePurchaseOrder: (projectId: string, poId: string, note?: string) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/purchase-orders/${poId}/approve`, { method: "POST", body: JSON.stringify({ note: note || undefined }) }),
  listSupplierInvoices: (projectId: string) => request<Array<Record<string, unknown>>>(`/resources/projects/${projectId}/supplier-invoices`),
  listSupplierInvoiceLines: (projectId: string, id: string) => request<Array<Record<string, unknown>>>(`/resources/projects/${projectId}/supplier-invoices/${id}/lines`),
  listPurchaseOrderToBill: (projectId: string, poId: string) => request<InvoiceOrderLine[]>(`/resources/projects/${projectId}/purchase-orders/${poId}/to-bill`),
  createSupplierInvoice: (projectId: string, input: { purchase_order_id: string; invoice_date: string; due_date: string | null; tax_amount: number; lines: Array<{ purchase_order_line_id: string; qty: number; rate: number }> }) =>
    request<{ id: string; status: string }>(`/resources/projects/${projectId}/supplier-invoices`, { method: "POST", body: JSON.stringify(input) }),
  commandSupplierInvoice: (projectId: string, id: string, command: "recheck" | "approve" | "reject" | "pay", body: { note?: string; paid_on?: string; payment_ref?: string } = {}) =>
    request<{ id: string; status: string }>(`/resources/projects/${projectId}/supplier-invoices/${id}/${command}`, { method: "POST", body: JSON.stringify(body) }),
  listSupplierReturns: (projectId: string) => request<Row[]>(`/resources/projects/${projectId}/supplier-returns`),
  listSupplierReturnLines: (projectId: string, id: string) => request<Row[]>(`/resources/projects/${projectId}/supplier-returns/${id}/lines`),
  listReturnable: (projectId: string, poId: string, storeId?: string) =>
    request<{ store_id: string | null; lines: ReturnableLine[] }>(`/resources/projects/${projectId}/purchase-orders/${poId}/returnable${storeId ? `?store_id=${storeId}` : ""}`),
  createSupplierReturn: (projectId: string, input: { purchase_order_id: string; store_id: string; return_date: string; reason: string; remedy: "Replace" | "Credit"; lines: Array<{ purchase_order_line_id: string; qty: number }> }) =>
    request<{ id: string; number: string | null; status: string; credit_expected: number }>(`/resources/projects/${projectId}/supplier-returns`, { method: "POST", body: JSON.stringify(input) }),
  recordReturnCredit: (projectId: string, id: string, input: { credit_note_date: string; credit_amount: number }) =>
    request<{ id: string; status: string }>(`/resources/projects/${projectId}/supplier-returns/${id}/credit`, { method: "POST", body: JSON.stringify(input) }),
  listPoChangeable: (projectId: string, poId: string) => request<ChangeableLine[]>(`/resources/projects/${projectId}/purchase-orders/${poId}/changeable`),
  listPoRevisions: (projectId: string, poId: string) => request<Row[]>(`/resources/projects/${projectId}/purchase-orders/${poId}/revisions`),
  changePurchaseOrder: (projectId: string, poId: string, input: { reason: string; required_date?: string | null; lines: Array<{ id: string; qty: number; rate: number }> }) =>
    request<{ id: string; revision: number; needs_approval: boolean; price_rises: string[] }>(`/resources/projects/${projectId}/purchase-orders/${poId}/change`, { method: "POST", body: JSON.stringify(input) }),
  getPoEmailRecipients: (projectId: string, poId: string) =>
    request<{ to: string[]; me: string | null; supplier_name: string | null }>(`/resources/projects/${projectId}/purchase-orders/${poId}/email-recipients`),
  emailPurchaseOrder: (projectId: string, poId: string, input: { message?: string; copy_me?: boolean }) =>
    request<{ id: string; emailed_to: string; revision: number }>(`/resources/projects/${projectId}/purchase-orders/${poId}/email`, { method: "POST", body: JSON.stringify(input) }),
  cancelPurchaseOrder: (projectId: string, poId: string, reason: string) =>
    request<{ id: string; status: string }>(`/resources/projects/${projectId}/purchase-orders/${poId}/cancel`, { method: "POST", body: JSON.stringify({ reason }) }),
  getSupplierScorecard: (projectId: string) => request<Row[]>(`/resources/projects/${projectId}/supplier-scorecard`),
  getPoApprovalCheck: (projectId: string, poId: string) => request<PoApprovalCheck>(`/resources/projects/${projectId}/purchase-orders/${poId}/approval-check`),
  listStores: (projectId: string) => request<Array<Record<string, unknown>>>(`/resources/projects/${projectId}/stores`),
  createStore: (projectId: string, input: StoreInput) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/stores`, { method: "POST", body: JSON.stringify(input) }),
  updateStore: (projectId: string, storeId: string, input: StoreInput) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/stores/${storeId}`, { method: "PATCH", body: JSON.stringify(input) }),
  setPurchaseOrderDeliverTo: (projectId: string, poId: string, storeId: string | null) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/purchase-orders/${poId}/deliver-to`, { method: "PUT", body: JSON.stringify({ store_id: storeId }) }),
  listStock: (projectId: string) => request<Array<Record<string, unknown>>>(`/resources/projects/${projectId}/stock`),
  postStockMovement: (projectId: string, movement: "issue" | "transfer" | "return" | "adjust" | "receipt", input: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/stock/${movement}`, { method: "POST", body: JSON.stringify(input) }),
  listGoodsReceipts: (projectId: string) => request<Array<Record<string, unknown>>>(`/resources/projects/${projectId}/goods-receipts`),
  createGoodsReceipt: (projectId: string, input: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/goods-receipts`, { method: "POST", body: JSON.stringify(input) }),
  postGoodsReceipt: (projectId: string, id: string) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/goods-receipts/${id}/post`, { method: "POST" }),
  listSubcontracts: (projectId: string) => request<Array<Record<string, unknown>>>(`/resources/projects/${projectId}/subcontracts`),
  getLegacyStockMismatches: (projectId: string) => request<Array<Record<string, unknown>>>(`/resources/projects/${projectId}/legacy-stock-mismatches`),
  createSubcontract: (projectId: string, input: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/resources/projects/${projectId}/subcontracts`, { method: "POST", body: JSON.stringify(input) }),
  setSubcontractCostCode: (projectId: string, id: string, costCodeId: string) =>
    request<Row>(`/resources/projects/${projectId}/subcontracts/${id}/cost-code`, { method: "PUT", body: JSON.stringify({ cost_code_id: costCodeId }) }),
  listConstraints: (projectId: string) => request<Row[]>(`/field/projects/${projectId}/constraints`),
  createConstraint: (projectId: string, input: { work_order_id: string; type: string; description: string; source_entity?: "inspections" | "site_issues" | null; source_id?: string | null; due_date?: string | null }) =>
    request<Row>(`/field/projects/${projectId}/constraints`, { method: "POST", body: JSON.stringify(input) }),
  commandConstraint: (projectId: string, id: string, command: "clear" | "reopen") =>
    request<Row>(`/field/projects/${projectId}/constraints/${id}/${command}`, { method: "POST" }),
  listUnpricedLines: (projectId: string) => request<Row[]>(`/field/projects/${projectId}/daily-logs/unpriced`),
  postMissingCosts: (projectId: string) =>
    request<{ posted: number; still_missing: number; warnings: string[] }>(`/field/projects/${projectId}/daily-logs/post-missing-costs`, { method: "POST" }),
  listLabourRates: () => request<Array<Record<string, unknown>>>("/cost/company/labour-rates"),
  listEquipmentRates: () => request<Array<Record<string, unknown>>>("/cost/company/equipment-rates"),
  getProjectSettings: (projectId: string) => request<ProjectSettings>(`/projects/${projectId}/settings`),
  saveProjectSettings: (projectId: string, input: ProjectSettingsInput) =>
    request<ProjectSettings>(`/projects/${projectId}/settings`, { method: "PUT", body: JSON.stringify(input) }),
  listProjectMemberships: (projectId: string) => request<ProjectMembership[]>(`/projects/${projectId}/memberships`),
  listProjectPeople: (projectId: string) => request<Array<{ id: string; email: string; full_name: string }>>(`/projects/${projectId}/people`),
  addProjectMembership: (projectId: string, input: { email?: string; user_id?: string; role_key: string }) =>
    request<ProjectMembership>(`/projects/${projectId}/memberships`, { method: "POST", body: JSON.stringify(input) }),
  updateProjectMembership: (projectId: string, membershipId: string, roleKey: string) =>
    request<ProjectMembership>(`/projects/${projectId}/memberships/${membershipId}`, { method: "PATCH", body: JSON.stringify({ role_key: roleKey }) }),
  deleteProjectMembership: (projectId: string, membershipId: string) =>
    request<null>(`/projects/${projectId}/memberships/${membershipId}`, { method: "DELETE" })
};

const entityPath = (key: EntityKey, projectId: string) => `${servicePath(ENTITIES[key].service, projectId)}/${ENTITIES[key].path}`;

export function entityApi(key: EntityKey) {
  return {
    list: (projectId: string, options: ListOptions = {}) =>
      request<ListPage<EntityRecord> | EntityRecord[]>(`${entityPath(key, projectId)}${listQuery(options)}`).then(normalizeListPage),
    create: (projectId: string, input: EntityInput) =>
      request<EntityRecord>(entityPath(key, projectId), { method: "POST", body: JSON.stringify(input) }),
    update: (projectId: string, id: string, input: EntityInput) =>
      request<EntityRecord>(`${entityPath(key, projectId)}/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
    remove: (projectId: string, id: string) => request<null>(`${entityPath(key, projectId)}/${id}`, { method: "DELETE" })
  };
}

export function listHistory(service: ServiceName, projectId: string, options: { entity?: EntityKey; limit?: number } = {}) {
  const query = new URLSearchParams({ limit: String(options.limit ?? 50), ...(options.entity ? { entity: options.entity } : {}) });
  return request<HistoryEvent[]>(`${servicePath(service, projectId)}/history?${query}`);
}
