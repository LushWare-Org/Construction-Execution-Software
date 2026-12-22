import { useState, type FormEvent } from "react";
import { Truck, Wrench } from "lucide-react";
import { api, type Row, type ServiceRecordInput } from "../../lib/api";
import { Dialog, Empty, ModuleFrame, Notice, Panel, Pill, Req, RowsTable, Select, TableToolbar, TabBar, day, inputClass, labelClass, money, num, pct, remember, rowButton, tdClass, text, today, useAction, useLoader } from "./modules/components";
import { allowedTabs } from "./modules/features";
import { useRefs } from "./modules/refs";
import type { ModulePageProps } from "./modules/types";

const serviceTypes: ServiceRecordInput["service_type"][] = ["Scheduled service", "Inspection", "Repair", "Breakdown"];

export function Equipment({ projectLabel, selectedProjectId, can, onNavigate }: ModulePageProps) {
  const tabs = allowedTabs("Equipment", can);
  const [savedTab, setTab] = useState(tabs[0] ?? "Plant on project");
  const tab = tabs.includes(savedTab) ? savedTab : tabs[0] ?? "Plant on project";
  const toAssign = () => { remember("tab.setup", "On this project"); remember("setup.assign", "equipment"); onNavigate("Company & Project Setup"); };

  const labelOf = (key: string) => key === "Plant on project" ? "On this project" : key;
  return <ModuleFrame title="Machines & equipment" description="Machines and equipment on this project: hours, cost, services and repairs." projectLabel={projectLabel}>
    {tabs.length > 1 && <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={tabs.map(labelOf)} active={labelOf(tab)} onChange={(label) => setTab(tabs.find((key) => labelOf(key) === label) ?? label)} /></section>}
    {!selectedProjectId ? <Panel title="Machines & equipment" icon={Truck}><Empty>Select a project first.</Empty></Panel>
      : tab === "Maintenance" ? <Maintenance projectId={selectedProjectId} can={can} onAssign={toAssign} />
      : <Plant projectId={selectedProjectId} can={can} onAssign={toAssign} onRates={() => { remember("tab.cost", "Rates"); onNavigate("Cost Control"); }} />}
  </ModuleFrame>;
}

function Plant({ projectId, can, onAssign, onRates }: { projectId: string; can: ModulePageProps["can"]; onAssign: () => void; onRates: () => void }) {
  const [search, setSearch] = useState("");
  const [ownershipFilter, setOwnershipFilter] = useState("");
  const plant = useLoader(() => api.listPlant(projectId), [projectId], [] as Row[]);
  const showCost = can("cost_items.view");
  const totals = plant.data.reduce<{ worked: number; idle: number; cost: number }>((sum, row) => ({ worked: sum.worked + Number(row.worked_hours), idle: sum.idle + Number(row.idle_hours), cost: sum.cost + Number(row.cost) }), { worked: 0, idle: 0, cost: 0 });
  const shown = plant.data.filter((row) => (!ownershipFilter || String(row.ownership) === ownershipFilter) && `${row.asset_tag ?? ""} ${row.name ?? ""} ${row.class ?? ""} ${row.ownership ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  return <Panel title={`On this project (${plant.data.length})`} icon={Truck} action={can("project_assignments.create") ? "Add or remove machines" : undefined} onAction={onAssign}>
    <Notice error={plant.error} />
    {can("labour_rates.view") || can("equipment_rates.view") ? <p className="px-4 pt-3 text-sm text-slate-600">Hourly rates are set in <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={onRates}>Costs &amp; budget → Rates →</button></p> : null}
    <div className="p-3"><TableToolbar search={search} onSearch={setSearch} placeholder="Search machine, class or asset tag…" filterValue={ownershipFilter} onFilterChange={setOwnershipFilter} filterOptions={[{ value: "Own", label: "Own" }, { value: "Rented", label: "Rented" }, { value: "Leased", label: "Leased" }]} filterLabel="All ownership" /></div>
    {plant.data.length === 0 ? <Empty>{plant.loading ? "Loading…" : <>No machines on this project yet. Add them under <button type="button" className="font-bold text-blue-700" onClick={onAssign}>Company lists → On this project → Machines &amp; equipment</button>.</>}</Empty> : <RowsTable rows={shown} empty="No machines match." title={(row) => `${text(row.asset_tag)} ${text(row.name, "")}`} columns={[
      { label: "Machine", render: (row) => <><strong className="text-slate-800">{text(row.asset_tag)}</strong> {text(row.name)}{row.under_repair ? <> <Pill tone="red">Under repair</Pill></> : null}</> },
      { label: "Class", render: (row) => text(row.class) },
      { label: "Ownership", render: (row) => text(row.ownership) },
      { label: "Working hrs", right: true, render: (row) => num(row.worked_hours) },
      { label: "Idle hrs", right: true, render: (row) => num(row.idle_hours) },
      { label: "Use", render: (row) => { const worked = Number(row.worked_hours); const idle = Number(row.idle_hours); const use = worked + idle > 0 ? worked / (worked + idle) : null; return use === null ? "—" : <Pill tone={use >= 0.75 ? "green" : use >= 0.5 ? "amber" : "red"}>{pct(use)}</Pill>; } },
      { label: "This month", right: true, render: (row) => num(row.worked_this_month) },
      { label: "Last used", render: (row) => day(row.last_used) },
      { label: "Next service", render: (row) => row.next_service ? <span className={String(row.next_service) < today() ? "font-semibold text-red-700" : ""}>{day(row.next_service)}{String(row.next_service) < today() ? " · overdue" : ""}</span> : "—" },
      ...(showCost ? [
        { label: "Rate / hr", right: true, render: (row: Row) => row.hourly_rate === null ? <Pill tone="amber">No rate</Pill> : money(row.hourly_rate) },
        { label: "Cost to date", right: true, render: (row: Row) => <strong>{money(row.cost)}</strong> }
      ] : [])
    ]} footer={<tfoot><tr className="border-t-2 border-slate-300 font-bold"><td className={tdClass} colSpan={3}>Total</td><td className={`${tdClass} text-right`}>{num(totals.worked)}</td><td className={`${tdClass} text-right`}>{num(totals.idle)}</td><td className={tdClass} colSpan={4} />{showCost && <><td /><td className={`${tdClass} text-right`}>{money(totals.cost)}</td></>}<td /></tr></tfoot>} />}
  </Panel>;
}

function Maintenance({ projectId, can, onAssign }: { projectId: string; can: ModulePageProps["can"]; onAssign: () => void }) {
  const list = useLoader(() => api.listServiceRecords(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [editing, setEditing] = useState<Row | null>(null);
  const [search, setSearch] = useState("");
  const shown = list.data.filter((row) => `${row.asset_tag ?? ""} ${row.machine_name ?? ""} ${row.service_type ?? ""} ${row.performed_by ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const total = shown.reduce((sum, row) => sum + Number(row.cost ?? 0), 0);
  async function remove(row: Row) {
    if (!window.confirm(`Delete this ${text(row.service_type).toLowerCase()} record?`)) return;
    if (await action.run(() => api.deleteServiceRecord(projectId, String(row.id)), "Service record deleted.") !== undefined) void list.reload();
  }
  if (editing) return <ServiceDialog projectId={projectId} row={editing} onAssign={onAssign} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); action.setNotice("Service record saved."); void list.reload(); }} />;
  return <Panel title={`Services and repairs (${list.data.length})`} icon={Wrench} action={can("service_records.create") ? "Add a service or repair" : undefined} onAction={() => setEditing({})} primaryAction>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
      <p className="text-sm text-slate-600">A machine shows as <strong>Under repair</strong> while a repair or breakdown is still Scheduled. The earliest Scheduled service is its <strong>Next service</strong> under On this project.</p>
      <TableToolbar search={search} onSearch={setSearch} placeholder="Search machine, type or who did it…" />
    </div>
    <RowsTable rows={shown} empty={list.loading ? "Loading…" : "No services or repairs yet."} title={(row) => `${text(row.asset_tag)} · ${text(row.service_type)}`} columns={[
      { label: "Machine", render: (row) => <><strong className="text-slate-800">{text(row.asset_tag)}</strong> {text(row.machine_name)}</> },
      { label: "Date", render: (row) => day(row.service_date) },
      { label: "Type", render: (row) => text(row.service_type) },
      { label: "Status", render: (row) => <Pill tone={row.status === "Completed" ? "green" : "blue"}>{text(row.status)}</Pill> },
      { label: "Done by", render: (row) => text(row.performed_by) },
      { label: "Cost", right: true, render: (row) => row.cost === null ? "—" : money(row.cost) }
    ]} onEdit={can("service_records.edit") ? setEditing : undefined}
      actions={can("service_records.delete") ? (row) => <button type="button" className={rowButton("red")} onClick={() => void remove(row)}>Delete</button> : undefined}
      footer={<tfoot><tr className="border-t-2 border-slate-200"><td colSpan={5} className={`${tdClass} text-right font-bold`}>Total</td><td className={`${tdClass} text-right font-extrabold tabular-nums`}>{money(total)}</td><td /></tr></tfoot>} />
  </Panel>;
}

function ServiceDialog({ projectId, row, onAssign, onClose, onSaved }: { projectId: string; row: Row; onAssign: () => void; onClose: () => void; onSaved: () => void }) {
  const refs = useRefs(projectId, ["equipment"]);
  const machines = refs.options("equipment", true);
  const action = useAction();
  const [form, setForm] = useState({
    equipment_id: text(row.equipment_id, ""), service_date: text(row.service_date, today()), service_type: text(row.service_type, "Scheduled service"),
    status: text(row.status, "Scheduled"), performed_by: text(row.performed_by, ""), cost: row.cost === null || row.cost === undefined ? "" : String(row.cost), notes: text(row.notes, "")
  });
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: ServiceRecordInput = {
      equipment_id: form.equipment_id, service_date: form.service_date, service_type: form.service_type as ServiceRecordInput["service_type"],
      status: form.status as ServiceRecordInput["status"], performed_by: form.performed_by.trim() || null, cost: form.cost === "" ? null : Number(form.cost), notes: form.notes.trim()
    };
    if (await action.run(() => api.saveServiceRecord(projectId, row.id ? String(row.id) : null, input)) !== undefined) onSaved();
  }
  return <Dialog inline title={row.id ? "Edit service or repair" : "Add a service or repair"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    {machines.length === 0 && !refs.loading && <p className="text-sm text-slate-600">No machines on this project yet. <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={onAssign}>Add them first →</button></p>}
    <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}><span>Machine<Req /></span><Select required value={form.equipment_id} onChange={set("equipment_id")} options={machines} placeholder="Choose a machine on this project…" /></label>
      <label className={labelClass}><span>Type<Req /></span><Select required value={form.service_type} onChange={set("service_type")} options={serviceTypes.map((value) => ({ value, label: value }))} /></label>
      <label className={labelClass}><span>Date<Req /></span><input type="date" required value={form.service_date} onChange={(event) => set("service_date")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}><span>Status<Req /></span><Select required value={form.status} onChange={set("status")} options={[{ value: "Scheduled", label: "Scheduled — not done yet" }, { value: "Completed", label: "Completed" }]} /></label>
      <label className={labelClass}>Done by<input value={form.performed_by} onChange={(event) => set("performed_by")(event.target.value)} placeholder="e.g. Company workshop" className={inputClass} /></label>
      <label className={labelClass}>Cost<input type="number" inputMode="decimal" min={0} step="any" value={form.cost} onChange={(event) => set("cost")(event.target.value)} className={inputClass} /></label>
      <label className={`${labelClass} sm:col-span-2`}>Notes<textarea rows={2} value={form.notes} onChange={(event) => set("notes")(event.target.value)} className={inputClass} /></label>
    </div>
  </Dialog>;
}
