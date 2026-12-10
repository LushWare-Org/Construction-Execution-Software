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

export type WorkspaceModule = "wbs" | "planning" | "procurement" | "workforce" | "equipment" | "cost" | "quality" | "coordination" | "progress" | "reports" | "help";

export interface WorkspaceModuleRecord {
  id: string;
  project_id: string;
  module: WorkspaceModule;
  title: string;
  subtitle: string;
  status: string;
  details: Record<string, unknown>;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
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

export type ProjectRole = "owner" | "manager" | "contributor" | "viewer";

export interface ProjectMembership {
  id: string;
  project_id: string;
  user_id: string;
  role: ProjectRole;
  created_at: string;
  user: { email: string; full_name: string };
}

/**
 * Calls the CEMS API gateway. The session cookies go along automatically; when the
 * short-lived access cookie has expired, the session is refreshed once and the call retried.
 */
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = () => fetch(`${baseUrl}/api${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "content-type": "application/json",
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

export const api = {
  listProjects: () => request<Project[]>("/projects"),
  createProject: (input: { name: string; status?: ProjectStatus }) =>
    request<Project>("/projects", { method: "POST", body: JSON.stringify(input) }),
  updateProject: (id: string, input: Partial<Pick<Project, "name" | "status">>) =>
    request<Project>(`/projects/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  listWorkOrders: (projectId: string) => request<WorkOrder[]>(`/projects/${projectId}/work-orders`),
  createWorkOrder: (projectId: string, input: Pick<WorkOrder, "activity" | "location"> & Partial<Pick<WorkOrder, "crew" | "planned_quantity" | "unit">>) =>
    request<WorkOrder>(`/projects/${projectId}/work-orders`, { method: "POST", body: JSON.stringify(input) }),
  updateWorkOrder: (projectId: string, id: string, input: Pick<WorkOrder, "status">) =>
    request<WorkOrder>(`/projects/${projectId}/work-orders/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  listModuleRecords: (projectId: string, module: WorkspaceModule) =>
    request<WorkspaceModuleRecord[]>(`/projects/${projectId}/modules/${module}`),
  createModuleRecord: (projectId: string, module: WorkspaceModule, input: Pick<WorkspaceModuleRecord, "title"> & Partial<Pick<WorkspaceModuleRecord, "subtitle" | "status" | "details">>) =>
    request<WorkspaceModuleRecord>(`/projects/${projectId}/modules/${module}`, { method: "POST", body: JSON.stringify(input) }),
  updateModuleRecord: (projectId: string, module: WorkspaceModule, id: string, input: Partial<Pick<WorkspaceModuleRecord, "title" | "subtitle" | "status" | "details">>) =>
    request<WorkspaceModuleRecord>(`/projects/${projectId}/modules/${module}/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteModuleRecord: (projectId: string, module: WorkspaceModule, id: string) =>
    request<null>(`/projects/${projectId}/modules/${module}/${id}`, { method: "DELETE" }),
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
