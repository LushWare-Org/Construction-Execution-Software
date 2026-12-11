import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Boxes, Map, Network, Plus, UsersRound } from "lucide-react";
import { api, type AssignmentResourceType, type CompanyResourceKey, type CompanyResourceRecord, type ProjectResourceAssignment, type TreeRecord } from "../../lib/api";
import { ModuleFrame, Panel, TabBar, primaryButtonClass, secondaryButtonClass } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

const resourceTabs: Array<{ key: CompanyResourceKey; label: string }> = [
  { key: "trades", label: "Trades" }, { key: "workers", label: "Workers" }, { key: "crews", label: "Crews" },
  { key: "equipment", label: "Equipment" }, { key: "suppliers", label: "Suppliers" },
  { key: "subcontractors", label: "Subcontractors" }, { key: "materials", label: "Materials" },
  { key: "units", label: "Units" }, { key: "cost-codes", label: "Cost codes" }
];

const setupTabs = ["Company resources", "WBS & locations", "Assignments"];
const inputClass = "rounded border border-slate-300 bg-white px-3 py-2 text-sm";

export function CompanyProjectSetup(props: ModulePageProps) {
  const [tab, setTab] = useState(setupTabs[0]);
  return <ModuleFrame title="Company & Project Setup" description="Master data, scope structure and resource assignments." projectLabel={props.projectLabel}>
    <TabBar tabs={setupTabs} active={tab} onChange={setTab} />
    {tab === "Company resources" && <CompanyResources />}
    {tab === "WBS & locations" && <ProjectTrees projectId={props.selectedProjectId} />}
    {tab === "Assignments" && <ProjectAssignments projectId={props.selectedProjectId} />}
  </ModuleFrame>;
}

function CompanyResources() {
  const [resource, setResource] = useState<CompanyResourceKey>("trades");
  const [rows, setRows] = useState<CompanyResourceRecord[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showForm, setShowForm] = useState(false);

  async function load(next = resource) {
    setError("");
    try { setRows(await api.listCompanyResources(next)); }
    catch (reason) { setError((reason as Error).message); }
  }

  useEffect(() => { void load(resource); }, [resource]);

  async function create(input: Record<string, unknown>) {
    try {
      const created = await api.createCompanyResource(resource, input);
      setRows((current) => [...current, created]);
      setNotice("Resource created"); setShowForm(false);
    } catch (reason) { setError((reason as Error).message); }
  }

  async function remove(row: CompanyResourceRecord) {
    if (!window.confirm(`Delete ${String(row.name ?? row.code ?? row.asset_tag ?? "this resource")}?`)) return;
    try { await api.deleteCompanyResource(resource, row.id); setRows((current) => current.filter((item) => item.id !== row.id)); setNotice("Resource deleted"); }
    catch (reason) { setError((reason as Error).message); }
  }

  return <div className="grid gap-3 lg:grid-cols-[180px_minmax(0,1fr)]">
    <aside className="border-r border-slate-200 pr-2"><div className="grid gap-1">{resourceTabs.map((item) => <button key={item.key} type="button" onClick={() => setResource(item.key)} className={`rounded px-3 py-2 text-left text-xs font-bold ${resource === item.key ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-50"}`}>{item.label}</button>)}</div></aside>
    <div>
      {(error || notice) && <div className={`mb-3 rounded border px-3 py-2 text-xs ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</div>}
      <Panel title={resourceTabs.find((item) => item.key === resource)?.label ?? "Resources"} icon={Boxes} action="Add" onAction={() => setShowForm(true)} primaryAction>
        {showForm && <ResourceForm resource={resource} onSubmit={create} onCancel={() => setShowForm(false)} />}
        <ResourceTable rows={rows} onDelete={remove} />
      </Panel>
    </div>
  </div>;
}

function ResourceForm({ resource, onSubmit, onCancel }: { resource: CompanyResourceKey; onSubmit: (input: Record<string, unknown>) => Promise<void>; onCancel: () => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  async function submit(event: FormEvent) { event.preventDefault(); const input: Record<string, unknown> = { ...values }; if (input.active === undefined) input.active = true; await onSubmit(input); }
  const set = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const fields: Record<CompanyResourceKey, Array<{ key: string; label: string; required?: boolean }>> = {
    units: [{ key: "code", label: "Unit code", required: true }, { key: "name", label: "Name", required: true }],
    "cost-codes": [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "default_category", label: "Default category" }],
    trades: [{ key: "code", label: "Trade code", required: true }, { key: "name", label: "Name", required: true }],
    workers: [{ key: "employee_no", label: "Employee no.", required: true }, { key: "name", label: "Name", required: true }, { key: "employment_type", label: "Employment type", required: true }],
    crews: [{ key: "code", label: "Crew code", required: true }, { key: "name", label: "Name", required: true }],
    equipment: [{ key: "asset_tag", label: "Asset tag", required: true }, { key: "name", label: "Name", required: true }, { key: "class", label: "Class", required: true }, { key: "ownership", label: "Ownership", required: true }],
    suppliers: [{ key: "code", label: "Supplier code", required: true }, { key: "name", label: "Name", required: true }, { key: "category", label: "Category", required: true }, { key: "email", label: "Email" }],
    subcontractors: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }],
    materials: [{ key: "code", label: "Material code", required: true }, { key: "name", label: "Name", required: true }, { key: "category", label: "Category", required: true }]
  };

  return <form onSubmit={submit} className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 xl:grid-cols-4">
    {fields[resource].map((field) => <label key={field.key} className="grid gap-1 text-xs font-semibold text-slate-700">{field.label}
      {field.key === "employment_type" ? <select required={field.required} value={values[field.key] ?? "Employee"} onChange={(event) => set(field.key, event.target.value)} className={inputClass}><option>Employee</option><option>Contractor</option><option>Casual</option></select>
      : field.key === "ownership" ? <select required={field.required} value={values[field.key] ?? "Own"} onChange={(event) => set(field.key, event.target.value)} className={inputClass}><option>Own</option><option>Rented</option><option>Leased</option></select>
      : <input required={field.required} value={values[field.key] ?? ""} onChange={(event) => set(field.key, event.target.value)} className={inputClass} />}
    </label>)}
    <div className="flex items-end gap-2"><button type="submit" className={primaryButtonClass}><Plus size={14} />Create</button><button type="button" onClick={onCancel} className={secondaryButtonClass}>Cancel</button></div>
  </form>;
}

function ResourceTable({ rows, onDelete }: { rows: CompanyResourceRecord[]; onDelete: (row: CompanyResourceRecord) => void }) {
  const columns = rows[0] ? Object.keys(rows[0]).filter((key) => !["created_at", "updated_at", "path"].includes(key)).slice(0, 7) : ["code", "name"];
  return <div className="overflow-x-auto"><table className="w-full min-w-[620px] border-collapse text-left"><thead><tr>{columns.map((column) => <th key={column} className="bg-slate-50 px-3 py-2 text-xs font-bold uppercase text-slate-500">{column.replaceAll("_", " ")}</th>)}<th className="bg-slate-50 px-3 py-2" /></tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="border-t border-slate-100 hover:bg-slate-50">{columns.map((column) => <td key={column} className="px-3 py-2 text-xs text-slate-700">{String(row[column] ?? "—")}</td>)}<td className="px-3 py-2 text-right"><button type="button" onClick={() => onDelete(row)} className="text-xs font-bold text-red-600">Delete</button></td></tr>)}</tbody></table>{rows.length === 0 && <p className="p-8 text-center text-xs text-slate-500">No records found.</p>}</div>;
}

export function ProjectTrees({ projectId }: { projectId: string }) {
  const [mode, setMode] = useState<"WBS" | "Locations">("WBS");
  const [wbs, setWbs] = useState<TreeRecord[]>([]);
  const [locations, setLocations] = useState<TreeRecord[]>([]);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");

  async function load() {
    if (!projectId) return;
    try { const [nextWbs, nextLocations] = await Promise.all([api.listWbs(projectId), api.listLocations(projectId)]); setWbs(nextWbs); setLocations(nextLocations); }
    catch (reason) { setError((reason as Error).message); }
  }
  useEffect(() => { void load(); }, [projectId]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!projectId) { setError("Select a project first."); return; }
    try {
      if (mode === "Locations") {
        await api.createLocation(projectId, { code, name, type: "zone", parent_id: parentId || null });
      } else {
        await api.createWbs(projectId, { code, name, type: "package", parent_id: parentId || null });
      }
      setCode(""); setName(""); setParentId(""); setError(""); await load();
    } catch (reason) { setError((reason as Error).message); }
  }

  async function remove(row: TreeRecord) {
    if (!window.confirm(`Delete ${row.name}?`)) return;
    try { mode === "Locations" ? await api.deleteLocation(projectId, row.id) : await api.deleteWbs(projectId, row.id); await load(); }
    catch (reason) { setError((reason as Error).message); }
  }

  const rows = mode === "WBS" ? wbs : locations;
  return <div>
    {error && <div className="mb-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
    <Panel title="Project structure" icon={Network}>
      <TabBar tabs={["WBS", "Locations"]} active={mode} onChange={(value) => setMode(value as "WBS" | "Locations")} />
      {!projectId ? <p className="p-8 text-center text-xs text-slate-500">Select a project first.</p> : <>
        <form onSubmit={create} className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-4 sm:items-end">
          <label className="grid gap-1 text-xs font-semibold text-slate-700">Code<input required value={code} onChange={(event) => setCode(event.target.value)} className={inputClass} /></label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">Name<input required value={name} onChange={(event) => setName(event.target.value)} className={inputClass} /></label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">Parent<select value={parentId} onChange={(event) => setParentId(event.target.value)} className={inputClass}><option value="">Top level</option>{rows.map((row) => <option key={row.id} value={row.id}>{row.code} — {row.name}</option>)}</select></label>
          <button type="submit" className={primaryButtonClass}><Plus size={14} />Add {mode === "WBS" ? "node" : "location"}</button>
        </form>
        <div className="overflow-x-auto"><table className="w-full min-w-[620px] border-collapse text-left"><thead><tr>{["Code", "Name", "Type", "Status", "Actions"].map((heading) => <th key={heading} className="bg-slate-50 px-3 py-2 text-xs font-bold uppercase text-slate-500">{heading}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="border-t border-slate-100"><td className="px-3 py-2 text-xs font-bold text-blue-700">{row.code}</td><td className="px-3 py-2 text-sm text-slate-700">{row.name}</td><td className="px-3 py-2 text-xs text-slate-600">{row.type}</td><td className="px-3 py-2 text-xs text-slate-600">{row.status ?? "—"}</td><td className="px-3 py-2 text-right"><button type="button" onClick={() => void remove(row)} className="text-xs font-bold text-red-600">Delete</button></td></tr>)}</tbody></table>{rows.length === 0 && <p className="p-8 text-center text-xs text-slate-500">No {mode === "WBS" ? "WBS nodes" : "locations"} found.</p>}</div>
      </>}
    </Panel>
  </div>;
}

function ProjectAssignments({ projectId }: { projectId: string }) {
  const [assignments, setAssignments] = useState<ProjectResourceAssignment[]>([]);
  const [resourceType, setResourceType] = useState<AssignmentResourceType>("crew");
  const [resources, setResources] = useState<CompanyResourceRecord[]>([]);
  const [resourceId, setResourceId] = useState("");
  const [error, setError] = useState("");

  async function load() {
    if (!projectId) return;
    try {
      setAssignments(await api.listAssignments(projectId));
      const key: CompanyResourceKey = resourceType === "worker" ? "workers" : resourceType === "crew" ? "crews" : resourceType === "equipment" ? "equipment" : resourceType === "supplier" ? "suppliers" : resourceType === "subcontractor" ? "subcontractors" : "materials";
      setResources(await api.listCompanyResources(key));
    } catch (reason) { setError((reason as Error).message); }
  }
  useEffect(() => { setResourceId(""); void load(); }, [projectId, resourceType]);

  const labelFor = (row: CompanyResourceRecord) => String(row.name ?? row.asset_tag ?? row.code ?? row.employee_no ?? row.id);
  const grouped = useMemo(() => assignments.reduce<Record<string, ProjectResourceAssignment[]>>((current, assignment) => {
    current[assignment.resource_type] ??= [];
    current[assignment.resource_type].push(assignment);
    return current;
  }, {}), [assignments]);

  return <Panel title="Project resource assignments" icon={UsersRound}>
    {error && <div className="m-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
    {!projectId ? <p className="p-8 text-center text-xs text-slate-500">Select a project first.</p> : <>
      <form onSubmit={async (event) => { event.preventDefault(); if (!resourceId) return; try { await api.createAssignment(projectId, { resource_type: resourceType, resource_id: resourceId, active: true }); setResourceId(""); await load(); } catch (reason) { setError((reason as Error).message); } }} className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-3 sm:items-end">
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Resource type<select value={resourceType} onChange={(event) => setResourceType(event.target.value as AssignmentResourceType)} className={inputClass}><option value="worker">Worker</option><option value="crew">Crew</option><option value="equipment">Equipment</option><option value="supplier">Supplier</option><option value="subcontractor">Subcontractor</option><option value="material">Material</option></select></label>
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Resource<select value={resourceId} onChange={(event) => setResourceId(event.target.value)} className={inputClass}><option value="">Select resource</option>{resources.map((row) => <option key={row.id} value={row.id}>{labelFor(row)}</option>)}</select></label>
        <button type="submit" disabled={!resourceId} className={`${primaryButtonClass} disabled:opacity-50`}><Plus size={14} />Assign to project</button>
      </form>
      <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">{["worker", "crew", "equipment", "supplier", "subcontractor", "material"].map((type) => <section key={type} className="rounded-md border border-slate-200"><header className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 text-xs font-bold uppercase text-slate-600"><Map size={14} />{type}s</header><div className="min-h-24 p-2">{(grouped[type] ?? []).length === 0 ? <p className="p-4 text-center text-xs text-slate-400">Not assigned</p> : (grouped[type] ?? []).map((assignment) => <div key={assignment.id} className="flex items-center justify-between border-b border-slate-100 px-2 py-2 text-xs"><span className="font-semibold text-slate-700">{assignment.resource_id.slice(0, 8)}…</span><button type="button" onClick={async () => { await api.deleteAssignment(projectId, assignment.id); await load(); }} className="text-red-600">Remove</button></div>)}</div></section>)}</div>
    </>}
  </Panel>;
}
