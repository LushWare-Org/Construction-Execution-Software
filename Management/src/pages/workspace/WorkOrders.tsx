import { useState, type FormEvent } from "react";
import { ArrowRight, CalendarDays, ClipboardList, Pencil, ShieldAlert, Wallet } from "lucide-react";
import { api, entityApi, type ActivityRecord, type DailyLog, type EntityRecord, type Row } from "../../lib/api";
import { BlockerList, ReadinessToggle, useExpanded } from "./modules/readiness";
import { allowedTabs } from "./modules/features";
import { useRefs } from "./modules/refs";
import {
  DetailGrid, DetailPage, FormTabs, ProgressBar, ViewCard, orderActions, primaryButtonClass, remember, takeRemembered,
  Dialog, Empty, FilterChips, ModuleFrame, Notice, Panel, RowsTable, rowButton, Pill, SearchToolbar, Select, TableToolbar, TabBar, WorkOrderTable, day, inputClass, labelClass,
  linkButtonClass, secondaryButtonClass, text, useAction, useLoader, Req } from "./modules/components";
import type { Can, ModulePageProps, WorkOrder } from "./modules/types";

const views = ["All work orders", "What is stopping work"];
const constraintLabels: Record<string, string> = { "Hold point / inspection": "Inspection not passed", "RFI / drawings": "Question or drawing not answered", Plant: "Machines & equipment" };
const constraintTypes = ["Hold point / inspection", "RFI / drawings", "Materials", "Plant", "Labour", "Permit / access", "Weather", "Other"];
const statuses = ["Ready", "In progress", "Blocked", "Complete"];

export function WorkOrders({ projectLabel, selectedProjectId, orders, search, onSearch, statusFilter, onStatusFilter, onCommand, onCreateOrder, onEditOrder, onRefresh, onNavigate, can }: ModulePageProps) {
  const [view, setView] = useState(views[0]);
  const [viewing, setViewing] = useState<string | null>(() => takeRemembered("workorders.view"));
  const matching = orders.filter((order) => statusFilter === "All statuses" || order.status === statusFilter);
  const count = (status: string) => orders.filter((order) => order.status === status).length;
  const [adding, setAdding] = useState(false);
  const [addedNotice, setAddedNotice] = useState<string | null>(null);
  const openConstraints = useLoader(() => selectedProjectId && can("work_constraints.view") ? api.listConstraints(selectedProjectId) : Promise.resolve([] as Row[]), [selectedProjectId], [] as Row[]);
  const activities = useLoader(() => selectedProjectId && can("schedule_activities.view") ? api.listActivities(selectedProjectId) : Promise.resolve([] as ActivityRecord[]), [selectedProjectId], [] as ActivityRecord[]);
  const activityById = new Map(activities.data.map((activity) => [activity.id, activity]));
  const expanded = useExpanded();
  const readinessChip = (order: WorkOrder) => {
    const activity = order.raw?.activity_id ? activityById.get(order.raw.activity_id) : undefined;
    if (!activity || !activity.readiness.startsWith("Waiting") || order.status === "Complete" || order.status === "In progress") return null;
    const key = `${order.code}:${activity.id}`;
    return <div className="mt-1 grid gap-1">
      <span className="text-xs text-slate-500">Activity {activity.activity_code}:</span>
      <ReadinessToggle row={activity} open={expanded.isOpen(key)} onToggle={() => expanded.toggle(key)} />
      {expanded.isOpen(key) && <BlockerList row={activity} />}
    </div>;
  };
  const orderOptions = orders.filter((order) => order.id).map((order) => ({ value: order.id as string, label: `${order.code} — ${order.activity}` }));
  const changed = () => { void openConstraints.reload(); onRefresh(); };
  if (adding && selectedProjectId) return <ConstraintDialog projectId={selectedProjectId} orders={orderOptions} onClose={() => setAdding(false)} onSaved={(status) => { setAdding(false); setView(views[1]); setAddedNotice(status === "Open" ? "Added. The work order is now blocked until this is cleared." : "Added, but the linked inspection or question is already passed or answered, so it is cleared."); changed(); }} />;
  const shownOrder = viewing ? orders.find((order) => order.code === viewing) : undefined;
  if (shownOrder && selectedProjectId) return <WorkOrderView projectId={selectedProjectId} order={shownOrder} can={can} constraints={openConstraints.data}
    activity={shownOrder.raw?.activity_id ? activityById.get(shownOrder.raw.activity_id) : undefined}
    onBack={() => setViewing(null)} onEdit={() => { remember("workorders.view", shownOrder.code); onEditOrder(shownOrder); }} onCommand={onCommand} onNavigate={onNavigate}
    onAddBlocker={() => { setAddedNotice(null); setAdding(true); window.scrollTo({ top: 0 }); }} />;
  return <ModuleFrame title="Work orders" description="Jobs given to crews and how far along they are." projectLabel={projectLabel} action={can("work_orders.create") ? "New work order" : undefined} onAction={onCreateOrder}>
    <section className="rounded-xl border border-slate-200 bg-white"><TabBar tabs={views.filter((item) => allowedTabs("Work Orders", can).includes(item))} active={view} onChange={setView} counts={{ [views[1]]: openConstraints.data.filter((row) => row.status === "Open").length }} /></section>
    {view === views[0] && <Panel title="Work orders" icon={ClipboardList}>
      <div className="grid gap-3 p-4">
        <SearchToolbar value={search} onChange={onSearch} placeholder="Search by code, job, location or crew" />
        <FilterChips value={statusFilter} onChange={onStatusFilter} options={[{ value: "All statuses", label: "All", count: orders.length }, ...statuses.map((status) => ({ value: status, label: status === "Ready" ? "Ready to start" : status, count: count(status) }))]} />
      </div>
      <WorkOrderTable orders={matching} can={can} onCommand={onCommand} onOpen={(order) => { setViewing(order.code); window.scrollTo({ top: 0 }); }} extra={readinessChip} />
    </Panel>}
    {view === views[1] && selectedProjectId && <Constraints projectId={selectedProjectId} list={openConstraints} can={can} notice={addedNotice} onAdd={() => { setAddedNotice(null); setAdding(true); window.scrollTo({ top: 0 }); }} onChanged={changed} />}
  </ModuleFrame>;
}

function WorkOrderView({ projectId, order, activity, constraints, can, onBack, onEdit, onCommand, onNavigate, onAddBlocker }: {
  projectId: string; order: WorkOrder; activity?: ActivityRecord; constraints: Row[]; can: Can; onBack: () => void; onEdit: () => void;
  onCommand: ModulePageProps["onCommand"]; onNavigate: ModulePageProps["onNavigate"]; onAddBlocker: () => void;
}) {
  const raw = order.raw;
  const refs = useRefs(projectId, ["wbs", "cost-codes"]);
  const logs = useLoader(() => can("daily_logs.view") ? api.listDailyLogs(projectId) : Promise.resolve([] as DailyLog[]), [projectId], [] as DailyLog[]);
  const mine = logs.data.filter((log) => log.work_order_id === order.id).sort((a, b) => b.log_date.localeCompare(a.log_date));
  const blockers = constraints.filter((row) => row.work_order_id === order.id);
  const openBlockers = blockers.filter((row) => row.status === "Open").length;
  const done = order.plannedQuantity ? Math.min(1, (order.actualQuantity ?? 0) / order.plannedQuantity) : null;
  const go = (module: Parameters<ModulePageProps["onNavigate"]>[0], memory?: [string, string]) => { if (memory) remember(memory[0], memory[1]); onNavigate(module); };
  const link = (label: string, onClick: () => void) => <button type="button" onClick={onClick} className={`${linkButtonClass} inline-flex w-max items-center gap-1`}>{label}<ArrowRight size={14} /></button>;
  const actions = orderActions[order.status].filter((item) => can(item.permission));

  return <DetailPage backLabel="All work orders" onBack={onBack} subtitle={order.code} title={order.activity}
    status={<><Pill>{order.status}</Pill>{raw?.priority && raw.priority !== "Normal" && <Pill tone={raw.priority === "Urgent" ? "red" : "amber"}>{raw.priority} priority</Pill>}{openBlockers > 0 && <Pill tone="red">{openBlockers} blocker{openBlockers === 1 ? "" : "s"} open</Pill>}</>}
    actions={<>
      {actions.map((item) => <button key={item.command} type="button" onClick={() => onCommand(order.code, item.command)} className={secondaryButtonClass}>{item.label}</button>)}
      {can("work_orders.edit") && order.status !== "Complete" && <button type="button" onClick={onEdit} className={primaryButtonClass}><Pencil size={16} />Edit</button>}
    </>}>
    <FormTabs wide steps={false} tabs={[
      { label: "Overview", content: <div className="grid gap-5 lg:grid-cols-3">
        <div className="grid content-start gap-5 lg:col-span-2">
          <ViewCard title="The job" icon={ClipboardList}>
            <div className="grid gap-5">
              <DetailGrid columns={2} items={[
                { label: "Where", value: order.location },
                { label: "Crew", value: order.crew },
                { label: "Target", value: order.planned },
                { label: "Done so far", value: order.actual }
              ]} />
              {done !== null && <div className="grid gap-1.5 rounded-lg bg-slate-50 p-3"><span className="text-xs font-semibold text-slate-600">Progress from approved daily reports</span><ProgressBar value={done} /></div>}
            </div>
          </ViewCard>
          <ViewCard title="Instructions for the crew">{raw?.instructions ? <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{raw.instructions}</p> : <p className="text-sm text-slate-400">No instructions written.</p>}</ViewCard>
          {activity && activity.readiness.startsWith("Waiting") && order.status !== "Complete" && <ViewCard title="Why it cannot start yet" icon={ShieldAlert}><BlockerList row={activity} /></ViewCard>}
        </div>
        <div className="grid content-start gap-5">
          <ViewCard title="Schedule & plan" icon={CalendarDays}>
            <div className="grid gap-4">
              <DetailGrid columns={1} items={[
                { label: "Start on", value: day(raw?.planned_start) },
                { label: "Finish by", value: day(raw?.planned_finish) },
                { label: "Schedule activity", value: activity ? `${activity.activity_code} ${activity.title}` : null },
                { label: "Work breakdown item", value: raw?.wbs_node_id ? refs.label("wbs", raw.wbs_node_id) : null }
              ]} />
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 pt-3">
                {link("Schedule", () => go("Planning & Schedule"))}
                {link("Work breakdown", () => go("WBS & Work Packages"))}
                {!activity && can("work_orders.edit") && <button type="button" onClick={onEdit} className={linkButtonClass}>Link to the schedule</button>}
              </div>
            </div>
          </ViewCard>
          <ViewCard title="Cost" icon={Wallet}>
            <div className="grid gap-4">
              <DetailGrid columns={1} items={[{ label: "Cost code", value: raw?.cost_code_id ? refs.label("cost-codes", raw.cost_code_id) : null }]} />
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 pt-3">
                {can("cost_items.view") && link("Costs & budget", () => go("Cost Control"))}
                {!raw?.cost_code_id && can("work_orders.edit") && <button type="button" onClick={onEdit} className={linkButtonClass}>Set a cost code</button>}
              </div>
            </div>
          </ViewCard>
        </div>
      </div> },
      { label: "Daily reports", count: mine.length, content: <Panel title="Daily reports for this work order" icon={ClipboardList} action={can("daily_logs.create") ? "New daily report" : undefined} onAction={() => go("Daily Logs", ["dailylogs.new", "1"])}>
        {mine.length === 0 ? <Empty>{logs.loading ? "Loading…" : "No daily reports yet."}</Empty> : <ul className="divide-y divide-slate-100">{mine.map((log) => <li key={log.id}><button type="button" onClick={() => go("Daily Logs", ["dailylogs.open", log.id])} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50">
          <span className="min-w-0"><strong className="block text-sm text-slate-900">{day(log.log_date)}</strong><small className="block truncate text-xs text-slate-600">{log.summary || "No summary"}</small></span>
          <span className="flex items-center gap-2"><Pill>{log.status === "Submitted" ? "Waiting for approval" : log.status === "Rejected" ? "Sent back" : log.status}</Pill><ArrowRight size={14} className="text-slate-400" /></span>
        </button></li>)}</ul>}
      </Panel> },
      ...(!can("work_constraints.view") ? [] : [{ label: "Blockers", count: openBlockers, alert: true, content: <Panel title="What is stopping this work" icon={ShieldAlert} action={can("work_orders.edit") ? "Add a blocker" : undefined} onAction={onAddBlocker} primaryAction>
        {blockers.length === 0 ? <Empty>Nothing is stopping this work order.</Empty> : <ul className="divide-y divide-slate-100">{blockers.map((item) => <li key={String(item.id)} className="grid gap-1 px-4 py-3">
          <div className="flex items-start justify-between gap-3"><span className="text-sm font-semibold text-slate-900">{text(item.description)}</span>{item.status === "Open" ? <Pill tone="red">Open</Pill> : <Pill tone="green">Cleared</Pill>}</div>
          <small className="text-xs text-slate-600">{[constraintLabels[text(item.type)] ?? text(item.type), item.due_date ? `clear by ${day(item.due_date)}` : null, item.source_id ? `${item.source_entity === "inspections" ? "Inspection" : "Site issue"}: ${text(item.source_title)} · ${text(item.source_status)}` : null].filter(Boolean).join(" · ")}</small>
        </li>)}</ul>}
      </Panel> }])
    ]} />
  </DetailPage>;
}

function Constraints({ projectId, list, can, notice, onAdd, onChanged }: { projectId: string; list: { data: Row[]; loading: boolean; error: string | null }; can: Can; notice: string | null; onAdd: () => void; onChanged: () => void }) {
  const action = useAction();
  const [statusFilter, setStatusFilter] = useState("Open");
  const [search, setSearch] = useState("");
  const open = list.data.filter((row) => row.status === "Open");
  const shown = list.data.filter((row) =>
    (statusFilter === "All" || row.status === statusFilter) &&
    `${row.work_order_code ?? ""} ${row.work_order_activity ?? ""} ${row.type ?? ""} ${row.description ?? ""} ${row.source_status ?? ""}`.toLowerCase().includes(search.toLowerCase())
  );
  const editable = can("work_orders.edit");

  async function command(row: Row, name: "clear" | "reopen") {
    if (await action.run(() => api.commandConstraint(projectId, String(row.id), name), name === "clear" ? "Cleared. Press Resume on the work order when the crew can carry on." : "Reopened. The work order is blocked again.")) { onChanged(); }
  }

  return <Panel title={`What is stopping work (${open.length} open)`} icon={ShieldAlert} action={editable ? "Add a blocker" : undefined} onAction={onAdd} primaryAction>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? list.error} notice={action.notice ?? notice} onClose={action.clear} />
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
    <RowsTable rows={shown} empty={list.loading ? "Loading…" : statusFilter === "Open" ? "Nothing is stopping work right now." : "Nothing in this list."}
      title={(row) => text(row.description)}
      columns={[
        { label: "Work order", render: (row) => <><strong className="block text-xs text-slate-600">{text(row.work_order_code)}</strong><span className="text-sm text-slate-800">{text(row.work_order_activity)}</span></> },
        { label: "Type", render: (row) => constraintLabels[text(row.type)] ?? text(row.type) },
        { label: "What is stopping it", render: (row) => text(row.description) },
        { label: "Linked record", render: (row) => row.source_id ? <span className="text-xs">{row.source_entity === "inspections" ? "Inspection" : "Site issue"}: {text(row.source_title)} <Pill>{text(row.source_status)}</Pill></span> : "—" },
        { label: "Clear by", render: (row) => day(row.due_date) },
        { label: "Status", render: (row) => row.status === "Open" ? <Pill tone="red">Open</Pill> : <Pill tone="green">Cleared</Pill> }
      ]}
      actions={editable ? (row) => row.status === "Open"
        ? !row.source_id && <button type="button" className={rowButton("green")} onClick={() => void command(row, "clear")}>Mark as cleared</button>
        : <button type="button" className={rowButton("slate")} onClick={() => void command(row, "reopen")}>Reopen</button> : undefined} />
  </Panel>;
}

function ConstraintDialog({ projectId, orders, onClose, onSaved }: { projectId: string; orders: Array<{ value: string; label: string }>; onClose: () => void; onSaved: (status: string) => void }) {
  const [form, setForm] = useState({ work_order_id: "", type: constraintTypes[0], description: "", source: "", due_date: "" });
  const action = useAction();
  const inspections = useLoader(() => entityApi("inspections").list(projectId, { limit: 100 }).then((page) => page.items), [projectId], [] as EntityRecord[]);
  const issues = useLoader(() => entityApi("site_issues").list(projectId, { limit: 100 }).then((page) => page.items), [projectId], [] as EntityRecord[]);
  const sources = [
    ...inspections.data.filter((row) => row.status !== "Passed").map((row) => ({ value: `inspections:${row.id}`, label: `Inspection: ${text(row.title)} · ${text(row.status)}` })),
    ...issues.data.filter((row) => row.status === "Open" || row.status === "Response due").map((row) => ({ value: `site_issues:${row.id}`, label: `${text(row.type) === "RFI" ? "Question" : text(row.type)}: ${text(row.title)} · ${text(row.status)}` }))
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
  return <Dialog inline title="Add a blocker to a work order" onClose={onClose} onSubmit={submit} submitLabel="Add blocker" busy={action.busy} error={action.error}>
    <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}><span>Work order<Req /></span><Select required value={form.work_order_id} onChange={set("work_order_id")} options={orders} placeholder="Choose…" /></label>
      <label className={`${labelClass} sm:col-span-2`}>Linked inspection or site issue<Select value={form.source} onChange={pickSource} options={sources} placeholder="Not linked — clear it by hand" /></label>
      <label className={labelClass}>Type<Select value={form.type} onChange={set("type")} options={constraintTypes.map((value) => ({ value, label: constraintLabels[value] ?? value }))} /></label>
      <label className={labelClass}>Must be cleared by<input type="date" value={form.due_date} onChange={(event) => set("due_date")(event.target.value)} className={inputClass} /></label>
      <label className={`${labelClass} sm:col-span-2`}><span>What is stopping the work<Req /></span><input required maxLength={1000} value={form.description} onChange={(event) => set("description")(event.target.value)} placeholder="e.g. Rebar inspection before pour" className={inputClass} /></label>
    </div>
  </Dialog>;
}
