import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types.js";

const serverAuthOptions = {
  autoRefreshToken: false,
  persistSession: false,
  detectSessionInUrl: false
} as const;

export function createServiceClient(url: string, serviceRoleKey: string) {
  return createClient<Database>(url, serviceRoleKey, { auth: serverAuthOptions });
}

export function createAnonClient(url: string, anonKey: string) {
  return createClient<Database>(url, anonKey, { auth: serverAuthOptions });
}
