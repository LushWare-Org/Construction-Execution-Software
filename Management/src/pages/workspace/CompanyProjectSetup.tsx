import { useState, type FormEvent } from "react";
import { Boxes, UsersRound } from "lucide-react";
import { api, type AssignmentResourceType, type CompanyResourceKey, type CompanyResourceRecord, type CrewMember } from "../../lib/api";
import { Dialog, Empty, Hint, ModuleFrame, Notice, Pagination, Panel, Pill, Select, TableToolbar, TabBar, day, inputClass, labelClass, linkButtonClass, primaryButtonClass, tdClass, text, thClass, useAction, useLoader, usePage, type Option } from "./modules/components";
import { useRefs, type RefKey, type Refs } from "./modules/refs";
import type { Can, ModulePageProps } from "./modules/types";

type FieldType = "text" | "select" | "ref" | "boolean" | "email" | "number";
interface Field { key: string; label: string; type?: FieldType; required?: boolean; options?: string[]; ref?: RefKey; column?: boolean; initial?: string; min?: number; max?: number }

const resources: Array<{ key: CompanyResourceKey; label: string; hint: string; fields: Field[] }> = [
  { key: "trades", label: "Trades", hint: "The skill a worker has, e.g. Mason or Steel fixer. Labour rates can be set per trade.", fields: [
    { key: "code", label: "Code", required: true, column: true }, { key: "name", label: "Name", required: true, column: true }] },
  { key: "workers", label: "Workers", hint: "Everyone who works on site. Only people listed here can be put on a daily log or timesheet.", fields: [
    { key: "employee_no", label: "Employee no.", required: true, column: true }, { key: "name", label: "Name", required: true, column: true },
    { key: "trade_id", label: "Trade", type: "ref", ref: "trades", column: true },
    { key: "employment_type", label: "Employment", type: "select", required: true, options: ["Employee", "Contractor", "Casual"], column: true }] },
  { key: "crews", label: "Crews", hint: "A gang run by one foreman, e.g. Concrete gang C3. Work orders and daily logs are issued to crews. Use Members to say who is in each crew, so the daily log can fill them in.", fields: [
    { key: "code", label: "Code", required: true, column: true }, { key: "name", label: "Name", required: true, column: true },
    { key: "trade_id", label: "Main trade", type: "ref", ref: "trades", column: true }] },
  { key: "equipment", label: "Equipment", hint: "Machines on site, owned or hired, e.g. EX-02 Excavator. Working and idle hours are logged daily and priced from plant rates.", fields: [
    { key: "asset_tag", label: "Asset tag", required: true, column: true }, { key: "name", label: "Name", required: true, column: true },
    { key: "class", label: "Class (e.g. Excavator 20t)", required: true, column: true },
    { key: "ownership", label: "Ownership", type: "select", required: true, options: ["Own", "Rented", "Leased"], column: true },
    { key: "supplier_id", label: "Hired from", type: "ref", ref: "suppliers" }] },
  { key: "suppliers", label: "Suppliers", hint: "Companies you buy or hire from. You pick one when a requisition becomes a purchase order.", fields: [
    { key: "code", label: "Code", required: true, column: true }, { key: "name", label: "Name", required: true, column: true },
    { key: "category", label: "Category", type: "select", required: true, options: ["Materials", "Plant hire", "Subcontract", "Services"], column: true },
    { key: "contact_name", label: "Contact", column: true }, { key: "phone", label: "Phone", column: true }, { key: "email", label: "Email", type: "email" }] },
  { key: "subcontractors", label: "Subcontractors", hint: "Companies you give part of the work to, e.g. electrical or plumbing. Used for subcontracts and their payment claims.", fields: [
    { key: "code", label: "Code", required: true, column: true }, { key: "name", label: "Name", required: true, column: true },
    { key: "trade_id", label: "Trade", type: "ref", ref: "trades", column: true }] },
  { key: "materials", label: "Materials", hint: "Everything you buy, store and use, e.g. Cement 50 kg bag. Tick \"Kept in store\" to track its stock.", fields: [
    { key: "code", label: "Code", required: true, column: true }, { key: "name", label: "Name", required: true, column: true },
    { key: "category", label: "Category", required: true, column: true }, { key: "unit_id", label: "Unit", type: "ref", ref: "units", column: true },
    { key: "lead_time_days", label: "Lead time (days from order to delivery)", type: "number", required: true, initial: "7", min: 0, max: 365, column: true },
    { key: "stocked", label: "Kept in store", type: "boolean", column: true }] },
  { key: "units", label: "Units", hint: "How quantities are measured: m, m², m³, t, nr, bag, hr. Use the same unit everywhere so progress adds up.", fields: [
    { key: "code", label: "Code", required: true, column: true }, { key: "name", label: "Name", required: true, column: true }] },
  { key: "cost-codes", label: "Cost codes", hint: "The headings budget and cost are reported under, e.g. 03-200 Concrete slabs. Every cost is booked to a code.", fields: [
    { key: "code", label: "Code", required: true, column: true }, { key: "name", label: "Name", required: true, column: true },
    { key: "default_category", label: "Default category", type: "select", options: ["Labour", "Materials", "Equipment", "Subcontract", "Overheads"], column: true },
    { key: "parent_id", label: "Parent code", type: "ref", ref: "cost-codes" }] }
];

export function CompanyProjectSetup({ projectLabel, selectedProjectId, can }: ModulePageProps) {
  const tabs = ["Company lists", ...(selectedProjectId ? ["Assigned to this project"] : [])];
  const [savedTab, setTab] = useState(tabs[0]);
  const tab = tabs.includes(savedTab) ? savedTab : tabs[0];
  const refs = useRefs(selectedProjectId, ["trades", "suppliers", "units", "cost-codes", "workers", "crews", "equipment", "subcontractors", "materials"]);
  return <ModuleFrame title="Company & Project Setup" description="Company lists and project assignments." projectLabel={projectLabel}>
    <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={tabs} active={tab} onChange={setTab} /></section>
    {tab === "Company lists" && <CompanyLists can={can} refs={refs} />}
    {tab === "Assigned to this project" && <ProjectAssignments projectId={selectedProjectId} can={can} refs={refs} />}
  </ModuleFrame>;
}

function CompanyLists({ can, refs }: { can: Can; refs: Refs }) {
  const [key, setKey] = useState<CompanyResourceKey>("trades");
  const config = resources.find((item) => item.key === key) ?? resources[0];
  const list = useLoader(() => api.listCompanyResources(key), [key], [] as CompanyResourceRecord[]);
  const action = useAction();
  const [editing, setEditing] = useState<CompanyResourceRecord | Record<string, never> | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const shown = list.data.filter((row) => (!statusFilter || (statusFilter === "active" ? row.active !== false : row.active === false)) && JSON.stringify(row).toLowerCase().includes(search.toLowerCase()));
  const { rows: pageRows, ...paging } = usePage(shown, `${key}|${search}|${statusFilter}`);
  const columns = config.fields.filter((field) => field.column);
  const editable = can("company_resources.edit");
  const members = useLoader(() => key === "crews" ? api.listCrewMembers() : Promise.resolve([] as CrewMember[]), [key], [] as CrewMember[]);
  const [crewEditing, setCrewEditing] = useState<CompanyResourceRecord | null>(null);
  const crewWorkers = (crewId: string) => members.data.filter((member) => member.crew_id === crewId).map((member) => member.worker_id);
  function memberCell(crewId: string) {
    const people = crewWorkers(crewId).map((id) => workerInfo(refs, id));
    if (people.length === 0) return <span className="text-slate-400">None</span>;
    const byTrade = new Map<string, number>();
    for (const person of people) byTrade.set(person.trade, (byTrade.get(person.trade) ?? 0) + 1);
    return <div className="grid gap-1" title={people.map((person) => `${person.name} — ${person.trade}, ${person.employment}`).join("\n")}>
      <span className="font-semibold text-slate-800">{people.length} member{people.length === 1 ? "" : "s"}</span>
      <span className="flex flex-wrap gap-1">{[...byTrade].map(([trade, count]) => <Pill key={trade}>{count} {trade}</Pill>)}</span>
      <span className="text-xs text-slate-500">{people.slice(0, 3).map((person) => person.name).join(", ")}{people.length > 3 ? ` +${people.length - 3}` : ""}</span>
    </div>;
  }

  async function toggle(row: CompanyResourceRecord) {
    if (await action.run(() => api.updateCompanyResource(key, row.id, { active: row.active === false }), row.active === false ? "Re-activated." : "Deactivated. It no longer appears in drop-downs.")) { void list.reload(); refs.reload(); }
  }
  async function remove(row: CompanyResourceRecord) {
    if (!window.confirm(`Delete ${text(row.name ?? row.code)}? If it is already used, deactivate it instead.`)) return;
    if (await action.run(() => api.deleteCompanyResource(key, row.id), "Deleted.") !== undefined) { void list.reload(); refs.reload(); }
  }
  function cell(row: CompanyResourceRecord, field: Field) {
    const value = row[field.key];
    if (field.type === "boolean") return value ? "Yes" : "No";
    if (field.type === "ref" && field.ref) return refs.label(field.ref, value);
    return text(value);
  }

  return <div className="grid gap-3 lg:grid-cols-[190px_minmax(0,1fr)]">
    <nav className="grid content-start gap-1 rounded-md border border-slate-200 bg-white p-2">{resources.map((item) => <button key={item.key} type="button" onClick={() => { setKey(item.key); setSearch(""); action.clear(); }} className={`rounded px-3 py-2 text-left text-sm font-semibold ${key === item.key ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-50"}`}>{item.label}</button>)}</nav>
    <Panel title={config.label} icon={Boxes} action={can("company_resources.create") ? `Add ${config.label.toLowerCase().replace(/s$/, "")}` : undefined} onAction={() => setEditing({})} primaryAction>
      <div className="grid gap-2 p-3">
        <Hint>{config.hint}</Hint>
        <Notice error={action.error ?? list.error ?? members.error} notice={action.notice} onClose={action.clear} />
        <TableToolbar search={search} onSearch={setSearch} placeholder={`Search ${config.label.toLowerCase()}…`} filterValue={statusFilter} onFilterChange={setStatusFilter} filterOptions={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} filterLabel="All statuses" />
      </div>
      {shown.length === 0 ? <Empty>{list.loading ? "Loading…" : "Nothing here yet."}</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left">
        <thead><tr>{columns.map((field) => <th key={field.key} className={thClass}>{field.label}</th>)}{key === "crews" && <th className={thClass}>Members</th>}<th className={thClass}>Status</th>{(editable || can("company_resources.delete")) && <th className={thClass} />}</tr></thead>
        <tbody>{pageRows.map((row) => <tr key={row.id} className={`border-t border-slate-100 ${row.active === false ? "text-slate-400" : ""}`}>
          {columns.map((field) => <td key={field.key} className={tdClass}>{cell(row, field)}</td>)}
          {key === "crews" && <td className={tdClass}>{memberCell(row.id)}</td>}
          <td className={tdClass}>{row.active === false ? <Pill>Inactive</Pill> : <Pill tone="green">Active</Pill>}</td>
          {(editable || can("company_resources.delete")) && <td className={`${tdClass} text-right`}><div className="flex justify-end gap-3">
            {editable && key === "crews" && <button type="button" className={linkButtonClass} onClick={() => setCrewEditing(row)}>Members</button>}
            {editable && <button type="button" className={linkButtonClass} onClick={() => setEditing(row)}>Edit</button>}
            {editable && "active" in row && <button type="button" className="text-xs font-bold text-slate-600" onClick={() => void toggle(row)}>{row.active === false ? "Activate" : "Deactivate"}</button>}
            {can("company_resources.delete") && <button type="button" className="text-xs font-bold text-red-600" onClick={() => void remove(row)}>Delete</button>}
          </div></td>}
        </tr>)}</tbody>
      </table></div>}
      <Pagination {...paging} />
    </Panel>
    {editing && <ResourceDialog resource={key} fields={config.fields} label={config.label} refs={refs} row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); action.setNotice("Saved."); void list.reload(); refs.reload(); }} />}
    {crewEditing && <CrewMembersDialog crew={crewEditing} selected={crewWorkers(crewEditing.id)} refs={refs} onClose={() => setCrewEditing(null)} onSaved={() => { setCrewEditing(null); action.setNotice("Crew members saved."); void members.reload(); }} />}
  </div>;
}

function workerInfo(refs: Refs, id: string) {
  const worker = refs.find("workers", id);
  const tradeId = worker?.trade_id ? String(worker.trade_id) : "";
  const trade = tradeId ? refs.find("trades", tradeId) : undefined;
  return { name: worker ? String(worker.name) : "—", tradeId, trade: trade ? String(trade.name) : "No trade", employment: worker?.employment_type ? String(worker.employment_type) : "" };
}

function CrewMembersDialog({ crew, selected, refs, onClose, onSaved }: { crew: CompanyResourceRecord; selected: string[]; refs: Refs; onClose: () => void; onSaved: () => void }) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(selected));
  const [search, setSearch] = useState("");
  const [trade, setTrade] = useState("");
  const action = useAction();
  const workers = refs.options("workers").map((option) => ({ ...option, info: workerInfo(refs, option.value) }))
    .filter((option) => chosen.has(option.value) || ((!trade || option.info.tradeId === trade) && `${option.label} ${option.info.trade}`.toLowerCase().includes(search.toLowerCase())))
    .sort((a, b) => a.info.trade.localeCompare(b.info.trade) || a.label.localeCompare(b.label));
  function flip(id: string) {
    setChosen((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => api.setCrewMembers(crew.id, [...chosen]))) onSaved();
  }
  return <Dialog title={`Members of ${text(crew.name ?? crew.code)}`} eyebrow="COMPANY LISTS" onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <Hint>Tick the workers in this crew. A worker can be in more than one crew. On a daily log for this crew, "Add crew members" puts them on the labour lines.</Hint>
    <div className="grid gap-2 sm:grid-cols-2">
      <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or trade…" className={inputClass} />
      <Select value={trade} onChange={setTrade} options={refs.options("trades")} placeholder="All trades" />
    </div>
    <p className="text-xs font-semibold text-slate-500">{chosen.size} selected</p>
    <div className="grid max-h-72 gap-1 overflow-y-auto rounded border border-slate-200 p-2">
      {workers.length === 0 ? <p className="p-2 text-sm text-slate-500">No workers found. Add them under Workers first.</p> : workers.map((option) => <label key={option.value} className="flex items-center gap-2 rounded px-2 py-1 text-sm text-slate-700 hover:bg-slate-50">
        <input type="checkbox" checked={chosen.has(option.value)} onChange={() => flip(option.value)} />
        <span className="min-w-0 flex-1 truncate">{option.label}</span>
        <Pill>{option.info.trade}</Pill>
        <span className="w-20 text-right text-xs text-slate-500">{option.info.employment}</span>
      </label>)}
    </div>
  </Dialog>;
}

function ResourceDialog({ resource, fields, label, refs, row, onClose, onSaved }: { resource: CompanyResourceKey; fields: Field[]; label: string; refs: Refs; row: Record<string, unknown>; onClose: () => void; onSaved: () => void }) {
  const [values, setValues] = useState<Record<string, string | boolean>>(() => Object.fromEntries(fields.map((field) => [field.key, field.type === "boolean" ? Boolean(row[field.key] ?? true) : row[field.key] === null || row[field.key] === undefined ? (field.initial ?? (field.type === "select" && field.required ? field.options?.[0] ?? "" : "")) : String(row[field.key])])));
  const action = useAction();
  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: Record<string, unknown> = {};
    for (const field of fields) {
      const value = values[field.key];
      if (field.type === "boolean") input[field.key] = Boolean(value);
      else if (value === "" && (field.type === "ref" || !field.required)) input[field.key] = null;
      else if (field.type === "number") input[field.key] = Number(value);
      else input[field.key] = value;
    }
    if (await action.run(() => row.id ? api.updateCompanyResource(resource, String(row.id), input) : api.createCompanyResource(resource, input))) onSaved();
  }
  const set = (key: string, value: string | boolean) => setValues((current) => ({ ...current, [key]: value }));
  return <Dialog title={`${row.id ? "Edit" : "Add"} ${label.toLowerCase().replace(/s$/, "")}`} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid gap-3 sm:grid-cols-2">{fields.map((field) => {
      const value = values[field.key];
      if (field.type === "boolean") return <label key={field.key} className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2"><input type="checkbox" checked={Boolean(value)} onChange={(event) => set(field.key, event.target.checked)} />{field.label}</label>;
      const options: Option[] = field.type === "ref" && field.ref ? refs.options(field.ref).filter((option) => option.value !== row.id) : (field.options ?? []).map((option) => ({ value: option, label: option }));
      return <label key={field.key} className={labelClass}>{field.label}{field.type === "select" || field.type === "ref"
        ? <Select required={field.required} value={String(value ?? "")} onChange={(next) => set(field.key, next)} options={options} placeholder={field.required ? undefined : "Not set"} />
        : <input type={field.type === "email" ? "email" : field.type === "number" ? "number" : "text"} min={field.min} max={field.max} step={field.type === "number" ? 1 : undefined} required={field.required} value={String(value ?? "")} onChange={(event) => set(field.key, event.target.value)} className={inputClass} />}</label>;
    })}</div>
  </Dialog>;
}

const assignmentTypes: Array<{ type: AssignmentResourceType; label: string; ref: RefKey }> = [
  { type: "worker", label: "Workers", ref: "workers" }, { type: "crew", label: "Crews", ref: "crews" }, { type: "equipment", label: "Equipment", ref: "equipment" },
  { type: "supplier", label: "Suppliers", ref: "suppliers" }, { type: "subcontractor", label: "Subcontractors", ref: "subcontractors" }, { type: "material", label: "Materials", ref: "materials" }
];

function ProjectAssignments({ projectId, can, refs }: { projectId: string; can: Can; refs: Refs }) {
  const list = useLoader(() => api.listAssignments(projectId), [projectId], []);
  const action = useAction();
  const [type, setType] = useState<AssignmentResourceType>("worker");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const current = assignmentTypes.find((item) => item.type === type) ?? assignmentTypes[0];
  const rows = list.data.filter((row) => row.resource_type === type)
    .map((row) => ({ ...row, name: refs.label(current.ref, row.resource_id) }))
    .filter((row) => row.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const { rows: pageRows, ...paging } = usePage(rows, `${type}|${search}`);
  const assignedIds = new Set(list.data.filter((row) => row.resource_type === type).map((row) => row.resource_id));

  async function remove(id: string, name: string) {
    if (!window.confirm(`Remove ${name} from this project?`)) return;
    if (await action.run(() => api.deleteAssignment(projectId, id), "Removed from the project.") !== undefined) { void list.reload(); refs.reload(); }
  }

  return <div className="grid gap-3 lg:grid-cols-[190px_minmax(0,1fr)]">
    <nav className="grid content-start gap-1 rounded-md border border-slate-200 bg-white p-2">{assignmentTypes.map((item) => {
      const count = list.data.filter((row) => row.resource_type === item.type).length;
      return <button key={item.type} type="button" onClick={() => { setType(item.type); setSearch(""); action.clear(); }} className={`flex items-center justify-between rounded px-3 py-2 text-left text-sm font-semibold ${type === item.type ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-50"}`}>{item.label}<span className="text-xs font-normal text-slate-400">{count}</span></button>;
    })}</nav>
    <Panel title={`${current.label} on this project`} icon={UsersRound} action={can("project_assignments.create") ? `Add ${current.label.toLowerCase()}` : undefined} onAction={() => setAdding(true)} primaryAction>
      <div className="grid gap-2 p-3">
        <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${current.label.toLowerCase()}…`} className={`${inputClass} max-w-sm`} />
      </div>
      {rows.length === 0 ? <Empty>{list.loading ? "Loading…" : search ? "Nothing matches." : `No ${current.label.toLowerCase()} on this project yet.`}</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left">
        <thead><tr><th className={thClass}>Name</th><th className={thClass}>From</th><th className={thClass}>To</th>{can("project_assignments.delete") && <th className={thClass} />}</tr></thead>
        <tbody>{pageRows.map((row) => <tr key={row.id} className="border-t border-slate-100">
          <td className={tdClass}><strong className="text-slate-800">{row.name}</strong></td>
          <td className={tdClass}>{row.from_date ? day(row.from_date) : "—"}</td>
          <td className={tdClass}>{row.to_date ? day(row.to_date) : "—"}</td>
          {can("project_assignments.delete") && <td className={`${tdClass} text-right`}><button type="button" onClick={() => void remove(row.id, row.name)} className="text-xs font-bold text-red-600">Remove</button></td>}
        </tr>)}</tbody>
      </table></div>}
      <Pagination {...paging} />
    </Panel>
    {adding && <AssignDialog projectId={projectId} type={type} label={current.label} options={refs.options(current.ref).filter((option) => !assignedIds.has(option.value))} onClose={() => setAdding(false)} onSaved={(count) => { setAdding(false); action.setNotice(`${count} added to the project.`); void list.reload(); refs.reload(); }} />}
  </div>;
}

function AssignDialog({ projectId, type, label, options, onClose, onSaved }: { projectId: string; type: AssignmentResourceType; label: string; options: Option[]; onClose: () => void; onSaved: (count: number) => void }) {
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [dates, setDates] = useState({ from_date: "", to_date: "" });
  const action = useAction();
  const shown = options.filter((option) => option.label.toLowerCase().includes(search.toLowerCase()));
  const allShown = shown.length > 0 && shown.every((option) => chosen.has(option.value));
  function flip(id: string) {
    setChosen((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }
  function flipAll() {
    setChosen((current) => { const next = new Set(current); for (const option of shown) { if (allShown) next.delete(option.value); else next.add(option.value); } return next; });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (chosen.size === 0) { action.setError("Tick at least one."); return; }
    if (dates.from_date && dates.to_date && dates.to_date < dates.from_date) { action.setError("To must be on or after From."); return; }
    const ids = [...chosen];
    const done = await action.run(async () => {
      for (const id of ids) await api.createAssignment(projectId, { resource_type: type, resource_id: id, from_date: dates.from_date || null, to_date: dates.to_date || null, active: true });
      return true;
    });
    if (done) onSaved(ids.length);
  }
  return <Dialog title={`Add ${label.toLowerCase()} to this project`} eyebrow="PROJECT SETUP" onClose={onClose} onSubmit={submit} submitLabel={chosen.size ? `Add ${chosen.size}` : "Add"} busy={action.busy} error={action.error}>
    <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search…" className={inputClass} />
    <div className="flex items-center justify-between text-xs">
      <label className="inline-flex items-center gap-2 font-semibold text-slate-600"><input type="checkbox" checked={allShown} onChange={flipAll} disabled={shown.length === 0} />Tick all shown ({shown.length})</label>
      <span className="font-semibold text-slate-500">{chosen.size} ticked</span>
    </div>
    <div className="grid max-h-72 gap-1 overflow-y-auto rounded border border-slate-200 p-2">
      {shown.length === 0 ? <p className="p-2 text-sm text-slate-500">{options.length === 0 ? `Every ${label.toLowerCase().replace(/s$/, "")} in the company list is already on this project.` : "Nothing matches."}</p>
        : shown.map((option) => <label key={option.value} className="flex items-center gap-2 rounded px-2 py-1 text-sm text-slate-700 hover:bg-slate-50"><input type="checkbox" checked={chosen.has(option.value)} onChange={() => flip(option.value)} />{option.label}</label>)}
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass}>From (optional)<input type="date" value={dates.from_date} onChange={(event) => setDates((current) => ({ ...current, from_date: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>To (optional)<input type="date" value={dates.to_date} onChange={(event) => setDates((current) => ({ ...current, to_date: event.target.value }))} className={inputClass} /></label>
    </div>
  </Dialog>;
}
