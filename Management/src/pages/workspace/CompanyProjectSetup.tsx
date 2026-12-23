import { useState, type FormEvent } from "react";
import { Boxes, FileSpreadsheet, KeyRound, Truck, UsersRound } from "lucide-react";
import { api, type PersonInfo, type ProjectMembership, type AssignmentResourceType, type CompanyResourceKey, type CompanyResourceRecord, type CrewMember, type SupplierMaterial } from "../../lib/api";
import {
  Dialog, Req, FilterChips, ModuleFrame, Notice, Panel, Pill, RowsTable, SearchToolbar, Select, TabBar, dangerButtonClass, day, inputClass, labelClass,
  remember, rowButton, secondaryButtonClass, takeRemembered, text, useAction, useLoader, type Column, type Option } from "./modules/components";
import { ImportPage, findBy, toNumber, yes, type ImportRow } from "./modules/importer";
import { allowedTabs } from "./modules/features";
import { useRefs, type RefKey, type Refs } from "./modules/refs";
import type { Can, ModulePageProps } from "./modules/types";

type FieldType = "text" | "select" | "ref" | "boolean" | "email" | "number";
interface Field { key: string; label: string; type?: FieldType; auto?: boolean; required?: boolean; options?: string[]; ref?: RefKey; column?: boolean; initial?: string; min?: number; max?: number; example?: string }
interface Resource { key: CompanyResourceKey; label: string; one: string; group: string; fields: Field[] }

const resources: Resource[] = [
  { key: "trades", label: "Positions & trades", one: "position or trade", group: "People", fields: [
    { key: "code", label: "Code", auto: true, column: true }, { key: "name", label: "Name", required: true, column: true, example: "Mason" }] },
  { key: "workers", label: "People", one: "person", group: "People", fields: [
    { key: "employee_no", label: "Employee no.", auto: true, column: true }, { key: "name", label: "Name", required: true, column: true, example: "Nimal Perera" },
    { key: "trade_id", label: "Position / trade", type: "ref", ref: "trades", column: true, example: "Site engineer" },
    { key: "employment_type", label: "Employment", type: "select", required: true, options: ["Employee", "Contractor", "Casual"], column: true, example: "Employee" }] },
  { key: "crews", label: "Crews", one: "crew", group: "People", fields: [
    { key: "code", label: "Code", auto: true, column: true }, { key: "name", label: "Name", required: true, column: true, example: "Concrete gang" },
    { key: "trade_id", label: "Main trade", type: "ref", ref: "trades", column: true, example: "Mason" }] },
  { key: "equipment", label: "Machines & equipment", one: "machine", group: "Machines & materials", fields: [
    { key: "asset_tag", label: "Asset tag", auto: true, column: true }, { key: "name", label: "Name", required: true, column: true, example: "Excavator" },
    { key: "class", label: "Kind of machine", required: true, column: true, example: "Excavator 20t" },
    { key: "ownership", label: "Ownership", type: "select", required: true, options: ["Own", "Rented", "Leased"], column: true, example: "Own" },
    { key: "supplier_id", label: "Hired from", type: "ref", ref: "suppliers" }] },
  { key: "materials", label: "Materials", one: "material", group: "Machines & materials", fields: [
    { key: "code", label: "Code", auto: true, column: true }, { key: "name", label: "Name", required: true, column: true, example: "Cement 50 kg bag" },
    { key: "category", label: "Category", required: true, column: true, example: "Cement" }, { key: "unit_id", label: "Unit", type: "ref", ref: "units", column: true, example: "bag" },
    { key: "lead_time_days", label: "Delivery time in days", type: "number", required: true, initial: "7", min: 0, max: 365, column: true, example: "7" },
    { key: "stocked", label: "Kept in store", type: "boolean", column: true, example: "Yes" }] },
  { key: "units", label: "Units", one: "unit", group: "Machines & materials", fields: [
    { key: "code", label: "Symbol", required: true, column: true, example: "m3" }, { key: "name", label: "Name", required: true, column: true, example: "Cubic metre" }] },
  { key: "suppliers", label: "Suppliers", one: "supplier", group: "Companies", fields: [
    { key: "code", label: "Code", auto: true, column: true }, { key: "name", label: "Name", required: true, column: true, example: "City Hardware" },
    { key: "category", label: "Category", type: "select", required: true, options: ["Materials", "Plant hire", "Subcontract", "Services"], column: true, example: "Materials" },
    { key: "contact_name", label: "Contact", column: true }, { key: "phone", label: "Phone", column: true }, { key: "email", label: "Email", type: "email" }] },
  { key: "subcontractors", label: "Subcontractors", one: "subcontractor", group: "Companies", fields: [
    { key: "code", label: "Code", auto: true, column: true }, { key: "name", label: "Name", required: true, column: true, example: "Bright Electrical" },
    { key: "trade_id", label: "Trade", type: "ref", ref: "trades", column: true }] },
  { key: "cost-codes", label: "Cost codes", one: "cost code", group: "Money", fields: [
    { key: "code", label: "Code", auto: true, column: true }, { key: "name", label: "Name", required: true, column: true, example: "Concrete slabs" },
    { key: "default_category", label: "Usual type of cost", type: "select", options: ["Labour", "Materials", "Equipment", "Subcontract", "Overheads"], column: true, example: "Materials" },
    { key: "parent_id", label: "Under", type: "ref", ref: "cost-codes" }] }
];
const refKeys = (ref: RefKey) => ref === "workers" ? ["employee_no", "name"] : ref === "equipment" ? ["asset_tag", "name"] : ["code", "name"];

const tabLists = "All lists";
const tabProject = "On this project";

export function CompanyProjectSetup({ projectLabel, selectedProjectId, can, access, onNavigate }: ModulePageProps) {
  const giveLogin = access?.role_key === "company_admin" ? (workerId: string) => { remember("tab.settings", "Users"); remember("logins.newFor", workerId); onNavigate("Settings"); } : undefined;
  const allowed = allowedTabs("Company & Project Setup", can);
  const tabs = selectedProjectId ? [tabLists, tabProject].filter((item) => allowed.includes(item)) : [tabLists];
  const [savedTab, setTab] = useState(() => takeRemembered("tab.setup") ?? tabs[0]);
  const tab = tabs.includes(savedTab) ? savedTab : tabs[0];
  const refs = useRefs(selectedProjectId, ["trades", "suppliers", "units", "cost-codes", "workers", "crews", "equipment", "subcontractors", "materials"]);
  return <ModuleFrame title="Company lists" description="The lists everyone picks from — people, machines, materials, suppliers and cost codes. Use “On this project” to choose which people and machines work on this project." projectLabel={projectLabel}>
    <section className="rounded-xl border border-slate-200 bg-white"><TabBar tabs={tabs} active={tab} onChange={setTab} /></section>
    {tab === tabLists && <CompanyLists can={can} refs={refs} onGiveLogin={giveLogin} />}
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

function CompanyLists({ can, refs, onGiveLogin }: { can: Can; refs: Refs; onGiveLogin?: (workerId: string) => void }) {
  const [key, setKey] = useState<CompanyResourceKey>(() => { const saved = takeRemembered("setup.list"); return resources.some((item) => item.key === saved) ? saved as CompanyResourceKey : "trades"; });
  const config = resources.find((item) => item.key === key) ?? resources[0];
  const list = useLoader(() => api.listCompanyResources(key), [key], [] as CompanyResourceRecord[]);
  const action = useAction();
  const [editing, setEditing] = useState<CompanyResourceRecord | Record<string, never> | null>(null);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("active");
  const members = useLoader(() => key === "crews" ? api.listCrewMembers() : Promise.resolve([] as CrewMember[]), [key], [] as CrewMember[]);
  const supplierLinks = useLoader(() => key === "materials" ? api.listSupplierMaterials() : Promise.resolve([] as SupplierMaterial[]), [key], [] as SupplierMaterial[]);
  const peopleInfo = useLoader(() => key === "workers" ? api.listPeople() : Promise.resolve([] as PersonInfo[]), [key], [] as PersonInfo[]);
  const infoOf = (id: string) => peopleInfo.data.find((item) => item.worker_id === id);
  const [position, setPosition] = useState("");
  const [crewEditing, setCrewEditing] = useState<CompanyResourceRecord | null>(null);
  const [suppliersOf, setSuppliersOf] = useState<CompanyResourceRecord | null>(null);
  const editable = can("company_resources.edit");
  const creatable = can("company_resources.create");
  const inactive = list.data.filter((row) => row.active === false).length;
  const shown = list.data.filter((row) => (!statusFilter || (statusFilter === "active" ? row.active !== false : row.active === false)) && (key !== "workers" || !position || row.trade_id === position) && JSON.stringify(row).toLowerCase().includes(search.toLowerCase()));
  const crewWorkers = (crewId: string) => members.data.filter((member) => member.crew_id === crewId).map((member) => member.worker_id);

  function memberCell(crewId: string) {
    const count = crewWorkers(crewId).length;
    return count ? <span className="font-semibold text-slate-800">{count} {count === 1 ? "person" : "people"}</span> : <span className="text-slate-500">Nobody yet</span>;
  }
  const crewDetail = (row: CompanyResourceRecord) => [{ label: "Who is in it", content: <MemberList members={crewWorkers(row.id).map((id) => ({ id, ...workerInfo(refs, id), here: true }))} /> }];
  function cell(row: CompanyResourceRecord, field: Field) {
    const value = row[field.key];
    if (field.type === "boolean") return value ? "Yes" : "No";
    if (field.type === "ref" && field.ref) return refs.label(field.ref, value);
    return text(value);
  }
  function choose(next: CompanyResourceKey) { setKey(next); setSearch(""); setPosition(""); setStatusFilter("active"); action.clear(); }
  const saved = (message: string) => { setEditing(null); action.setNotice(message); void list.reload(); refs.reload(); };

  if (editing) return <ResourceDialog resource={key} config={config} refs={refs} row={editing} canDelete={can("company_resources.delete")} onClose={() => setEditing(null)} onSaved={saved} />;
  if (crewEditing) return <CrewMembersDialog crew={crewEditing} selected={crewWorkers(crewEditing.id)} refs={refs} onClose={() => setCrewEditing(null)} onSaved={() => { setCrewEditing(null); action.setNotice("Crew saved."); void members.reload(); refs.reload(); }} />;
  if (suppliersOf) return <MaterialSuppliersDialog material={suppliersOf} links={supplierLinks.data.filter((link) => link.material_id === suppliersOf.id)} refs={refs} onClose={() => setSuppliersOf(null)} onSaved={() => { setSuppliersOf(null); action.setNotice("Suppliers saved. The order plan now uses the usual supplier's delivery time."); void supplierLinks.reload(); }} />;
  if (importing) return <ResourceImport config={config} refs={refs} onClose={() => setImporting(false)} onDone={(added) => { setImporting(false); void list.reload(); refs.reload(); if (added) action.setNotice(`${added} ${added === 1 ? config.one : config.label.toLowerCase()} added.`); }} />;

  const tradeName = (row: CompanyResourceRecord) => row.trade_id ? text(refs.find("trades", String(row.trade_id))?.name) : "";
  const projectsOf = (row: CompanyResourceRecord) => infoOf(row.id)?.projects ?? [];
  const peopleColumns: Column<CompanyResourceRecord>[] = [
    { label: "Person", render: (row) => <span className="grid gap-0.5">
      <span className="font-semibold text-slate-900">{text(row.name)}{row.active === false && <span className="ml-2 align-middle"><Pill>Not in use</Pill></span>}</span>
      <span className="text-xs text-slate-500">{text(row.employee_no)} · {text(row.employment_type)}</span>
    </span> },
    { label: "Position", render: (row) => tradeName(row) || <span className="text-slate-400">Not set</span> },
    { label: "Team", render: (row) => row.teams ? text(row.teams) : <span className="text-slate-400">Not in a team</span> },
    { label: "Working on", render: (row) => {
      const projects = projectsOf(row);
      if (projects.length === 0) return <Pill>Free</Pill>;
      const [first, ...rest] = projects;
      return <span className="grid gap-0.5" title={projects.map((item) => `${item.project_name}${item.job ? ` — ${item.job}` : ""}`).join("\n")}>
        <span className="flex items-center gap-1.5"><span className="max-w-[220px] truncate font-medium text-slate-800">{first.project_name}</span>{rest.length > 0 && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">+{rest.length} more</span>}</span>
        {first.job && <span className="text-xs text-slate-500">{first.job}</span>}
      </span>;
    } },
    { label: "Login", render: (row) => { const info = infoOf(row.id); return info?.user_id ? <span title={info.email ?? ""}><Pill tone={info.login_active ? "green" : undefined}>{info.login_active ? "Has login" : "Login stopped"}</Pill></span> : <span className="text-sm text-slate-400">No login</span>; } }
  ];
  const peopleDetail = (row: CompanyResourceRecord) => [{ label: "Projects", content: projectsOf(row).length === 0 ? <p className="text-sm text-slate-600">Not on any project now.</p>
    : <ul className="grid gap-1.5">{projectsOf(row).map((item) => <li key={item.project_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm"><span className="font-medium text-slate-800">{item.project_name}</span><span className="text-slate-600">{item.job ?? "Worker"}</span></li>)}</ul> }];

  const columns: Column<CompanyResourceRecord>[] = key === "workers" ? peopleColumns : [
    ...config.fields.filter((field) => field.column).map((field) => ({ label: field.label, render: (row: CompanyResourceRecord) => cell(row, field) })),
    ...(key === "crews" ? [{ label: "Who is in it", render: (row: CompanyResourceRecord) => memberCell(row.id) }] : []),
    ...(key === "materials" ? [{ label: "Usual supplier", render: (row: CompanyResourceRecord) => {
      const links = supplierLinks.data.filter((link) => link.material_id === row.id);
      const usual = links.find((link) => link.preferred);
      if (links.length === 0) return <span className="text-slate-500">—</span>;
      return <span>{usual ? `${usual.supplier_name} · ${usual.lead_time_days} days` : <span className="text-slate-500">None chosen</span>}{links.length > (usual ? 1 : 0) && <small className="block text-xs text-slate-600">{links.length} supplier{links.length === 1 ? "" : "s"} listed</small>}</span>;
    } }] : []),
    { label: "Status", render: (row) => row.active === false ? <Pill>Not in use</Pill> : <Pill tone="green">In use</Pill> }
  ];

  return <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
    <ListPicker items={resources} active={key} onChange={choose} />
    <Panel title={config.label} icon={Boxes} action={creatable ? `Add ${config.one}` : undefined} onAction={() => setEditing({})} primaryAction>
      <div className="grid gap-3 p-4">
        <Notice error={action.error ?? list.error ?? members.error} notice={action.notice} onClose={action.clear} />
        <div className="flex flex-wrap items-center gap-2">
          <SearchToolbar value={search} onChange={setSearch} placeholder={`Search ${config.label.toLowerCase()}`} />
          {key === "workers" && <div className="w-56"><Select value={position} onChange={setPosition} options={refs.options("trades")} placeholder="Every position" /></div>}
          {creatable && <button type="button" className={secondaryButtonClass} onClick={() => setImporting(true)}><FileSpreadsheet size={16} />Add many from Excel</button>}
        </div>
        {key === "workers" && <p className="text-sm text-slate-600">Everyone the company employs, listed once. “Free” means not on any project now.</p>}
        {inactive > 0 && <FilterChips value={statusFilter} onChange={setStatusFilter} options={[{ value: "active", label: "In use", count: list.data.length - inactive }, { value: "inactive", label: "Not in use", count: inactive }, { value: "", label: "All", count: list.data.length }]} />}
      </div>
      <RowsTable rows={shown} columns={columns} onEdit={editable ? setEditing : undefined} tabs={key === "workers" ? peopleDetail : key === "crews" ? crewDetail : undefined}
        actions={key === "crews" && editable ? (row) => <button type="button" className={rowButton("slate")} onClick={() => setCrewEditing(row)}><UsersRound size={16} />Who is in it</button>
          : key === "materials" && editable ? (row) => <button type="button" className={rowButton("slate")} onClick={() => setSuppliersOf(row)}><Truck size={16} />Suppliers</button>
          : key === "workers" && onGiveLogin ? (row) => infoOf(row.id)?.user_id || row.active === false ? null : <button type="button" className={rowButton("slate")} onClick={() => onGiveLogin(row.id)}><KeyRound size={16} />Give login</button> : undefined}
        empty={list.loading ? "Loading…" : search ? "Nothing matches." : `No ${config.label.toLowerCase()} yet.`} />
    </Panel>
  </div>;
}

function MemberList({ members }: { members: Array<{ id: string; name: string; trade: string; here: boolean }> }) {
  if (members.length === 0) return <p className="text-sm text-slate-500">Nobody in this crew yet.</p>;
  return <ul className="grid gap-1.5">{[...members].sort((a, b) => a.name.localeCompare(b.name)).map((member) => <li key={member.id} className="text-sm text-slate-800">
    <strong className="font-semibold">{member.name}</strong> <span className="text-slate-500">· {member.trade}</span>{!member.here && <span className="ml-2 text-xs font-semibold text-amber-700">not on this project</span>}
  </li>)}</ul>;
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

type SupplierLinkForm = { supplier_id: string; lead_time_days: string; rate: string; preferred: boolean };

function MaterialSuppliersDialog({ material, links, refs, onClose, onSaved }: { material: CompanyResourceRecord; links: SupplierMaterial[]; refs: Refs; onClose: () => void; onSaved: () => void }) {
  const fallback = String(material.lead_time_days ?? 7);
  const [rows, setRows] = useState<SupplierLinkForm[]>(() => links.map((link) => ({ supplier_id: link.supplier_id, lead_time_days: String(link.lead_time_days), rate: link.rate === null ? "" : String(link.rate), preferred: link.preferred })));
  const action = useAction();
  const suppliers = refs.options("suppliers");
  const update = (index: number, patch: Partial<SupplierLinkForm>) => setRows((current) => current.map((row, at) => at === index ? { ...row, ...patch } : patch.preferred ? { ...row, preferred: false } : row));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (rows.some((row) => !row.supplier_id)) { action.setError("Choose a supplier on every line, or remove the empty line."); return; }
    if (new Set(rows.map((row) => row.supplier_id)).size !== rows.length) { action.setError("Each supplier can only be listed once."); return; }
    const input = rows.map((row) => ({ supplier_id: row.supplier_id, lead_time_days: Number(row.lead_time_days), rate: row.rate === "" ? null : Number(row.rate), preferred: row.preferred }));
    if (await action.run(() => api.setMaterialSuppliers(material.id, input))) onSaved();
  }
  return <Dialog inline title={`Who supplies ${text(material.name ?? material.code)}?`} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <p className="max-w-3xl text-sm text-slate-600">List the suppliers you buy this from, how many days each takes to deliver, and their usual price. The order plan uses the usual supplier's delivery time; without one it uses {fallback} days from the material itself. The price is filled in for you on purchase orders. Labour and machine rates are set in Costs &amp; budget → Rates.</p>
    {suppliers.length === 0 && <p className="text-sm text-slate-600">No suppliers yet. Add them under Suppliers first.</p>}
    <div className="grid gap-2">
      {rows.map((row, index) => <div key={index} className="grid items-end gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[minmax(0,1fr)_8rem_9rem_auto_auto]">
        <label className={labelClass}><span>Supplier<Req /></span><Select required value={row.supplier_id} onChange={(value) => update(index, { supplier_id: value })} options={suppliers.filter((option) => option.value === row.supplier_id || !rows.some((other) => other.supplier_id === option.value))} placeholder="Choose supplier…" /></label>
        <label className={labelClass}><span>Days to deliver<Req /></span><input type="number" min={0} max={365} step={1} required value={row.lead_time_days} onChange={(event) => update(index, { lead_time_days: event.target.value })} className={inputClass} /></label>
        <label className={labelClass}>Usual price<input type="number" inputMode="decimal" min={0} step="any" value={row.rate} onChange={(event) => update(index, { rate: event.target.value })} placeholder="Not set" className={inputClass} /></label>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-700"><input type="radio" name="usual-supplier" className="size-5" checked={row.preferred} onChange={() => update(index, { preferred: true })} />Usual</label>
        <button type="button" className={rowButton("red")} onClick={() => setRows((current) => current.filter((_, at) => at !== index))}>Remove</button>
      </div>)}
    </div>
    <div><button type="button" className={secondaryButtonClass} disabled={rows.length >= suppliers.length} onClick={() => setRows((current) => [...current, { supplier_id: "", lead_time_days: fallback, rate: "", preferred: current.length === 0 }])}>Add a supplier</button></div>
  </Dialog>;
}

function ResourceDialog({ resource, config, refs, row, canDelete, onClose, onSaved }: { resource: CompanyResourceKey; config: Resource; refs: Refs; row: Record<string, unknown>; canDelete: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const fields = config.fields.filter((field) => !field.auto);
  const autoField = config.fields.find((field) => field.auto);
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
    {autoField && <p className="text-sm text-slate-600">{id ? <>{autoField.label}: <strong className="text-slate-900">{text(row[autoField.key])}</strong></> : `The ${autoField.label.toLowerCase()} is given automatically when you save.`}</p>}
    <div className="grid gap-4 sm:grid-cols-2">{fields.map((field) => {
      const value = values[field.key];
      if (field.type === "boolean") return <label key={field.key} className="flex min-h-11 items-center gap-3 text-sm font-semibold text-slate-700 sm:col-span-2"><input type="checkbox" className="size-5" checked={Boolean(value)} onChange={(event) => set(field.key, event.target.checked)} />{field.label}</label>;
      const options: Option[] = field.type === "ref" && field.ref ? refs.options(field.ref).filter((option) => option.value !== id) : (field.options ?? []).map((option) => ({ value: option, label: option === "Equipment" ? "Machines & equipment" : option }));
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
  const fields = config.fields.filter((field) => !field.auto);
  function convert(row: ImportRow): { input: Record<string, unknown>; error: string | null } {
    const input: Record<string, unknown> = {};
    for (const field of fields) {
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
    fields={fields.map((field) => ({
      key: field.key, label: field.label, required: field.required && field.initial === undefined, example: field.example,
      help: field.type === "select" ? `one of: ${field.options?.join(", ")}` : field.type === "ref" ? `code or name, must already be in ${resources.find((item) => item.key === field.ref)?.label ?? "the list"}` : field.type === "boolean" ? "Yes or No" : undefined
    }))}
    check={(row) => convert(row).error}
    save={(row) => api.createCompanyResource(config.key, convert(row).input)} />;
}

const assignmentTypes: Array<{ key: AssignmentResourceType; label: string; one: string; ref: RefKey; group: string }> = [
  { key: "worker", label: "People", one: "people", ref: "workers", group: "" }, { key: "crew", label: "Crews", one: "crews", ref: "crews", group: "" },
  { key: "equipment", label: "Machines & equipment", one: "machines", ref: "equipment", group: "" }, { key: "material", label: "Materials", one: "materials", ref: "materials", group: "" },
  { key: "supplier", label: "Suppliers", one: "suppliers", ref: "suppliers", group: "" }, { key: "subcontractor", label: "Subcontractors", one: "subcontractors", ref: "subcontractors", group: "" }
];

function ProjectAssignments({ projectId, can, refs }: { projectId: string; can: Can; refs: Refs }) {
  const list = useLoader(() => api.listAssignments(projectId), [projectId], []);
  const action = useAction();
  const [type, setType] = useState<AssignmentResourceType>(() => { const saved = takeRemembered("setup.assign"); return assignmentTypes.some((item) => item.key === saved) ? saved as AssignmentResourceType : "worker"; });
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const current = assignmentTypes.find((item) => item.key === type) ?? assignmentTypes[0];
  const rows = list.data.filter((row) => row.resource_type === type)
    .map((row) => ({ ...row, name: refs.label(current.ref, row.resource_id) }))
    .filter((row) => row.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const assignedIds = new Set(list.data.filter((row) => row.resource_type === type).map((row) => row.resource_id));
  const crewMembers = useLoader(() => type === "crew" ? api.listCrewMembers() : Promise.resolve([] as CrewMember[]), [type], [] as CrewMember[]);
  const workersHere = new Set(list.data.filter((row) => row.resource_type === "worker" && row.active !== false).map((row) => row.resource_id));
  const membersOf = (crewId: string) => crewMembers.data.filter((member) => member.crew_id === crewId).map((member) => ({ id: member.worker_id, ...workerInfo(refs, member.worker_id), here: workersHere.has(member.worker_id) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  async function addMissing(crewName: string, ids: string[]) {
    const done = await action.run(async () => {
      for (const id of ids) await api.createAssignment(projectId, { resource_type: "worker", resource_id: id, from_date: null, to_date: null, active: true });
      return true;
    }, `${ids.length} ${ids.length === 1 ? "person" : "people"} from ${crewName} added to this project.`);
    if (done) { void list.reload(); refs.reload(); }
  }

  async function remove(id: string, name: string) {
    if (!window.confirm(`Take ${name} off this project? Old records are kept.`)) return;
    if (await action.run(() => api.deleteAssignment(projectId, id), `${name} taken off the project.`) !== undefined) { void list.reload(); refs.reload(); }
  }

  if (adding) return <AssignDialog projectId={projectId} type={type} label={current.one} options={refs.options(current.ref).filter((option) => !assignedIds.has(option.value))} onClose={() => setAdding(false)} onSaved={(count) => { setAdding(false); action.setNotice(`${count} added to the project.`); void list.reload(); refs.reload(); }} />;

  const picker = <ListPicker items={assignmentTypes} active={type} onChange={(next) => { setType(next); setSearch(""); action.clear(); }} count={(key) => list.data.filter((row) => row.resource_type === key).length} />;
  if (type === "worker") return <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">{picker}<ProjectPeople projectId={projectId} can={can} refs={refs} assignments={list.data.filter((row) => row.resource_type === "worker")} onChanged={() => { void list.reload(); refs.reload(); }} /></div>;

  return <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
    {picker}
    <Panel title={`${current.label} on this project`} icon={UsersRound} action={can("project_assignments.create") ? `Add ${current.one}` : undefined} onAction={() => setAdding(true)} primaryAction>
      <div className="grid gap-3 p-4">
        <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
        <SearchToolbar value={search} onChange={setSearch} placeholder={`Search ${current.one}`} />
      </div>
      <RowsTable<(typeof rows)[number]> rows={rows} empty={list.loading ? "Loading…" : search ? "Nothing matches." : `No ${current.one} on this project yet.`}
        tabs={type === "crew" ? (row) => [{ label: "Who is in it", content: <MemberList members={membersOf(row.resource_id)} /> }] : undefined}
        actions={can("project_assignments.delete") || can("project_assignments.create") ? (row) => {
          const missing = type === "crew" ? membersOf(row.resource_id).filter((member) => !member.here) : [];
          return <>
            {missing.length > 0 && can("project_assignments.create") && <button type="button" disabled={action.busy} className={rowButton()} onClick={() => void addMissing(row.name, missing.map((member) => member.id))}>Add {missing.length} missing</button>}
            {can("project_assignments.delete") && <button type="button" className={rowButton("red")} onClick={() => void remove(row.id, row.name)}>Take off project</button>}
          </>;
        } : undefined}
        columns={[
          { label: "Name", render: (row) => <strong className="text-slate-900">{row.name}</strong> },
          ...(type === "crew" ? [{ label: "Who is in it", render: (row: (typeof rows)[number]) => {
            const members = membersOf(row.resource_id);
            if (members.length === 0) return <span className="text-slate-500">Nobody yet</span>;
            const away = members.filter((member) => !member.here).length;
            return <span><strong className="font-semibold text-slate-800">{members.length} {members.length === 1 ? "person" : "people"}</strong>{away > 0 && <small className="block text-xs font-semibold text-amber-700">{away} not on this project</small>}</span>;
          } }] : []),
          { label: "From", render: (row) => row.from_date ? day(row.from_date) : "Start" },
          { label: "Until", render: (row) => row.to_date ? day(row.to_date) : "End" }
        ]} />
    </Panel>
  </div>;
}

type Assignment = Awaited<ReturnType<typeof api.listAssignments>>[number];
type JobRole = { id: string; key: string; name: string };
const jobFor = (roles: JobRole[], position: string) => roles.find((role) => role.name.toLowerCase() === position.toLowerCase())?.key ?? "";

function ProjectPeople({ projectId, can, refs, assignments, onChanged }: { projectId: string; can: Can; refs: Refs; assignments: Assignment[]; onChanged: () => void }) {
  const canSeeLogins = can("project_memberships.view");
  const memberships = useLoader(() => canSeeLogins ? api.listProjectMemberships(projectId) : Promise.resolve([] as ProjectMembership[]), [projectId], [] as ProjectMembership[]);
  const people = useLoader(() => api.listPeople(), [], [] as PersonInfo[]);
  const roles = useLoader(() => api.listProjectRoles(projectId), [projectId], [] as JobRole[]);
  const action = useAction();
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [jobOf, setJobOf] = useState<{ name: string; userId: string; membership: ProjectMembership | null } | null>(null);
  const loginOf = (workerId: string) => people.data.find((item) => item.worker_id === workerId)?.user_id ?? null;
  const membershipOf = (userId: string | null) => userId ? memberships.data.find((item) => item.user_id === userId) ?? null : null;
  const positionOf = (workerId: string) => { const tradeId = refs.find("workers", workerId)?.trade_id; return tradeId ? refs.label("trades", tradeId) : ""; };
  const rows = assignments.map((row) => { const worker = refs.find("workers", row.resource_id); return { ...row, name: worker ? String(worker.name) : "—", employeeNo: worker ? String(worker.employee_no ?? "") : "", teams: worker?.teams ? String(worker.teams) : "", position: positionOf(row.resource_id), userId: loginOf(row.resource_id) }; })
    .map((row) => ({ ...row, membership: membershipOf(row.userId) }))
    .filter((row) => `${row.name} ${row.employeeNo} ${row.teams} ${row.position} ${row.membership?.role_name ?? ""}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const reload = () => { void memberships.reload(); void people.reload(); onChanged(); };

  async function remove(row: (typeof rows)[number]) {
    if (!window.confirm(`Take ${row.name} off this project?${row.membership ? " They will also lose their login access to it." : ""} Old records are kept.`)) return;
    const done = await action.run(async () => {
      if (row.membership && can("project_memberships.delete")) await api.deleteProjectMembership(projectId, row.membership.id);
      else await api.deleteAssignment(projectId, row.id);
      return true;
    }, `${row.name} taken off the project.`);
    if (done) reload();
  }

  if (adding) return <PeopleAssignDialog projectId={projectId} refs={refs} people={people.data} roles={roles.data} canGiveAccess={can("project_memberships.create")}
    taken={new Set(assignments.map((row) => row.resource_id))} positionOf={positionOf} onClose={() => setAdding(false)} onSaved={(count) => { setAdding(false); action.setNotice(`${count} added to the project.`); reload(); }} />;
  if (jobOf) return <JobDialog projectId={projectId} name={jobOf.name} userId={jobOf.userId} membership={jobOf.membership} roles={roles.data} onClose={() => setJobOf(null)} onSaved={(message) => { setJobOf(null); action.setNotice(message); reload(); }} />;

  return <Panel title="People on this project" icon={UsersRound} action={can("project_assignments.create") ? "Add people" : undefined} onAction={() => setAdding(true)} primaryAction>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? memberships.error ?? people.error} notice={action.notice} onClose={action.clear} />
      <p className="text-sm text-slate-600">Pick people from Company lists → People. Anyone with a login also gets their <strong>job on this project</strong> here — it decides what they can see and do. This is the same list as Settings → Project team.</p>
      <SearchToolbar value={search} onChange={setSearch} placeholder="Search name, position or job" />
    </div>
    <RowsTable<(typeof rows)[number]> rows={rows} empty={search ? "Nothing matches." : "No people on this project yet."}
      actions={(row) => <>
        {row.userId && (row.membership ? can("project_memberships.edit") : can("project_memberships.create")) && <button type="button" className={rowButton("slate")} onClick={() => setJobOf({ name: row.name, userId: row.userId!, membership: row.membership })}>{row.membership ? "Change job" : "Give access"}</button>}
        {can("project_assignments.delete") && <button type="button" className={rowButton("red")} onClick={() => void remove(row)}>Take off project</button>}
      </>}
      columns={[
        { label: "Name", render: (row) => <><strong className="block whitespace-nowrap text-slate-900">{row.name}</strong><small className="text-xs text-slate-500">{row.employeeNo}</small></> },
        { label: "Team", render: (row) => row.teams || <span className="text-slate-400">Not in a team</span> },
        { label: "Position", render: (row) => row.position || <span className="text-slate-500">—</span> },
        { label: "Job on this project", render: (row) => row.membership ? <Pill tone="blue">{row.membership.role_name ?? row.membership.role}</Pill> : row.userId ? <Pill tone="amber">Has login, no access yet</Pill> : <span className="text-slate-500">No login</span> },
        { label: "From", render: (row) => row.from_date ? day(row.from_date) : "Start" },
        { label: "Until", render: (row) => row.to_date ? day(row.to_date) : "End" }
      ]} />
  </Panel>;
}

function JobDialog({ projectId, name, userId, membership, roles, onClose, onSaved }: { projectId: string; name: string; userId: string; membership: ProjectMembership | null; roles: JobRole[]; onClose: () => void; onSaved: (message: string) => void }) {
  const [role, setRole] = useState(membership?.role_key ?? "");
  const action = useAction();
  async function submit(event: FormEvent) {
    event.preventDefault();
    const done = await action.run(() => membership ? api.updateProjectMembership(projectId, membership.id, role) : api.addProjectMembership(projectId, { user_id: userId, role_key: role }));
    if (done) onSaved(`${name} is now ${roles.find((item) => item.key === role)?.name ?? role} on this project.`);
  }
  return <Dialog inline title={`${name}: job on this project`} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <label className={`${labelClass} max-w-md`}><span>Job<Req /></span><Select required value={role} onChange={setRole} options={roles.map((item) => ({ value: item.key, label: item.name }))} placeholder="Choose a job…" />
      <span className="font-normal text-slate-600">The job decides what they can see and do when they log in to this project.</span></label>
  </Dialog>;
}

function PeopleAssignDialog({ projectId, refs, people, roles, canGiveAccess, taken, positionOf, onClose, onSaved }: {
  projectId: string; refs: Refs; people: PersonInfo[]; roles: JobRole[]; canGiveAccess: boolean; taken: Set<string>; positionOf: (workerId: string) => string; onClose: () => void; onSaved: (count: number) => void;
}) {
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [jobs, setJobs] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [position, setPosition] = useState("");
  const [dates, setDates] = useState({ from_date: "", to_date: "" });
  const action = useAction();
  const loginOf = (workerId: string) => people.find((item) => item.worker_id === workerId)?.user_id ?? null;
  const busyOn = (workerId: string) => people.find((item) => item.worker_id === workerId)?.projects ?? [];
  const options = refs.options("workers").filter((option) => !taken.has(option.value));
  const shown = options.filter((option) => (!position || refs.find("workers", option.value)?.trade_id === position) && `${option.label} ${positionOf(option.value)}`.toLowerCase().includes(search.toLowerCase()));
  const withLogin = [...chosen].filter((id) => loginOf(id));
  function flip(id: string) {
    setChosen((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
    setJobs((current) => id in current ? current : { ...current, [id]: jobFor(roles, positionOf(id)) });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (chosen.size === 0) { action.setError("Tick at least one person."); return; }
    if (dates.from_date && dates.to_date && dates.to_date < dates.from_date) { action.setError("\"Until\" must be on or after \"From\"."); return; }
    if (canGiveAccess && withLogin.some((id) => !jobs[id])) { action.setError("Choose a job for everyone with a login."); return; }
    const ids = [...chosen];
    const done = await action.run(async () => {
      for (const id of ids) {
        await api.createAssignment(projectId, { resource_type: "worker", resource_id: id, from_date: dates.from_date || null, to_date: dates.to_date || null, active: true });
        const userId = loginOf(id);
        if (userId && canGiveAccess && jobs[id]) await api.addProjectMembership(projectId, { user_id: userId, role_key: jobs[id] });
      }
      return true;
    });
    if (done) onSaved(ids.length);
  }
  return <Dialog inline title="Add people to this project" onClose={onClose} onSubmit={submit} submitLabel={chosen.size ? `Add ${chosen.size}` : "Add"} busy={action.busy} error={action.error}>
    <div className="flex flex-wrap items-center gap-2">
      <SearchToolbar value={search} onChange={setSearch} placeholder="Search name" />
      <div className="w-56"><Select value={position} onChange={setPosition} options={refs.options("trades")} placeholder="Every position" /></div>
    </div>
    <div className="grid max-h-[24rem] gap-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
      {shown.length === 0 ? <p className="p-3 text-sm text-slate-600">{options.length === 0 ? "Everyone in Company lists → People is already on this project." : "Nothing matches."}</p>
        : shown.map((option) => { const elsewhere = busyOn(option.value); return <label key={option.value} className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-slate-700 hover:bg-slate-50">
          <input type="checkbox" className="size-5" checked={chosen.has(option.value)} onChange={() => flip(option.value)} />
          <span className="min-w-0 flex-1">{option.label}{positionOf(option.value) && <span className="text-slate-500"> · {positionOf(option.value)}</span>}{loginOf(option.value) && <> <Pill tone="blue">Login</Pill></>}</span>
          <small className="text-xs text-slate-500">{elsewhere.length ? `On ${elsewhere.map((item) => item.project_name).join(", ")}` : "Free"}</small>
        </label>; })}
    </div>
    {withLogin.length > 0 && <div className="grid gap-2">
      <p className="text-sm font-semibold text-slate-800">Job on this project for people with a login</p>
      {!canGiveAccess && <p className="text-sm text-slate-600">You cannot give login access. They are added as people; a project manager can give them a job later.</p>}
      {canGiveAccess && withLogin.map((id) => <div key={id} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_16rem]">
        <span className="text-sm text-slate-700">{refs.label("workers", id)}</span>
        <Select required value={jobs[id] ?? ""} onChange={(value) => setJobs((current) => ({ ...current, [id]: value }))} options={roles.map((role) => ({ value: role.key, label: role.name }))} placeholder="Choose a job…" />
      </div>)}
    </div>}
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}>From<input type="date" value={dates.from_date} onChange={(event) => setDates((current) => ({ ...current, from_date: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>Until<input type="date" value={dates.to_date} onChange={(event) => setDates((current) => ({ ...current, to_date: event.target.value }))} className={inputClass} /></label>
    </div>
  </Dialog>;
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
