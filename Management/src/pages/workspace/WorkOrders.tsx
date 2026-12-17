import { useState, type FormEvent } from "react";
import { Activity, AlertTriangle, CheckCircle2, ClipboardList, ShieldAlert } from "lucide-react";
import { api, entityApi, type ActivityRecord, type EntityRecord, type Row } from "../../lib/api";
import { BlockerList, ReadinessToggle, useExpanded } from "./modules/readiness";
import {
  Dialog, Empty, Hint, MetricCompact, ModuleFrame, Notice, Pagination, Panel, Pill, SearchToolbar, Select, TableToolbar, TabBar, WorkOrderTable, day, inputClass, labelClass,
  linkButtonClass, tdClass, text, thClass, useAction, useLoader, usePage } from "./modules/components";
import type { Can, ModulePageProps, WorkOrder } from "./modules/types";

const views = ["Register", "Constraints"];
const constraintTypes = ["Hold point / inspection", "RFI / drawings", "Materials", "Plant", "Labour", "Permit / access", "Weather", "Other"];

export function WorkOrders({ projectLabel, selectedProjectId, orders, search, onSearch, statusFilter, onStatusFilter, onCommand, onCreateOrder, onEditOrder, onRefresh, can }: ModulePageProps) {
  const count = (status: string) => orders.filter((order) => order.status === status).length;
  const [view, setView] = useState(views[0]);
  const openConstraints = useLoader(() => selectedProjectId ? api.listConstraints(selectedProjectId) : Promise.resolve([] as Row[]), [selectedProjectId], [] as Row[]);
  const activities = useLoader(() => selectedProjectId && can("schedule_activities.view") ? api.listActivities(selectedProjectId) : Promise.resolve([] as ActivityRecord[]), [selectedProjectId], [] as ActivityRecord[]);
  const activityById = new Map(activities.data.map((activity) => [activity.id, activity]));
  const expanded = useExpanded();
  const readinessChip = (order: WorkOrder) => {
    const activity = order.raw?.activity_id ? activityById.get(order.raw.activity_id) : undefined;
    if (!activity || !activity.readiness.startsWith("Waiting") || order.status === "Complete" || order.status === "In progress") return null;
    const key = `${order.code}:${activity.id}`;
    return <div className="mt-1 grid gap-1">
      <span className="text-[10px] text-slate-500">Activity {activity.activity_code}:</span>
      <ReadinessToggle row={activity} open={expanded.isOpen(key)} onToggle={() => expanded.toggle(key)} />
      {expanded.isOpen(key) && <BlockerList row={activity} />}
    </div>;
  };
  return <ModuleFrame title="Work Orders" description="Work issued to crews and its progress." projectLabel={projectLabel} action={can("work_orders.create") ? "New work order" : undefined} onAction={onCreateOrder}>
    <div className="grid gap-2 sm:grid-cols-4">
      <MetricCompact label="Ready to start" value={`${count("Ready")}`} icon={CheckCircle2} />
      <MetricCompact label="In progress" value={`${count("In progress")}`} icon={Activity} tone="green" />
      <MetricCompact label="Blocked" value={`${count("Blocked")}`} icon={AlertTriangle} tone={count("Blocked") ? "red" : undefined} />
      <MetricCompact label="Complete" value={`${count("Complete")}`} icon={ClipboardList} />
    </div>
    <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={views} active={view} onChange={setView} counts={{ Constraints: openConstraints.data.filter((row) => row.status === "Open").length }} /></section>
    {view === "Register" && <Panel title="Work order register" icon={ClipboardList}>
      <div className="flex flex-wrap items-center gap-2 p-3">
        <SearchToolbar value={search} onChange={onSearch} placeholder="Search code, activity, location or crew" />
        <select value={statusFilter} onChange={(event) => onStatusFilter(event.target.value)} className="h-9 rounded border border-slate-200 bg-white px-2 text-xs text-slate-600"><option>All statuses</option><option>Ready</option><option>In progress</option><option>Blocked</option><option>Complete</option></select>
      </div>
      <WorkOrderTable orders={orders} can={can} onCommand={onCommand} onEdit={onEditOrder} extra={readinessChip} />
    </Panel>}
    {view === "Constraints" && selectedProjectId && <Constraints projectId={selectedProjectId} list={openConstraints} orders={orders.filter((order) => order.id).map((order) => ({ value: order.id as string, label: `${order.code} — ${order.activity}` }))} can={can} onChanged={() => { void openConstraints.reload(); onRefresh(); }} />}
  </ModuleFrame>;
}

function Constraints({ projectId, list, orders, can, onChanged }: { projectId: string; list: { data: Row[]; loading: boolean; error: string | null }; orders: Array<{ value: string; label: string }>; can: Can; onChanged: () => void }) {
  const action = useAction();
  const [adding, setAdding] = useState(false);
  const [statusFilter, setStatusFilter] = useState("Open");
  const [search, setSearch] = useState("");
  const open = list.data.filter((row) => row.status === "Open");
  const shown = list.data.filter((row) =>
    (statusFilter === "All" || row.status === statusFilter) &&
    `${row.work_order_code ?? ""} ${row.work_order_activity ?? ""} ${row.type ?? ""} ${row.description ?? ""} ${row.source_status ?? ""}`.toLowerCase().includes(search.toLowerCase())
  );
  const { rows, ...paging } = usePage(shown, `${statusFilter}|${search}`);
  const editable = can("work_orders.edit");

  async function command(row: Row, name: "clear" | "reopen") {
    if (await action.run(() => api.commandConstraint(projectId, String(row.id), name), name === "clear" ? "Cleared. Press Resume on the work order when the crew can carry on." : "Reopened. The work order is blocked again.")) { onChanged(); }
  }

  return <Panel title={`Constraints (${open.length} open)`} icon={ShieldAlert} action={editable ? "Add constraint" : undefined} onAction={() => setAdding(true)} primaryAction>
    <div className="grid gap-2 p-3">
      <Hint>A constraint is anything stopping a work order: a hold point not passed, an unanswered RFI, missing materials, no permit. While one is open the work order is Blocked and cannot be started or resumed. If it is linked to an inspection or RFI, it clears by itself when the inspection passes or the RFI is answered.</Hint>
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
      <TableToolbar
        search={search}
        onSearch={setSearch}
        placeholder="Search work order, type or description…"
        filterValue={statusFilter}
        onFilterChange={setStatusFilter}
        filterOptions={[{ value: "Open", label: "Open" }, { value: "Cleared", label: "Cleared" }, { value: "All", label: "All statuses" }]}
        filterLabel="All statuses"
      />
    </div>
    {shown.length === 0 ? <Empty>{list.loading ? "Loading…" : "No open constraints."}</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-left">
      <thead><tr>{["Work order", "Type", "What is stopping it", "Linked record", "Due", "Status", ""].map((heading, index) => <th key={index} className={thClass}>{heading}</th>)}</tr></thead>
      <tbody>{rows.map((row) => <tr key={String(row.id)} className="border-t border-slate-100">
        <td className={tdClass}><strong className="block text-xs text-blue-700">{text(row.work_order_code)}</strong><span className="text-xs text-slate-600">{text(row.work_order_activity)}</span></td>
        <td className={tdClass}>{text(row.type)}</td>
        <td className={tdClass}>{text(row.description)}</td>
        <td className={tdClass}>{row.source_id ? <span className="text-xs">{row.source_entity === "inspections" ? "Inspection" : "Issue / RFI"}: {text(row.source_title)} <Pill>{text(row.source_status)}</Pill></span> : "—"}</td>
        <td className={tdClass}>{day(row.due_date)}</td>
        <td className={tdClass}>{row.status === "Open" ? <Pill tone="red">Open</Pill> : <Pill tone="green">Cleared</Pill>}</td>
        <td className={`${tdClass} text-right`}>{editable && (row.status === "Open"
          ? !row.source_id && <button type="button" className={linkButtonClass} onClick={() => void command(row, "clear")}>Clear</button>
          : <button type="button" className="text-xs font-bold text-slate-600" onClick={() => void command(row, "reopen")}>Reopen</button>)}</td>
      </tr>)}</tbody>
    </table></div>}
    <Pagination {...paging} />
    {adding && <ConstraintDialog projectId={projectId} orders={orders} onClose={() => setAdding(false)} onSaved={(status) => { setAdding(false); action.setNotice(status === "Open" ? "Constraint added. The work order is now Blocked." : "Added, but the linked record is already passed or answered, so it is cleared."); onChanged(); }} />}
  </Panel>;
}

function ConstraintDialog({ projectId, orders, onClose, onSaved }: { projectId: string; orders: Array<{ value: string; label: string }>; onClose: () => void; onSaved: (status: string) => void }) {
  const [form, setForm] = useState({ work_order_id: "", type: constraintTypes[0], description: "", source: "", due_date: "" });
  const action = useAction();
  const inspections = useLoader(() => entityApi("inspections").list(projectId, { limit: 100 }).then((page) => page.items), [projectId], [] as EntityRecord[]);
  const issues = useLoader(() => entityApi("site_issues").list(projectId, { limit: 100 }).then((page) => page.items), [projectId], [] as EntityRecord[]);
  const sources = [
    ...inspections.data.filter((row) => row.status !== "Passed").map((row) => ({ value: `inspections:${row.id}`, label: `Inspection: ${text(row.title)} (${text(row.status)})` })),
    ...issues.data.filter((row) => row.status === "Open" || row.status === "Response due").map((row) => ({ value: `site_issues:${row.id}`, label: `${text(row.type)}: ${text(row.title)} (${text(row.status)})` }))
  ];
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  function pickSource(value: string) {
    const picked = sources.find((option) => option.value === value);
    setForm((current) => ({
      ...current,
      source: value,
      type: value.startsWith("inspections:") ? "Hold point / inspection" : value.startsWith("site_issues:") ? "RFI / drawings" : current.type,
      description: current.description || (picked ? picked.label.replace(/ \([^)]*\)$/, "") : "")
    }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    const [entity, id] = form.source ? form.source.split(":") : [null, null];
    const saved = await action.run(() => api.createConstraint(projectId, {
      work_order_id: form.work_order_id, type: form.type, description: form.description.trim(),
      source_entity: entity as "inspections" | "site_issues" | null, source_id: id, due_date: form.due_date || null
    }));
    if (saved) onSaved(String(saved.status));
  }
  return <Dialog title="Add constraint" eyebrow="WORK ORDERS" onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}>Work order<Select required value={form.work_order_id} onChange={set("work_order_id")} options={orders} placeholder="Choose…" /></label>
      <label className={`${labelClass} sm:col-span-2`}>Linked inspection or RFI (optional)<Select value={form.source} onChange={pickSource} options={sources} placeholder="Not linked — clear it by hand" /></label>
      <label className={labelClass}>Type<Select value={form.type} onChange={set("type")} options={constraintTypes.map((value) => ({ value, label: value }))} /></label>
      <label className={labelClass}>Must be cleared by<input type="date" value={form.due_date} onChange={(event) => set("due_date")(event.target.value)} className={inputClass} /></label>
      <label className={`${labelClass} sm:col-span-2`}>What is stopping the work<input required maxLength={1000} value={form.description} onChange={(event) => set("description")(event.target.value)} placeholder="e.g. Rebar inspection before pour" className={inputClass} /></label>
    </div>
  </Dialog>;
}
