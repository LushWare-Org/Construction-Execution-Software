import { ENTITIES, type EntityKey, type ServiceName } from "@cems/entities";
import { notifySessionExpired, refreshSession } from "./auth";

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
  updated_by: string;
  created_at: string | null;
  updated_at: string | null;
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
}

export type ProjectRole = "owner" | "manager" | "contributor" | "viewer";

export interface CompanyRole {
  id: string;
  key: string;
  name: string;
  system: boolean;
}

export type CompanyResourceKey = "units" | "cost-codes" | "trades" | "workers" | "crews" | "equipment" | "suppliers" | "subcontractors" | "materials";
export type CompanyResourceRecord = Record<string, string | number | boolean | null> & { id: string };

export interface TreeRecord {
  id: string;
  project_id: string;
  parent_id: string | null;
  code: string;
  name: string;
  type: string;
  path: string;
  location_id?: string | null;
  responsible_user_id?: string | null;
  planned_start?: string | null;
  planned_finish?: string | null;
  status?: string;
  created_at: string;
  updated_at: string;
}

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
}

export interface ProjectMembership {
  id: string;
  project_id: string;
  user_id: string;
  role: ProjectRole;
  role_id: string | null;
  created_at: string;
  user: { email: string; full_name: string };
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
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
    throw new Error(body?.error ?? `Request failed (${response.status})`);
  }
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
  listCompanyUsers: () => request<CompanyUser[]>("/auth/admin/users"),
  createCompanyUser: (input: { email: string; full_name: string; password: string; role_key: string }) =>
    request<CompanyUser>("/auth/admin/users", { method: "POST", body: JSON.stringify(input) }),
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
  listLocations: (projectId: string) => request<TreeRecord[]>(`/projects/${projectId}/locations`),
  createLocation: (projectId: string, input: { parent_id?: string | null; code: string; name: string; type: "site" | "building" | "level" | "zone" }) =>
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
  listAssignments: (projectId: string) => request<ProjectResourceAssignment[]>(`/projects/${projectId}/assignments`),
  createAssignment: (projectId: string, input: { resource_type: AssignmentResourceType; resource_id: string; from_date?: string | null; to_date?: string | null; active?: boolean }) =>
    request<ProjectResourceAssignment>(`/projects/${projectId}/assignments`, { method: "POST", body: JSON.stringify(input) }),
  deleteAssignment: (projectId: string, id: string) =>
    request<null>(`/projects/${projectId}/assignments/${id}`, { method: "DELETE" }),
  listDailyLogs: (projectId: string) => request<DailyLog[]>(`/field/projects/${projectId}/daily-logs`),
  createDailyLog: (projectId: string, input: { log_date: string; work_order_id?: string | null; crew_id?: string | null; weather?: string | null; shift?: string | null; summary?: string | null }) =>
    request<DailyLog>(`/field/projects/${projectId}/daily-logs`, { method: "POST", body: JSON.stringify(input) }),
  saveDailyLogLines: (projectId: string, logId: string, input: Record<string, unknown>) =>
    request<{ status: string }>(`/field/projects/${projectId}/daily-logs/${logId}/lines`, { method: "PUT", body: JSON.stringify(input) }),
  commandDailyLog: (projectId: string, logId: string, command: "submit" | "approve" | "reject" | "reopen", body?: Record<string, unknown>) =>
    request<DailyLog>(`/field/projects/${projectId}/daily-logs/${logId}/${command}`, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  signCloudinaryAttachment: (projectId: string, entityId: string, entityType: "daily_log" | "work_order" | "inspection" | "issue" = "daily_log") =>
    request<{ cloud_name: string; api_key: string; timestamp: number; signature: string; folder: string }>("/platform/attachments/sign", { method: "POST", body: JSON.stringify({ project_id: projectId, entity_type: entityType, entity_id: entityId }) }),
  confirmAttachment: (input: { project_id: string; entity_type: "daily_log" | "work_order" | "inspection" | "issue"; entity_id: string; public_id: string; secure_url: string; resource_type: "image" | "raw" | "video"; format?: string; filename?: string; mime_type?: string; size_bytes?: number }) =>
    request<Record<string, unknown>>("/platform/attachments", { method: "POST", body: JSON.stringify(input) }),
  listNotifications: () => request<Array<Record<string, unknown>>>("/platform/notifications"),
  listTimesheets: (projectId: string) => request<Array<Record<string, unknown>>>(`/field/projects/${projectId}/timesheets`),
  commandTimesheet: (projectId: string, id: string, command: "submit" | "approve" | "reject" | "reopen") =>
    request<{ id: string; status: string }>(`/field/projects/${projectId}/timesheets/${id}/${command}`, { method: "POST" }),
  saveCompanySettings: (input: Pick<CompanySettings, "name" | "currency" | "timezone" | "week_start" | "report_header">) =>
    request<CompanySettings>("/platform/admin/settings", { method: "PUT", body: JSON.stringify(input) }),
  listProjects: () => request<Project[]>("/projects"),
  createProject: (input: { name: string; status?: ProjectStatus }) =>
    request<Project>("/projects", { method: "POST", body: JSON.stringify(input) }),
  updateProject: (id: string, input: Partial<Pick<Project, "name" | "status">>) =>
    request<Project>(`/projects/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  listWorkOrders: (projectId: string, options: ListOptions = {}) =>
    request<ListPage<WorkOrder> | WorkOrder[]>(`${servicePath("field", projectId)}/work-orders${listQuery(options)}`).then(normalizeListPage),
  createWorkOrder: (projectId: string, input: Pick<WorkOrder, "activity" | "location"> & Partial<Pick<WorkOrder, "crew" | "planned_quantity" | "unit">>) =>
    request<WorkOrder>(`${servicePath("field", projectId)}/work-orders`, { method: "POST", body: JSON.stringify(input) }),
  updateWorkOrder: (projectId: string, id: string, input: Pick<WorkOrder, "status">) =>
    request<WorkOrder>(`${servicePath("field", projectId)}/work-orders/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  updateWorkOrderQuantity: (projectId: string, id: string, actual_quantity: number) =>
    request<WorkOrder>(`${servicePath("field", projectId)}/work-orders/${id}/quantity`, { method: "POST", body: JSON.stringify({ actual_quantity }) }),
  commandWorkOrder: (projectId: string, id: string, command: "release" | "start" | "hold" | "complete" | "close" | "reopen") =>
    request<WorkOrder>(`${servicePath("field", projectId)}/work-orders/${id}/${command}`, { method: "POST" }),
  getProjectSummary: (projectId: string) => request<ProjectSummary>(`${servicePath("reporting", projectId)}/summary`),
  listCostLedger: (projectId: string) => request<Array<Record<string, unknown>>>(`/cost/projects/${projectId}/cost-ledger`),
  getCostReport: (projectId: string) => request<Array<Record<string, unknown>>>(`/cost/projects/${projectId}/cost-report`),
  listCommitments: (projectId: string) => request<Array<Record<string, unknown>>>(`/cost/projects/${projectId}/commitments`),
  listLabourRates: () => request<Array<Record<string, unknown>>>("/cost/company/labour-rates"),
  listEquipmentRates: () => request<Array<Record<string, unknown>>>("/cost/company/equipment-rates"),
  getProjectSettings: (projectId: string) => request<ProjectSettings>(`/projects/${projectId}/settings`),
  saveProjectSettings: (projectId: string, input: Pick<ProjectSettings, "name" | "timezone" | "currency" | "notes">) =>
    request<ProjectSettings>(`/projects/${projectId}/settings`, { method: "PUT", body: JSON.stringify(input) }),
  listProjectMemberships: (projectId: string) => request<ProjectMembership[]>(`/projects/${projectId}/memberships`),
  addProjectMembership: (projectId: string, input: { email: string; role: ProjectRole }) =>
    request<ProjectMembership>(`/projects/${projectId}/memberships`, { method: "POST", body: JSON.stringify(input) }),
  updateProjectMembership: (projectId: string, membershipId: string, role: ProjectRole) =>
    request<ProjectMembership>(`/projects/${projectId}/memberships/${membershipId}`, { method: "PATCH", body: JSON.stringify({ role }) }),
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
