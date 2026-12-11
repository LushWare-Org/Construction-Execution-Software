import { describe, expect, it } from "vitest";
import { hasPermission, resolveProjectPermission } from "./permissions.js";

describe("project permissions", () => {
  it("uses configured role permissions when present", () => {
    expect(hasPermission("work_orders.approve", ["work_orders.approve"], "viewer")).toBe(true);
    expect(hasPermission("work_orders.approve", ["work_orders.view"], "viewer")).toBe(false);
  });

  it("preserves legacy project role behavior", () => {
    expect(hasPermission("work_orders.edit", [], "contributor")).toBe(true);
    expect(hasPermission("work_orders.delete", [], "contributor")).toBe(false);
    expect(hasPermission("work_orders.delete", [], "manager")).toBe(true);
    expect(hasPermission("work_orders.approve", [], "viewer")).toBe(false);
  });

  it("does not inherit legacy permissions for configured roles", () => {
    expect(resolveProjectPermission("work_orders.delete", ["work_orders.view"], "manager", false)).toBe(false);
    expect(resolveProjectPermission("work_orders.delete", ["work_orders.delete"], "viewer", false)).toBe(true);
  });

  it("maps compatibility access levels to permission keys", () => {
    expect(resolveProjectPermission("read", [], "viewer")).toBe(true);
    expect(resolveProjectPermission("write", [], "contributor")).toBe(true);
    expect(resolveProjectPermission("manage", [], "manager")).toBe(true);
    expect(resolveProjectPermission("manage", [], "contributor")).toBe(false);
  });
});
