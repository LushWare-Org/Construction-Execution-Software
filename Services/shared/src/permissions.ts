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
