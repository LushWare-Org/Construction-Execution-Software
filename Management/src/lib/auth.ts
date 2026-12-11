/**
 * Talks to the CEMS auth-service. The session lives in httpOnly cookies set by the
 * server, so this file never sees or stores a token: it only asks the server.
 */
import { cache } from "./cache";
export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
}

const baseUrl = import.meta.env.VITE_API_URL ?? "";

function authFetch(path: string, init: RequestInit = {}) {
  return fetch(`${baseUrl}/api/auth${path}`, {
    signal: AbortSignal.timeout(20_000),
    ...init,
    credentials: "include",
    headers: { "content-type": "application/json", ...init.headers }
  });
}

async function readBody(response: Response): Promise<any> {
  if (response.status === 204) return null;
  return response.json().catch(() => null);
}

function errorMessage(response: Response, body: any, fallback: string): string {
  if (typeof body?.error === "string") return body.error;
  return `${fallback} (HTTP ${response.status})`;
}

let refreshing: Promise<AuthUser | null> | null = null;

/**
 * Gets new session cookies with the refresh cookie. Parallel callers share one request.
 * Returns null when the user has to sign in again.
 */
export function refreshSession(): Promise<AuthUser | null> {
  refreshing ??= (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await authFetch("/refresh", { method: "POST", body: "{}" });
      if (response.ok) return ((await readBody(response))?.user as AuthUser | undefined) ?? null;
      // 409: another tab refreshed at the same moment; its new cookies are already ours.
      if (response.status !== 409) return null;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return null;
  })().catch(() => null).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function getSession(): Promise<AuthUser | null> {
  const response = await authFetch("/session");
  if (response.status === 401) return refreshSession();
  return response.ok ? readBody(response) : null;
}

export async function login(email: string, password: string): Promise<AuthUser> {
  const response = await authFetch("/login", { method: "POST", body: JSON.stringify({ email, password }) });
  const body = await readBody(response);
  if (!response.ok) throw new Error(errorMessage(response, body, "Login failed"));
  return body.user as AuthUser;
}

export async function logout(): Promise<void> {
  cache.clear();
  await authFetch("/logout", { method: "POST", body: "{}" });
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const response = await authFetch("/change-password", {
    method: "POST",
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword })
  });
  if (!response.ok) throw new Error(errorMessage(response, await readBody(response), "Could not change password"));
}

/** Lets the app return to the sign-in screen when a session can no longer be refreshed. */
type Listener = () => void;
const expiredListeners = new Set<Listener>();

export function onSessionExpired(listener: Listener): () => void {
  expiredListeners.add(listener);
  return () => expiredListeners.delete(listener);
}

export function notifySessionExpired() {
  expiredListeners.forEach((listener) => listener());
}
