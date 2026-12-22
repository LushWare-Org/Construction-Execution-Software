import { useEffect, useState } from "react";
import { api, type CompanyResourceKey, type CompanyResourceRecord, type ProjectMembership, type ProjectResourceAssignment, type Row, type TreeRecord } from "../../../lib/api";
import { cache } from "../../../lib/cache";
import type { Option } from "./components";

export type RefKey = CompanyResourceKey | "wbs" | "locations" | "stores" | "members" | "assignments";

export interface Refs {
  rows: Partial<Record<RefKey, Array<CompanyResourceRecord | TreeRecord | Row | ProjectMembership | ProjectResourceAssignment>>>;
  options: (key: RefKey, onlyAssigned?: boolean) => Option[];
  label: (key: RefKey, id: unknown) => string;
  find: (key: RefKey, id: unknown) => Record<string, unknown> | undefined;
  loading: boolean;
  reload: () => void;
}

const assignmentType: Partial<Record<RefKey, string>> = { workers: "worker", crews: "crew", equipment: "equipment", suppliers: "supplier", subcontractors: "subcontractor", materials: "material" };

function labelOf(key: RefKey, row: Record<string, unknown>) {
  if (key === "members") {
    const member = row as unknown as ProjectMembership;
    return member.user.full_name || member.user.email;
  }
  if (key === "workers") return `${String(row.name)} (${String(row.employee_no)})${row.teams ? ` · ${String(row.teams)}` : ""}`;
  if (key === "equipment") return `${String(row.asset_tag)} — ${String(row.name)}`;
  if (key === "units") return String(row.code);
  if (row.code && row.name) return `${String(row.code)} — ${String(row.name)}`;
  return String(row.name ?? row.code ?? row.id);
}

const projectScoped = new Set<RefKey>(["wbs", "locations", "stores", "members", "assignments"]);
const cacheKey = (projectId: string, key: RefKey) => `refs:${projectScoped.has(key) ? projectId : "company"}:${key}`;

function fetchRef(projectId: string, key: RefKey): Promise<unknown[]> {
  if (key === "wbs") return projectId ? api.listWbs(projectId) : Promise.resolve([]);
  if (key === "locations") return projectId ? api.listLocations(projectId) : Promise.resolve([]);
  if (key === "stores") return projectId ? api.listStores(projectId) : Promise.resolve([]);
  if (key === "members") return projectId ? api.listProjectMemberships(projectId) : Promise.resolve([]);
  if (key === "assignments") return projectId ? api.listAssignments(projectId) : Promise.resolve([]);
  return api.listCompanyResources(key);
}

function cachedRows(projectId: string, keys: RefKey[]) {
  const rows: Refs["rows"] = {};
  for (const key of keys) {
    const hit = cache.get<unknown[]>(cacheKey(projectId, key));
    if (hit) rows[key] = hit as never;
  }
  return rows;
}

const withAssignments = (keys: RefKey[]) => keys.some((key) => assignmentType[key]) && !keys.includes("assignments") ? [...keys, "assignments" as const] : keys;

export function useRefs(projectId: string, keys: RefKey[]): Refs {
  const keyList = keys.join(",");
  const [rows, setRows] = useState<Refs["rows"]>(() => cachedRows(projectId, withAssignments(keys)));
  const [loading, setLoading] = useState(() => withAssignments(keys).some((key) => !cache.get(cacheKey(projectId, key))));
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const wanted = withAssignments(keyList.split(",").filter(Boolean) as RefKey[]);
    const cached = cachedRows(projectId, wanted);
    setRows(cached);
    const stale = wanted.filter((key) => version > 0 || !cache.get(cacheKey(projectId, key)) || !cache.isFresh(cacheKey(projectId, key)));
    const missing = stale.some((key) => !cached[key]);
    setLoading(missing);
    if (stale.length === 0) return;
    Promise.allSettled(stale.map(async (key) => [key, await fetchRef(projectId, key)] as const)).then((results) => {
      if (cancelled) return;
      const next: Refs["rows"] = { ...cached };
      for (const result of results) {
        if (result.status !== "fulfilled") continue;
        cache.set(cacheKey(projectId, result.value[0]), result.value[1]);
        next[result.value[0]] = result.value[1] as never;
      }
      setRows(next);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [projectId, keyList, version]);

  function list(key: RefKey) { return (rows[key] ?? []) as Array<Record<string, unknown>>; }

  return {
    rows,
    loading,
    reload: () => setVersion((value) => value + 1),
    find: (key, id) => list(key).find((row) => row.id === id),
    label: (key, id) => {
      if (!id) return "—";
      const row = list(key).find((item) => item.id === id);
      return row ? labelOf(key, row) : "—";
    },
    options: (key, onlyAssigned = false) => {
      let items = list(key).filter((row) => row.active !== false);
      const type = assignmentType[key];
      if (onlyAssigned && type) {
        const assigned = new Set(list("assignments").filter((row) => row.resource_type === type && row.active !== false).map((row) => row.resource_id));
        if (assigned.size > 0) items = items.filter((row) => assigned.has(row.id));
      }
      return items.map((row) => ({ value: String(key === "members" ? (row as unknown as ProjectMembership).user_id : row.id), label: labelOf(key, row) }));
    }
  };
}
