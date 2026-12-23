import type { ProjectRole } from "./service.js";

export type PermissionAction = "view" | "create" | "edit" | "delete" | "approve" | "admin";
export type PermissionKey = `${string}.${PermissionAction}`;
export type ProjectAccess = "read" | "write" | "manage";

const legacyActions: Record<ProjectRole, ReadonlySet<PermissionAction>> = {
  owner: new Set(["view", "create", "edit", "delete", "approve", "admin"]),
  manager: new Set(["view", "create", "edit", "delete", "approve"]),
  contributor: new Set(["view", "create", "edit"]),
  viewer: new Set(["view"])
};

const compatibilityRoles: Record<ProjectAccess, ReadonlySet<ProjectRole>> = {
  read: new Set(["owner", "manager", "contributor", "viewer"]),
  write: new Set(["owner", "manager", "contributor"]),
  manage: new Set(["owner", "manager"])
};

const compatibilityPermissions: Record<ProjectAccess, readonly PermissionKey[]> = {
  read: ["projects.view"],
  write: ["projects.edit"],
  manage: ["projects.admin"]
};

export const PERMISSION_MODULES = [
  "projects", "project_memberships", "wbs_nodes", "locations", "project_assignments", "wbs_packages", "schedule_activities",
  "work_orders", "daily_logs", "timesheets", "boq", "material_requirements", "requisitions", "purchase_orders", "goods_receipts", "supplier_invoices", "supplier_returns",
  "stores", "stock", "subcontracts", "suppliers", "deliveries", "crews", "attendance", "equipment", "service_records",
  "cost_items", "progress_entries", "site_issues", "inspections", "support_requests", "attachments", "notifications",
  "labour_rates", "equipment_rates",
  "work_constraints", "schedule_timeline", "schedule_links", "cost_budget", "cost_committed", "cost_spent", "workforce_people",
  "equipment_plant", "material_order_plan", "project_details", "work_templates", "job_guide", "progress_page", "material_needs_list", "procurement_escalations",
  "dash_numbers", "dash_needs", "dash_start", "dash_tour", "dash_setup", "dash_readiness", "dash_status", "dash_money", "dash_orders"
] as const;

const PERMISSION_ACTIONS: readonly PermissionAction[] = ["view", "create", "edit", "delete", "approve", "admin"];

export function effectivePermissions(explicitPermissions: readonly string[], legacyRole: ProjectRole, legacyFallback: boolean): string[] {
  const granted = new Set(explicitPermissions);
  if (legacyFallback) {
    for (const module of PERMISSION_MODULES) {
      for (const action of PERMISSION_ACTIONS) if (legacyActions[legacyRole].has(action)) granted.add(`${module}.${action}`);
    }
  }
  return [...granted].sort();
}

export function permissionFor(module: string, action: PermissionAction): PermissionKey {
  return `${module}.${action}`;
}

export function hasPermission(
  permission: PermissionKey,
  explicitPermissions: readonly string[],
  legacyRole: ProjectRole
): boolean {
  const action = permission.slice(permission.lastIndexOf(".") + 1) as PermissionAction;
  return explicitPermissions.includes(permission) || legacyActions[legacyRole].has(action);
}

export function resolveProjectPermission(
  permission: PermissionKey | ProjectAccess,
  explicitPermissions: readonly string[],
  legacyRole: ProjectRole,
  legacyFallback = true
): boolean {
  if (permission === "read" || permission === "write" || permission === "manage") {
    if (legacyFallback) return compatibilityRoles[permission].has(legacyRole);
    return compatibilityPermissions[permission].some((key) => explicitPermissions.includes(key));
  }
  return explicitPermissions.includes(permission) || (legacyFallback && legacyActions[legacyRole].has(permission.slice(permission.lastIndexOf(".") + 1) as PermissionAction));
}
