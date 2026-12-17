import { useState, type FormEvent } from "react";
import { Boxes, FileSpreadsheet, UsersRound } from "lucide-react";
import { api, type AssignmentResourceType, type CompanyResourceKey, type CompanyResourceRecord, type CrewMember } from "../../lib/api";
import {
  Dialog, Req, FilterChips, ModuleFrame, Notice, Panel, Pill, RowsTable, SearchToolbar, Select, TabBar, dangerButtonClass, day, inputClass, labelClass,
  rowButton, secondaryButtonClass, takeRemembered, text, useAction, useLoader, type Column, type Option } from "./modules/components";
import { ImportPage, findBy, toNumber, yes, type ImportRow } from "./modules/importer";
import { useRefs, type RefKey, type Refs } from "./modules/refs";
import type { Can, ModulePageProps } from "./modules/types";

type FieldType = "text" | "select" | "ref" | "boolean" | "email" | "number";
interface Field { key: string; label: string; type?: FieldType; required?: boolean; options?: string[]; ref?: RefKey; column?: boolean; initial?: string; min?: number; max?: number; example?: string }
interface Resource { key: CompanyResourceKey; label: string; one: string; group: string; fields: Field[] }

const resources: Resource[] = [
  { key: "trades", label: "Trades", one: "trade", group: "People", fields: [
    { key: "code", label: "Code", required: true, column: true, example: "MAS" }, { key: "name", label: "Name", required: true, column: true, example: "Mason" }] },
  { key: "workers", label: "Workers", one: "worker", group: "People", fields: [
    { key: "employee_no", label: "Employee no.", required: true, column: true, example: "E-104" }, { key: "name", label: "Name", required: true, column: true, example: "Nimal Perera" },
    { key: "trade_id", label: "Trade", type: "ref", ref: "trades", column: true, example: "Mason" },
    { key: "employment_type", label: "Employment", type: "select", required: true, options: ["Employee", "Contractor", "Casual"], column: true, example: "Employee" }] },
  { key: "crews", label: "Crews", one: "crew", group: "People", fields: [
    { key: "code", label: "Code", required: true, column: true, example: "C3" }, { key: "name", label: "Name", required: true, column: true, example: "Concrete gang" },
    { key: "trade_id", label: "Main trade", type: "ref", ref: "trades", column: true, example: "Mason" }] },
  { key: "equipment", label: "Machines", one: "machine", group: "Machines & materials", fields: [
    { key: "asset_tag", label: "Asset tag", required: true, column: true, example: "EX-02" }, { key: "name", label: "Name", required: true, column: true, example: "Excavator" },
    { key: "class", label: "Kind of machine", required: true, column: true, example: "Excavator 20t" },
    { key: "ownership", label: "Ownership", type: "select", required: true, options: ["Own", "Rented", "Leased"], column: true, example: "Own" },
    { key: "supplier_id", label: "Hired from", type: "ref", ref: "suppliers" }] },
  { key: "materials", label: "Materials", one: "material", group: "Machines & materials", fields: [
    { key: "code", label: "Code", required: true, column: true, example: "CEM-50" }, { key: "name", label: "Name", required: true, column: true, example: "Cement 50 kg bag" },
    { key: "category", label: "Category", required: true, column: true, example: "Cement" }, { key: "unit_id", label: "Unit", type: "ref", ref: "units", column: true, example: "bag" },
    { key: "lead_time_days", label: "Delivery time in days", type: "number", required: true, initial: "7", min: 0, max: 365, column: true, example: "7" },
    { key: "stocked", label: "Kept in store", type: "boolean", column: true, example: "Yes" }] },
  { key: "units", label: "Units", one: "unit", group: "Machines & materials", fields: [
    { key: "code", label: "Code", required: true, column: true, example: "m3" }, { key: "name", label: "Name", required: true, column: true, example: "Cubic metre" }] },
  { key: "suppliers", label: "Suppliers", one: "supplier", group: "Companies", fields: [
    { key: "code", label: "Code", required: true, column: true, example: "SUP-01" }, { key: "name", label: "Name", required: true, column: true, example: "City Hardware" },
    { key: "category", label: "Category", type: "select", required: true, options: ["Materials", "Plant hire", "Subcontract", "Services"], column: true, example: "Materials" },
    { key: "contact_name", label: "Contact", column: true }, { key: "phone", label: "Phone", column: true }, { key: "email", label: "Email", type: "email" }] },
  { key: "subcontractors", label: "Subcontractors", one: "subcontractor", group: "Companies", fields: [
    { key: "code", label: "Code", required: true, column: true, example: "SC-EL" }, { key: "name", label: "Name", required: true, column: true, example: "Bright Electrical" },
    { key: "trade_id", label: "Trade", type: "ref", ref: "trades", column: true }] },
  { key: "cost-codes", label: "Cost codes", one: "cost code", group: "Money", fields: [
    { key: "code", label: "Code", required: true, column: true, example: "03-200" }, { key: "name", label: "Name", required: true, column: true, example: "Concrete slabs" },
    { key: "default_category", label: "Usual type of cost", type: "select", options: ["Labour", "Materials", "Equipment", "Subcontract", "Overheads"], column: true, example: "Materials" },
    { key: "parent_id", label: "Parent code", type: "ref", ref: "cost-codes" }] }
];
const refKeys = (ref: RefKey) => ref === "workers" ? ["employee_no", "name"] : ref === "equipment" ? ["asset_tag", "name"] : ["code", "name"];

const tabLists = "Company lists";
const tabProject = "On this project";

export function CompanyProjectSetup({ projectLabel, selectedProjectId, can }: ModulePageProps) {
  const tabs = [tabLists, ...(selectedProjectId ? [tabProject] : [])];
  const [savedTab, setTab] = useState(() => takeRemembered("tab.setup") ?? tabs[0]);
  const tab = tabs.includes(savedTab) ? savedTab : tabs[0];
  const refs = useRefs(selectedProjectId, ["trades", "suppliers", "units", "cost-codes", "workers", "crews", "equipment", "subcontractors", "materials"]);
  return <ModuleFrame title="Company setup" description="The lists everyone picks from — people, machines, materials, suppliers and cost codes — and which of them work on this project." projectLabel={projectLabel}>
    <section className="rounded-xl border border-slate-200 bg-white"><TabBar tabs={tabs} active={tab} onChange={setTab} /></section>
    {tab === tabLists && <CompanyLists can={can} refs={refs} />}
    {tab === tabProject && <ProjectAssignments projectId={selectedProjectId} can={can} refs={refs} />}
  </ModuleFrame>;
}

function ListPicker<T extends string>({ items, active, onChange, count }: { items: Array<{ key: T; label: string; group: string }>; active: T; onChange: (key: T) => void; count?: (key: T) => number }) {
  return <nav aria-label="Lists" className="grid content-start gap-3 rounded-xl border border-slate-200 bg-white p-3">{[...new Set(items.map((item) => item.group))].map((group) => <div key={group} className="grid gap-1">
    {group && <span className="px-2 text-xs font-semibold text-slate-500">{group}</span>}
    <div className="flex flex-wrap gap-1 lg:grid">{items.filter((item) => item.group === group).map((item) => <button key={item.key} type="button" aria-current={item.key === active ? "page" : undefined} onClick={() => onChange(item.key)}
      className={`flex min-h-10 items-center justify-between gap-2 rounded-lg px-3 text-left text-sm font-semibold ${item.key === active ? "bg-[#173b63] text-white" : "text-slate-700 hover:bg-slate-100"}`}>
      {item.label}{count && <span className={`text-xs font-normal ${item.key === active ? "text-white/80" : "text-slate-500"}`}>{count(item.key)}</span>}
    </button>)}</div>
  </div>)}</nav>;
}

function CompanyLists({ can, refs }: { can: Can; refs: Refs }) {
  const [key, setKey] = useState<CompanyResourceKey>("trades");
  const config = resources.find((item) => item.key === key) ?? resources[0];
  const list = useLoader(() => api.listCompanyResources(key), [key], [] as CompanyResourceRecord[]);
  const action = useAction();
  const [editing, setEditing] = useState<CompanyResourceRecord | Record<string, never> | null>(null);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("active");
  const members = useLoader(() => key === "crews" ? api.listCrewMembers() : Promise.resolve([] as CrewMember[]), [key], [] as CrewMember[]);
  const [crewEditing, setCrewEditing] = useState<CompanyResourceRecord | null>(null);
  const editable = can("company_resources.edit");
  const creatable = can("company_resources.create");
  const inactive = list.data.filter((row) => row.active === false).length;
  const shown = list.data.filter((row) => (!statusFilter || (statusFilter === "active" ? row.active !== false : row.active === false)) && JSON.stringify(row).toLowerCase().includes(search.toLowerCase()));
  const crewWorkers = (crewId: string) => members.data.filter((member) => member.crew_id === crewId).map((member) => member.worker_id);

  function memberCell(crewId: string) {
    const people = crewWorkers(crewId).map((id) => workerInfo(refs, id));
    if (people.length === 0) return <span className="text-slate-500">Nobody yet</span>;
    const byTrade = new Map<string, number>();
    for (const person of people) byTrade.set(person.trade, (byTrade.get(person.trade) ?? 0) + 1);
    return <span className="inline-grid gap-1" title={people.map((person) => `${person.name} — ${person.trade}`).join("\n")}>
      <span className="font-semibold text-slate-800">{people.length} {people.length === 1 ? "person" : "people"}</span>
      <span className="flex flex-wrap gap-1">{[...byTrade].map(([trade, count]) => <Pill key={trade}>{count} {trade}</Pill>)}</span>
    </span>;
  }
  function cell(row: CompanyResourceRecord, field: Field) {
    const value = row[field.key];
    if (field.type === "boolean") return value ? "Yes" : "No";
    if (field.type === "ref" && field.ref) return refs.label(field.ref, value);
    return text(value);
  }
  function choose(next: CompanyResourceKey) { setKey(next); setSearch(""); setStatusFilter("active"); action.clear(); }
  const saved = (message: string) => { setEditing(null); action.setNotice(message); void list.reload(); refs.reload(); };

  if (editing) return <ResourceDialog resource={key} config={config} refs={refs} row={editing} canDelete={can("company_resources.delete")} onClose={() => setEditing(null)} onSaved={saved} />;
  if (crewEditing) return <CrewMembersDialog crew={crewEditing} selected={crewWorkers(crewEditing.id)} refs={refs} onClose={() => setCrewEditing(null)} onSaved={() => { setCrewEditing(null); action.setNotice("Crew saved."); void members.reload(); }} />;
  if (importing) return <ResourceImport config={config} refs={refs} onClose={() => setImporting(false)} onDone={(added) => { setImporting(false); void list.reload(); refs.reload(); if (added) action.setNotice(`${added} ${added === 1 ? config.one : config.label.toLowerCase()} added.`); }} />;

  const columns: Column<CompanyResourceRecord>[] = [
    ...config.fields.filter((field) => field.column).map((field) => ({ label: field.label, render: (row: CompanyResourceRecord) => cell(row, field) })),
    ...(key === "crews" ? [{ label: "Who is in it", render: (row: CompanyResourceRecord) => memberCell(row.id) }] : []),
    { label: "Status", render: (row) => row.active === false ? <Pill>Not in use</Pill> : <Pill tone="green">In use</Pill> }
  ];

  return <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
    <ListPicker items={resources} active={key} onChange={choose} />
    <Panel title={config.label} icon={Boxes} action={creatable ? `Add ${config.one}` : undefined} onAction={() => setEditing({})} primaryAction>
      <div className="grid gap-3 p-4">
        <Notice error={action.error ?? list.error ?? members.error} notice={action.notice} onClose={action.clear} />
        <div className="flex flex-wrap items-center gap-2">
          <SearchToolbar value={search} onChange={setSearch} placeholder={`Search ${config.label.toLowerCase()}`} />
          {creatable && <button type="button" className={secondaryButtonClass} onClick={() => setImporting(true)}><FileSpreadsheet size={16} />Add many from Excel</button>}
        </div>
        {inactive > 0 && <FilterChips value={statusFilter} onChange={setStatusFilter} options={[{ value: "active", label: "In use", count: list.data.length - inactive }, { value: "inactive", label: "Not in use", count: inactive }, { value: "", label: "All", count: list.data.length }]} />}
      </div>
      <RowsTable rows={shown} columns={columns} onEdit={editable ? setEditing : undefined}
        actions={key === "crews" && editable ? (row) => <button type="button" className={rowButton("slate")} onClick={() => setCrewEditing(row)}><UsersRound size={16} />Who is in it</button> : undefined}
        empty={list.loading ? "Loading…" : search ? "Nothing matches." : `No ${config.label.toLowerCase()} yet.`} />
    </Panel>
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
  return <Dialog inline title={`Who is in ${text(crew.name ?? crew.code)}?`} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid gap-3 sm:grid-cols-2">
      <SearchToolbar value={search} onChange={setSearch} placeholder="Search name or trade" />
      <Select value={trade} onChange={setTrade} options={refs.options("trades")} placeholder="All trades" />
    </div>
    <p className="text-sm font-semibold text-slate-700">{chosen.size} ticked</p>
    <div className="grid max-h-[28rem] gap-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
      {workers.length === 0 ? <p className="p-3 text-sm text-slate-600">No workers found. Add them under Workers first.</p> : workers.map((option) => <label key={option.value} className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-slate-700 hover:bg-slate-50">
        <input type="checkbox" className="size-5" checked={chosen.has(option.value)} onChange={() => flip(option.value)} />
        <span className="min-w-0 flex-1 truncate">{option.label}</span>
        <Pill>{option.info.trade}</Pill>
      </label>)}
    </div>
  </Dialog>;
}

function ResourceDialog({ resource, config, refs, row, canDelete, onClose, onSaved }: { resource: CompanyResourceKey; config: Resource; refs: Refs; row: Record<string, unknown>; canDelete: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const fields = config.fields;
  const [values, setValues] = useState<Record<string, string | boolean>>(() => Object.fromEntries(fields.map((field) => [field.key, field.type === "boolean" ? Boolean(row[field.key] ?? true) : row[field.key] === null || row[field.key] === undefined ? (field.initial ?? (field.type === "select" && field.required ? field.options?.[0] ?? "" : "")) : String(row[field.key])])));
  const action = useAction();
  const id = row.id ? String(row.id) : "";
  const name = text(row.name ?? row.code, config.one);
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
    if (await action.run(() => id ? api.updateCompanyResource(resource, id, input) : api.createCompanyResource(resource, input))) onSaved("Saved.");
  }
  async function toggle() {
    if (await action.run(() => api.updateCompanyResource(resource, id, { active: row.active === false }))) onSaved(row.active === false ? `${name} is in use again.` : `${name} is no longer in use. It stays in old records but no longer shows in the lists to pick from.`);
  }
  async function remove() {
    if (!window.confirm(`Delete ${name}? If it is already used somewhere, choose "Stop using" instead.`)) return;
    if (await action.run(() => api.deleteCompanyResource(resource, id)) !== undefined) onSaved(`${name} deleted.`);
  }
  const set = (key: string, value: string | boolean) => setValues((current) => ({ ...current, [key]: value }));
  return <Dialog inline title={id ? `Change ${name}` : `Add a ${config.one}`} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid gap-4 sm:grid-cols-2">{fields.map((field) => {
      const value = values[field.key];
      if (field.type === "boolean") return <label key={field.key} className="flex min-h-11 items-center gap-3 text-sm font-semibold text-slate-700 sm:col-span-2"><input type="checkbox" className="size-5" checked={Boolean(value)} onChange={(event) => set(field.key, event.target.checked)} />{field.label}</label>;
      const options: Option[] = field.type === "ref" && field.ref ? refs.options(field.ref).filter((option) => option.value !== id) : (field.options ?? []).map((option) => ({ value: option, label: option === "Equipment" ? "Machines (plant)" : option }));
      return <label key={field.key} className={labelClass}><span>{field.label}{field.required && <Req />}</span>{field.type === "select" || field.type === "ref"
        ? <Select required={field.required} value={String(value ?? "")} onChange={(next) => set(field.key, next)} options={options} placeholder={field.required ? undefined : "Not set"} />
        : <input type={field.type === "email" ? "email" : field.type === "number" ? "number" : "text"} min={field.min} max={field.max} step={field.type === "number" ? 1 : undefined} required={field.required} value={String(value ?? "")} onChange={(event) => set(field.key, event.target.value)} placeholder={field.example ? `e.g. ${field.example}` : undefined} className={inputClass} />}</label>;
    })}</div>
    {id && <div className="flex flex-wrap gap-2">
      {"active" in row && <button type="button" className={secondaryButtonClass} disabled={action.busy} onClick={() => void toggle()}>{row.active === false ? "Start using again" : "Stop using"}</button>}
      {canDelete && <button type="button" className={dangerButtonClass} disabled={action.busy} onClick={() => void remove()}>Delete</button>}
    </div>}
  </Dialog>;
}

function ResourceImport({ config, refs, onClose, onDone }: { config: Resource; refs: Refs; onClose: () => void; onDone: (added: number) => void }) {
  function convert(row: ImportRow): { input: Record<string, unknown>; error: string | null } {
    const input: Record<string, unknown> = {};
    for (const field of config.fields) {
      const raw = (row[field.key] ?? "").trim();
      if (field.type === "boolean") { input[field.key] = raw ? yes(raw) : true; continue; }
      if (!raw) { input[field.key] = field.initial !== undefined ? (field.type === "number" ? Number(field.initial) : field.initial) : null; continue; }
      if (field.type === "ref" && field.ref) {
        const found = findBy((refs.rows[field.ref] ?? []) as Array<Record<string, unknown>>, raw, ...refKeys(field.ref));
        if (!found) return { input, error: `${field.label} "${raw}" not found` };
        input[field.key] = found.id;
      } else if (field.type === "select") {
        const match = field.options?.find((option) => option.toLowerCase() === raw.toLowerCase() || (option === "Equipment" && /^(machine|plant)/i.test(raw)));
        if (!match) return { input, error: `${field.label} must be one of: ${field.options?.join(", ")}` };
        input[field.key] = match;
      } else if (field.type === "number") {
        const number = toNumber(raw);
        if (number === undefined || number === null) return { input, error: `${field.label} is not a number` };
        input[field.key] = number;
      } else input[field.key] = raw;
    }
    return { input, error: null };
  }
  return <ImportPage title={`Add ${config.label.toLowerCase()} from Excel`} fileName={`${config.key}.csv`} onClose={onClose} onDone={onDone}
    intro={`Bring in many ${config.label.toLowerCase()} at once. Each row is one ${config.one}.`}
    fields={config.fields.map((field) => ({
      key: field.key, label: field.label, required: field.required && field.initial === undefined, example: field.example,
      help: field.type === "select" ? `one of: ${field.options?.join(", ")}` : field.type === "ref" ? `code or name, must already be in ${resources.find((item) => item.key === field.ref)?.label ?? "the list"}` : field.type === "boolean" ? "Yes or No" : undefined
    }))}
    check={(row) => convert(row).error}
    save={(row) => api.createCompanyResource(config.key, convert(row).input)} />;
}

const assignmentTypes: Array<{ key: AssignmentResourceType; label: string; one: string; ref: RefKey; group: string }> = [
  { key: "worker", label: "Workers", one: "workers", ref: "workers", group: "" }, { key: "crew", label: "Crews", one: "crews", ref: "crews", group: "" },
  { key: "equipment", label: "Machines", one: "machines", ref: "equipment", group: "" }, { key: "material", label: "Materials", one: "materials", ref: "materials", group: "" },
  { key: "supplier", label: "Suppliers", one: "suppliers", ref: "suppliers", group: "" }, { key: "subcontractor", label: "Subcontractors", one: "subcontractors", ref: "subcontractors", group: "" }
];

function ProjectAssignments({ projectId, can, refs }: { projectId: string; can: Can; refs: Refs }) {
  const list = useLoader(() => api.listAssignments(projectId), [projectId], []);
  const action = useAction();
  const [type, setType] = useState<AssignmentResourceType>("worker");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const current = assignmentTypes.find((item) => item.key === type) ?? assignmentTypes[0];
  const rows = list.data.filter((row) => row.resource_type === type)
    .map((row) => ({ ...row, name: refs.label(current.ref, row.resource_id) }))
    .filter((row) => row.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const assignedIds = new Set(list.data.filter((row) => row.resource_type === type).map((row) => row.resource_id));

  async function remove(id: string, name: string) {
    if (!window.confirm(`Take ${name} off this project? Old records are kept.`)) return;
    if (await action.run(() => api.deleteAssignment(projectId, id), `${name} taken off the project.`) !== undefined) { void list.reload(); refs.reload(); }
  }

  if (adding) return <AssignDialog projectId={projectId} type={type} label={current.one} options={refs.options(current.ref).filter((option) => !assignedIds.has(option.value))} onClose={() => setAdding(false)} onSaved={(count) => { setAdding(false); action.setNotice(`${count} added to the project.`); void list.reload(); refs.reload(); }} />;

  return <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
    <ListPicker items={assignmentTypes} active={type} onChange={(next) => { setType(next); setSearch(""); action.clear(); }} count={(key) => list.data.filter((row) => row.resource_type === key).length} />
    <Panel title={`${current.label} on this project`} icon={UsersRound} action={can("project_assignments.create") ? `Add ${current.one}` : undefined} onAction={() => setAdding(true)} primaryAction>
      <div className="grid gap-3 p-4">
        <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
        <SearchToolbar value={search} onChange={setSearch} placeholder={`Search ${current.one}`} />
      </div>
      <RowsTable<(typeof rows)[number]> rows={rows} empty={list.loading ? "Loading…" : search ? "Nothing matches." : `No ${current.one} on this project yet.`}
        actions={can("project_assignments.delete") ? (row) => <button type="button" className={rowButton("red")} onClick={() => void remove(row.id, row.name)}>Take off project</button> : undefined}
        columns={[
          { label: "Name", render: (row) => <strong className="text-slate-900">{row.name}</strong> },
          { label: "From", render: (row) => row.from_date ? day(row.from_date) : "Start" },
          { label: "Until", render: (row) => row.to_date ? day(row.to_date) : "End" }
        ]} />
    </Panel>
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
    if (dates.from_date && dates.to_date && dates.to_date < dates.from_date) { action.setError("\"Until\" must be on or after \"From\"."); return; }
    const ids = [...chosen];
    const done = await action.run(async () => {
      for (const id of ids) await api.createAssignment(projectId, { resource_type: type, resource_id: id, from_date: dates.from_date || null, to_date: dates.to_date || null, active: true });
      return true;
    });
    if (done) onSaved(ids.length);
  }
  return <Dialog inline title={`Add ${label} to this project`} onClose={onClose} onSubmit={submit} submitLabel={chosen.size ? `Add ${chosen.size}` : "Add"} busy={action.busy} error={action.error}>
    <SearchToolbar value={search} onChange={setSearch} placeholder="Search" />
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <label className="inline-flex min-h-10 items-center gap-3 font-semibold text-slate-700"><input type="checkbox" className="size-5" checked={allShown} onChange={flipAll} disabled={shown.length === 0} />Tick all shown ({shown.length})</label>
      <span className="font-semibold text-slate-700">{chosen.size} ticked</span>
    </div>
    <div className="grid max-h-[28rem] gap-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
      {shown.length === 0 ? <p className="p-3 text-sm text-slate-600">{options.length === 0 ? `Everything in the company list is already on this project. Add new ${label} in Company lists first.` : "Nothing matches."}</p>
        : shown.map((option) => <label key={option.value} className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-slate-700 hover:bg-slate-50"><input type="checkbox" className="size-5" checked={chosen.has(option.value)} onChange={() => flip(option.value)} />{option.label}</label>)}
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}>From<input type="date" value={dates.from_date} onChange={(event) => setDates((current) => ({ ...current, from_date: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>Until<input type="date" value={dates.to_date} onChange={(event) => setDates((current) => ({ ...current, to_date: event.target.value }))} className={inputClass} /></label>
    </div>
  </Dialog>;
}
