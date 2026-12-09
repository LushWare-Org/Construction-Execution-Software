import { supabase } from "./supabase";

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

/** Calls the CEMS API gateway with the signed-in user's access token. */
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;

  const response = await fetch(`${baseUrl}/api${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers
    }
  });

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
    request<Project>(`/projects/${id}`, { method: "PATCH", body: JSON.stringify(input) })
};
