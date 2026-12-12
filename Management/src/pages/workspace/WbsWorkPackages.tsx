import { useState, type FormEvent } from "react";
import { Map, Network, Plus } from "lucide-react";
import { api, type TreeRecord } from "../../lib/api";
import { Dialog, Empty, ModuleFrame, Notice, Pagination, Panel, Pill, Select, TableToolbar, TabBar, day, inputClass, labelClass, linkButtonClass, tdClass, thClass, useAction, useLoader, usePage } from "./modules/components";
import { useRefs } from "./modules/refs";
import type { Can, ModulePageProps } from "./modules/types";

type Mode = "WBS" | "Locations";
const wbsTypes = [{ value: "phase", label: "Phase" }, { value: "area", label: "Area" }, { value: "package", label: "Work package" }];
const locationTypes = [{ value: "site", label: "Site" }, { value: "building", label: "Building" }, { value: "level", label: "Level" }, { value: "zone", label: "Zone" }];
const wbsStatuses = ["Not started", "In progress", "Complete", "On hold"].map((value) => ({ value, label: value }));

function ordered(rows: TreeRecord[]) {
  const children = new globalThis.Map<string | null, TreeRecord[]>();
  for (const row of rows) {
    const key = rows.some((item) => item.id === row.parent_id) ? row.parent_id : null;
    children.set(key, [...(children.get(key) ?? []), row]);
  }
  const result: Array<TreeRecord & { depth: number }> = [];
  const walk = (parent: string | null, depth: number) => {
    for (const row of (children.get(parent) ?? []).sort((left, right) => left.code.localeCompare(right.code, undefined, { numeric: true }))) {
      result.push({ ...row, depth });
      walk(row.id, depth + 1);
    }
  };
  walk(null, 0);
  return result;
}

export function WbsWorkPackages({ projectLabel, selectedProjectId, can }: ModulePageProps) {
  const [mode, setMode] = useState<Mode>("WBS");
  return <ModuleFrame title="Work Breakdown Structure (WBS) & Work Packages" description="Project breakdown and locations." projectLabel={projectLabel}>
    <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={["WBS", "Locations"]} active={mode} onChange={(value) => setMode(value as Mode)} /></section>
    {!selectedProjectId ? <Panel title="Structure" icon={Network}><Empty>Select a project first.</Empty></Panel> : <Tree key={mode} mode={mode} projectId={selectedProjectId} can={can} />}
  </ModuleFrame>;
}

function Tree({ mode, projectId, can }: { mode: Mode; projectId: string; can: Can }) {
  const list = useLoader(() => mode === "WBS" ? api.listWbs(projectId) : api.listLocations(projectId), [projectId, mode], [] as TreeRecord[]);
  const refs = useRefs(projectId, mode === "WBS" ? ["locations", "members"] : []);
  const action = useAction();
  const [editing, setEditing] = useState<Partial<TreeRecord> | null>(null);
  const permission = mode === "WBS" ? "wbs_nodes" : "locations";
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const orderedRows = ordered(list.data);
  const rows = orderedRows.filter((row) => (!typeFilter || row.type === typeFilter) && `${row.code} ${row.name} ${row.type} ${row.status ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const { rows: pageRows, ...paging } = usePage(rows, `${mode}|${search}|${typeFilter}`);

  async function remove(row: TreeRecord) {
    if (!window.confirm(`Delete ${row.code} ${row.name}? Items below it are deleted too.`)) return;
    const done = await action.run(() => mode === "WBS" ? api.deleteWbs(projectId, row.id) : api.deleteLocation(projectId, row.id), "Deleted.");
    if (done !== undefined) void list.reload();
  }

  return <Panel title={mode === "WBS" ? "Work breakdown structure" : "Locations"} icon={mode === "WBS" ? Network : Map} action={can(`${permission}.create`) ? (mode === "WBS" ? "Add WBS item" : "Add location") : undefined} onAction={() => setEditing({})} primaryAction>
    <div className="grid gap-2 p-3">
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
      <TableToolbar
        search={search}
        onSearch={setSearch}
        placeholder={mode === "WBS" ? "Search WBS code or name…" : "Search locations…"}
        filterValue={typeFilter}
        onFilterChange={setTypeFilter}
        filterOptions={(mode === "WBS" ? wbsTypes : locationTypes).map((item) => ({ value: item.value, label: item.label }))}
        filterLabel={mode === "WBS" ? "All types" : "All location types"}
      />
    </div>
    {rows.length === 0 ? <Empty>{list.loading ? "Loading…" : "Nothing yet."}</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left">
      <thead><tr>{["Code / name", "Type", ...(mode === "WBS" ? ["Location", "Planned", "Status"] : []), ""].map((heading, index) => <th key={index} className={thClass}>{heading}</th>)}</tr></thead>
      <tbody>{pageRows.map((row) => <tr key={row.id} className="border-t border-slate-100 hover:bg-slate-50">
        <td className={tdClass}><div style={{ paddingLeft: row.depth * 20 }} className="flex items-center gap-2">{row.depth > 0 && <span className="text-slate-300">└</span>}<strong className="text-blue-700">{row.code}</strong><span className="text-slate-800">{row.name}</span></div></td>
        <td className={`${tdClass} capitalize`}>{row.type}</td>
        {mode === "WBS" && <>
          <td className={tdClass}>{refs.label("locations", row.location_id)}</td>
          <td className={tdClass}>{row.planned_start || row.planned_finish ? `${day(row.planned_start)} → ${day(row.planned_finish)}` : "—"}</td>
          <td className={tdClass}>{row.status ? <Pill>{row.status}</Pill> : "—"}</td>
        </>}
        <td className={`${tdClass} text-right`}><div className="flex justify-end gap-3">
          {can(`${permission}.create`) && <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-slate-600" onClick={() => setEditing({ parent_id: row.id })}><Plus size={12} />Child</button>}
          {can(`${permission}.edit`) && <button type="button" className={linkButtonClass} onClick={() => setEditing(row)}>Edit</button>}
          {can(`${permission}.delete`) && <button type="button" className="text-xs font-bold text-red-600" onClick={() => void remove(row)}>Delete</button>}
        </div></td>
      </tr>)}</tbody>
    </table></div>}
    <Pagination {...paging} />
    {editing && <NodeDialog mode={mode} projectId={projectId} node={editing} parents={rows} locations={refs.options("locations")} members={refs.options("members")} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); action.setNotice("Saved."); void list.reload(); }} />}
  </Panel>;
}

function NodeDialog({ mode, projectId, node, parents, locations, members, onClose, onSaved }: { mode: Mode; projectId: string; node: Partial<TreeRecord>; parents: Array<TreeRecord & { depth: number }>; locations: Array<{ value: string; label: string }>; members: Array<{ value: string; label: string }>; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    code: node.code ?? "", name: node.name ?? "", parent_id: node.parent_id ?? "", type: node.type ?? (mode === "WBS" ? "package" : "zone"),
    location_id: node.location_id ?? "", responsible_user_id: node.responsible_user_id ?? "", planned_start: node.planned_start?.slice(0, 10) ?? "", planned_finish: node.planned_finish?.slice(0, 10) ?? "", status: node.status ?? "Not started"
  });
  const action = useAction();
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const parentOptions = parents.filter((row) => row.id !== node.id && !(node.path && row.path.startsWith(`${node.path}.`))).map((row) => ({ value: row.id, label: `${"  ".repeat(row.depth)}${row.code} — ${row.name}` }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const base = { code: form.code.trim(), name: form.name.trim(), parent_id: form.parent_id || null, type: form.type };
    const input = mode === "WBS" ? { ...base, location_id: form.location_id || null, responsible_user_id: form.responsible_user_id || null, planned_start: form.planned_start || null, planned_finish: form.planned_finish || null, status: form.status } : base;
    const saved = await action.run(() => node.id
      ? mode === "WBS" ? api.updateWbs(projectId, node.id, input) : api.updateLocation(projectId, node.id, input)
      : mode === "WBS" ? api.createWbs(projectId, input) : api.createLocation(projectId, input as { code: string; name: string; parent_id: string | null; type: "site" | "building" | "level" | "zone" }));
    if (saved) onSaved();
  }

  return <Dialog title={node.id ? `Edit ${node.code}` : mode === "WBS" ? "Add WBS item" : "Add location"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error} wide={mode === "WBS"}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass}>Code (letters, numbers, - _)<input autoFocus required pattern="[A-Za-z0-9_\-]+" value={form.code} onChange={(event) => set("code")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Name<input required value={form.name} onChange={(event) => set("name")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Under<Select value={form.parent_id} onChange={set("parent_id")} options={parentOptions} placeholder="Top level" /></label>
      <label className={labelClass}>Type<Select value={form.type} onChange={set("type")} options={mode === "WBS" ? wbsTypes : locationTypes} /></label>
      {mode === "WBS" && <>
        <label className={labelClass}>Location<Select value={form.location_id} onChange={set("location_id")} options={locations} placeholder="Not set" /></label>
        <label className={labelClass}>Responsible<Select value={form.responsible_user_id} onChange={set("responsible_user_id")} options={members} placeholder="Not set" /></label>
        <label className={labelClass}>Planned start<input type="date" value={form.planned_start} onChange={(event) => set("planned_start")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Planned finish<input type="date" min={form.planned_start || undefined} value={form.planned_finish} onChange={(event) => set("planned_finish")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Status<Select value={form.status} onChange={set("status")} options={wbsStatuses} /></label>
      </>}
    </div>
  </Dialog>;
}
