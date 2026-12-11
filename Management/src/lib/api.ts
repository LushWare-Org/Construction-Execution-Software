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
}

export type ProjectRole = "owner" | "manager" | "contributor" | "viewer";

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
  getProjectSummary: (projectId: string) => request<ProjectSummary>(`${servicePath("reporting", projectId)}/summary`),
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
