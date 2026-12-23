import { useEffect, useState, type FormEvent } from "react";
import { Activity, AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, Circle, CircleDollarSign, ClipboardCheck, ClipboardList, Clock3, Lock, MessageSquareWarning, Package, RefreshCw, ShieldCheck, Unlock, type LucideIcon } from "lucide-react";
import { api, type ProcurementActionItem, type ProcurementStage, type ReadinessSummary } from "../../lib/api";
import { MetricCompact, Notice, Panel, ProgressBar, WorkOrderTable, day, inputClass, labelClass, money, num, primaryButtonClass, remember, secondaryButtonClass, useAction, useLoader } from "./modules/components";
import type { ModulePageProps } from "./modules/types";
import { RoleTour, roleKeyOf } from "./modules/help";

type Tone = "red" | "amber" | "blue";
interface Task { text: (count: number) => string; count: number; show: boolean; tone: Tone; action: string; go: () => void }
const toneClass: Record<Tone, string> = { red: "bg-rose-50 text-rose-700", amber: "bg-amber-50 text-amber-700", blue: "bg-[#e8eef6] text-[#173b63]" };
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

export function Dashboard({ projectLabel, selectedProjectId, orders, summary, can, access, onNavigate, onCommand, onEditOrder, onCreateOrder, onCreateProject, onRefresh }: ModulePageProps) {
  const part = (key: string) => !access || can(key);
  const canPlan = can("schedule_activities.view");
  const showReadiness = canPlan && part("dash_readiness.view");
  const readiness = useLoader(() => selectedProjectId && canPlan ? api.getReadinessSummary(selectedProjectId) : Promise.resolve(null), [selectedProjectId, canPlan], null as ReadinessSummary | null);
  const procurement = useLoader(() => selectedProjectId ? api.getProcurementActions(selectedProjectId) : Promise.resolve(null), [selectedProjectId], null as { today: string; items: ProcurementActionItem[] } | null);
  if (!selectedProjectId) {
    return <div className="grid place-items-center gap-4 rounded-2xl border border-slate-200 bg-white p-10 text-center">
      <h1 className="font-display text-2xl font-extrabold text-[#173b63]">No project yet</h1>
      <p className="max-w-md text-sm text-slate-600">Create your first project to start planning work, writing daily reports and ordering materials.</p>
      <button type="button" onClick={onCreateProject} className={primaryButtonClass}>Create a project</button>
    </div>;
  }

  const completed = orders.filter((order) => order.status === "Complete").length;
  const inProgress = orders.filter((order) => order.status === "In progress").length;
  const blocked = orders.filter((order) => order.status === "Blocked").length;
  const ready = orders.filter((order) => order.status === "Ready").length;
  const completion = orders.length ? completed / orders.length : 0;
  const approvals = summary?.approvals;
  const plan = readiness.data;
  const toPlanning = (state?: string) => { if (state) remember("planning.readiness", state); onNavigate("Planning & Schedule"); };
  const deadlines = procurement.data?.items ?? [];
  const byDeadline = procurement.data !== null && !procurement.error;
  const deadlinesDue = deadlines.filter((item) => !item.snoozed && (item.days_late >= 0 || item.too_late)).length;
  const tasks: Task[] = [
    { text: (n) => `${plural(n, "daily report")} sent back to you — fix and send again`, count: approvals?.rejected_logs ?? 0, show: can("daily_logs.edit"), tone: "red", action: "Fix", go: () => onNavigate("Daily Logs") },
    { text: (n) => `${plural(n, "work order")} blocked — find out why`, count: blocked, show: can("work_orders.view"), tone: "red", action: "Open", go: () => onNavigate("Work Orders") },
    { text: (n) => `${plural(n, "activity", "activities")} due this week cannot start yet`, count: plan?.blocked_this_week.total ?? 0, show: canPlan, tone: "red", action: "See why", go: () => toPlanning() },
    { text: (n) => `${plural(n, "material line")} to order now`, count: summary?.materials_to_order ?? 0, show: !byDeadline && (can("requisitions.create") || can("material_requirements.view")), tone: "red", action: "Order", go: () => { remember("tab.materials", "Requirements"); onNavigate("Materials & Procurement"); } },
    { text: (n) => `${plural(n, "daily report")} waiting for your approval`, count: approvals?.daily_logs ?? 0, show: can("daily_logs.approve"), tone: "amber", action: "Review", go: () => onNavigate("Daily Logs") },
    { text: (n) => `${plural(n, "timesheet")} waiting for your approval`, count: approvals?.timesheets ?? 0, show: can("timesheets.approve"), tone: "amber", action: "Review", go: () => onNavigate("Workforce") },
    { text: (n) => `${plural(n, "material request")} waiting for your approval`, count: approvals?.requisitions ?? 0, show: !byDeadline && can("requisitions.approve"), tone: "amber", action: "Review", go: () => { remember("tab.materials", "Requisitions"); onNavigate("Materials & Procurement"); } },
    { text: (n) => `${plural(n, "purchase order")} waiting for your approval`, count: approvals?.purchase_orders ?? 0, show: !byDeadline && can("purchase_orders.approve"), tone: "amber", action: "Review", go: () => { remember("tab.materials", "Purchase orders"); onNavigate("Materials & Procurement"); } },
    { text: (n) => `${plural(n, "delivery", "deliveries")} waiting to be added to stock`, count: approvals?.goods_receipts ?? 0, show: can("goods_receipts.approve") || can("goods_receipts.edit"), tone: "amber", action: "Open", go: () => { remember("tab.materials", "Goods receipts"); onNavigate("Materials & Procurement"); } },
    { text: (n) => `${plural(n, "activity", "activities")} can start this week`, count: plan?.ready_this_week.total ?? 0, show: canPlan, tone: "blue", action: "View", go: () => toPlanning("Ready to start") }
  ];
  const myTasks = tasks.filter((task) => task.show && task.count > 0);
  const starters: Array<{ label: string; hint: string; icon: LucideIcon; show: boolean; go: () => void }> = [
    { label: "Write today's daily report", hint: "Work done, crew, weather, photos", icon: ClipboardCheck, show: can("daily_logs.create"), go: () => { remember("dailylogs.new", "1"); onNavigate("Daily Logs"); } },
    { label: "New work order", hint: "Give a crew a job to do", icon: ClipboardList, show: can("work_orders.create"), go: onCreateOrder },
    { label: "Request materials", hint: "Ask for materials for the site", icon: Package, show: can("requisitions.create"), go: () => { remember("tab.materials", "Requisitions"); remember("materials.newRequest", "1"); onNavigate("Materials & Procurement"); } },
    { label: "Report a site issue", hint: "A problem or a question", icon: MessageSquareWarning, show: can("site_issues.create"), go: () => { remember("new.site_issues", "1"); onNavigate("Site Coordination"); } },
    { label: "Book an inspection", hint: "Plan or record a check", icon: ShieldCheck, show: can("inspections.create"), go: () => { remember("new.inspections", "1"); onNavigate("Quality & Inspections"); } }
  ].filter((item) => item.show && part("dash_start.view"));
  const cost = summary?.cost;
  const showCost = can("cost_items.view") && part("dash_money.view") && !!cost;
  const spent = cost && cost.budget > 0 ? cost.actual / cost.budget : 0;
  const statusRows = [["Ready", ready, "bg-amber-500"], ["In progress", inProgress, "bg-blue-500"], ["Blocked", blocked, "bg-rose-500"], ["Complete", completed, "bg-emerald-500"]] as const;
  const myOrders = orders.filter((order) => order.status !== "Complete").slice(0, 8);

  const statusPanel = <Panel title="Work order status" icon={CheckCircle2} action="Work orders" onAction={() => onNavigate("Work Orders")} className="h-full">
    <div className="grid gap-4 p-4">
      <div className="flex items-end justify-between gap-3"><div><p className="text-xs font-semibold text-slate-500">Completed</p><strong className="font-display text-2xl font-extrabold text-[#173b63]">{Math.round(completion * 100)}%</strong></div><span className="text-xs text-slate-500">{completed} of {orders.length} work orders</span></div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">{statusRows.map(([label, count, color]) => count > 0 && <span key={label} className={color} style={{ width: `${(count / orders.length) * 100}%` }} title={`${label}: ${count}`} />)}</div>
      <div className="grid grid-cols-2 gap-2">{statusRows.map(([label, count, color]) => <div key={label} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600"><i className={`size-2 rounded-full ${color}`} /><span className="flex-1">{label}</span><strong className="text-slate-900">{num(count)}</strong></div>)}</div>
    </div>
  </Panel>;
  const moneyPanel = showCost && cost && <Panel title="Money" icon={CircleDollarSign} action="Costs & budget" onAction={() => onNavigate("Cost Control")} className="h-full">
    <div className="grid gap-4 p-4">
      <div className="flex items-end justify-between gap-3"><div><p className="text-xs font-semibold text-slate-500">Spent of the budget</p><strong className="font-display text-2xl font-extrabold text-[#173b63]">{Math.round(spent * 100)}%</strong></div>{summary?.stock_value !== undefined && <span className="flex items-center gap-1 text-xs text-slate-500"><Package size={13} />Stock on hand {money(summary.stock_value)}</span>}</div>
      <ProgressBar value={spent} />
      <div className="grid grid-cols-2 gap-2">{([["Budget", cost.budget], ["Ordered, not delivered", cost.committed], ["Spent so far", cost.actual], ["Left to spend", cost.budget - cost.actual - cost.committed]] as const).map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 px-3 py-2"><p className="text-xs text-slate-500">{label}</p><strong className={`text-sm ${value < 0 ? "text-rose-700" : "text-slate-900"}`}>{money(value)}</strong></div>)}</div>
    </div>
  </Panel>;

  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs text-slate-500">{greeting()}{access?.role_name ? ` · ${access.role_name}` : ""}</p>
        <h1 className="font-display text-2xl font-extrabold text-[#173b63]">My work today</h1>
        <p className="text-sm text-slate-600">{projectLabel}</p>
      </div>
      <button type="button" onClick={() => { onRefresh(); void readiness.reload(); }} className={secondaryButtonClass}><RefreshCw size={15} />Refresh</button>
    </div>

    {part("dash_numbers.view") && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCompact label={`Open work orders (of ${orders.length})`} value={`${orders.length - completed}`} icon={ClipboardList} onClick={() => onNavigate("Work Orders")} />
      <MetricCompact label="In progress" value={`${inProgress}`} icon={Activity} tone="green" onClick={() => onNavigate("Work Orders")} />
      <MetricCompact label="Blocked" value={`${blocked}`} icon={AlertTriangle} tone={blocked ? "red" : undefined} onClick={() => onNavigate("Work Orders")} />
      <MetricCompact label="Waiting for you" value={`${myTasks.filter((task) => task.tone !== "blue").reduce((total, task) => total + task.count, 0) + deadlinesDue}`} icon={Clock3} tone={myTasks.some((task) => task.tone === "red") || deadlinesDue > 0 ? "red" : undefined} />
    </div>}

    {(part("dash_needs.view") || starters.length > 0) && <div className={`grid gap-4 ${starters.length > 0 && part("dash_needs.view") ? "lg:grid-cols-3" : ""}`}>
      {part("dash_needs.view") && <Panel title="Needs you" icon={Clock3} className={`h-full ${starters.length > 0 ? "lg:col-span-2" : ""}`}>
        {myTasks.length === 0 && deadlines.length === 0
          ? <p className="flex items-center gap-2 p-4 text-sm text-emerald-700"><CheckCircle2 size={18} />You are all caught up. Nothing needs you right now.</p>
          : <>
            {deadlines.length > 0 && <MaterialDeadlines projectId={selectedProjectId} today={procurement.data?.today ?? ""} items={deadlines} onChanged={() => void procurement.reload()} onNavigate={onNavigate} />}
            {myTasks.length > 0 && <ul className={`divide-y divide-slate-100 ${deadlines.length > 0 ? "border-t border-slate-200" : ""}`}>{myTasks.map((task) => <li key={task.action + task.text(task.count)} className="flex flex-wrap items-center gap-3 px-4 py-2.5 sm:flex-nowrap">
              <span className={`grid size-9 shrink-0 place-items-center rounded-lg text-sm font-extrabold tabular-nums ${toneClass[task.tone]}`}>{task.count > 99 ? "99+" : task.count}</span>
              <span className="min-w-0 flex-1 text-sm text-slate-800">{task.text(task.count)}</span>
              <button type="button" onClick={task.go} className={`${task.tone === "blue" ? secondaryButtonClass : primaryButtonClass} min-h-9! w-full justify-center sm:w-auto`}>{task.action}<ArrowRight size={14} /></button>
            </li>)}</ul>}
          </>}
      </Panel>}

      {starters.length > 0 && <Panel title="Start something" icon={ArrowRight} className="h-full">
        <ul className="divide-y divide-slate-100">{starters.map(({ label, hint, icon: Icon, go }) => <li key={label}><button type="button" onClick={go} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-slate-50">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#e8eef6] text-[#173b63]"><Icon size={16} /></span>
          <span className="min-w-0 flex-1"><strong className="block text-sm font-semibold text-slate-900">{label}</strong><small className="block truncate text-xs text-slate-500">{hint}</small></span>
          <ArrowRight size={14} className="shrink-0 text-slate-400" />
        </button></li>)}</ul>
      </Panel>}
    </div>}

    {part("dash_tour.view") && <Welcome roleKey={roleKeyOf(access, can)} roleName={access?.role_name} onNavigate={onNavigate} />}
    {part("dash_setup.view") && <SetupChecklist projectId={selectedProjectId} can={can} onNavigate={onNavigate} />}

    {showReadiness && <ReadinessPanel data={readiness.data} loading={readiness.loading} error={readiness.error} showMaterials={can("material_requirements.view")}
      onPlanning={toPlanning}
      onMaterials={() => { remember("tab.materials", "Requirements"); onNavigate("Materials & Procurement"); }} />}
    {procurement.error && <p className="text-sm text-red-700">Material deadlines could not load: {procurement.error}</p>}

    {(part("dash_status.view") || moneyPanel) && <div className={`grid gap-4 ${moneyPanel && part("dash_status.view") ? "lg:grid-cols-2" : ""}`}>{part("dash_status.view") && statusPanel}{moneyPanel}</div>}

    {part("dash_orders.view") && <Panel title="Open work orders" icon={Clock3} action={can("work_orders.create") ? "Create work order" : undefined} onAction={onCreateOrder} primaryAction>
      <WorkOrderTable orders={myOrders} can={can} onCommand={onCommand} onOpen={(order) => { remember("workorders.view", order.code); onNavigate("Work Orders"); }} />
      {orders.length > myOrders.length && <div className="border-t border-slate-100 p-2 text-right"><button type="button" onClick={() => onNavigate("Work Orders")} className={secondaryButtonClass}>All work orders<ArrowRight size={14} /></button></div>}
    </Panel>}
  </div>;
}

const stageTab: Record<ProcurementStage, string> = {
  raise: "Requirements", reorder: "Requirements", approve_request: "Requisitions", create_po: "Requisitions",
  approve_po: "Purchase orders", confirm_delivery: "Purchase orders", delivery_overdue: "Purchase orders"
};
const deadlineText = (item: ProcurementActionItem) => item.too_late ? "Too late to arrive in time — tell the project manager today"
  : item.days_late > 0 ? `${plural(item.days_late, "day")} late` : item.days_late === 0 ? "Due today" : `Due ${day(item.due_on)}`;
const deadlineTone = (item: ProcurementActionItem): Tone => item.snoozed ? "blue" : item.too_late || item.days_late > 0 ? "red" : item.days_late === 0 ? "amber" : "blue";
const tomorrow = (today: string) => new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function MaterialDeadlines({ projectId, today, items, onChanged, onNavigate }: { projectId: string; today: string; items: ProcurementActionItem[]; onChanged: () => void; onNavigate: ModulePageProps["onNavigate"] }) {
  const [showAll, setShowAll] = useState(false);
  const [snoozing, setSnoozing] = useState<ProcurementActionItem | null>(null);
  const [until, setUntil] = useState("");
  const [note, setNote] = useState("");
  const action = useAction();
  const shown = showAll ? items : items.slice(0, 6);
  const open = (item: ProcurementActionItem) => { remember("tab.materials", stageTab[item.stage]); onNavigate("Materials & Procurement"); };
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!snoozing) return;
    if (await action.run(() => api.snoozeProcurementAction(projectId, { key: snoozing.key, until: until || null, note }), "Noted. We will remind you again then.") !== undefined) { setSnoozing(null); onChanged(); }
  }
  return <div>
    <p className="flex items-center gap-2 border-b border-slate-100 px-4 pt-3 pb-2 text-xs font-semibold uppercase tracking-wide text-slate-500"><Package size={14} />Material deadlines</p>
    <Notice error={action.error} notice={action.notice} onClose={action.clear} />
    <ul className="divide-y divide-slate-100">{shown.map((item) => <li key={item.key} className="grid gap-2 px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
        <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${toneClass[deadlineTone(item)]}`}>{item.too_late || item.days_late > 0 ? <AlertTriangle size={16} /> : <CalendarClock size={16} />}</span>
        <span className="min-w-0 flex-1 text-sm">
          <strong className="block text-slate-900">{item.label}{item.escalated && <span className="ml-2 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">Escalated to you</span>}</strong>
          <span className="block text-slate-700">{item.what}</span>
          <small className="block text-xs text-slate-600">
            <span className={item.too_late || item.days_late > 0 ? "font-semibold text-rose-700" : ""}>{deadlineText(item)}</span>
            {item.document ? ` · ${item.document}` : ""}
            {item.escalated && item.owner_names.length ? ` · owner ${item.owner_names.join(", ")}` : ""}
            {item.snoozed && item.snoozed_until ? ` · you will be reminded ${day(item.snoozed_until)}${item.note ? ` — "${item.note}"` : ""}` : ""}
          </small>
        </span>
        <span className="flex w-full gap-2 sm:w-auto">
          {item.mine && !item.too_late && <button type="button" onClick={() => { setSnoozing(item); setUntil(""); setNote(item.note); action.clear(); }} className={`${secondaryButtonClass} min-h-9! flex-1 justify-center sm:flex-none`}>Remind me later</button>}
          <button type="button" onClick={() => open(item)} className={`${deadlineTone(item) === "blue" ? secondaryButtonClass : primaryButtonClass} min-h-9! flex-1 justify-center sm:flex-none`}>Open<ArrowRight size={14} /></button>
        </span>
      </div>
      {snoozing?.key === item.key && <form onSubmit={save} className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[auto_1fr_auto] sm:items-end">
        <label className={labelClass}>Remind me on<input type="date" required min={tomorrow(today)} max={item.snooze_limit} value={until} onChange={(event) => setUntil(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>What you are doing<input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Waiting for the supplier's price" className={inputClass} /></label>
        <span className="flex gap-2"><button type="submit" disabled={action.busy} className={`${primaryButtonClass} min-h-10!`}>Save</button><button type="button" onClick={() => setSnoozing(null)} className={`${secondaryButtonClass} min-h-10!`}>Cancel</button></span>
        <p className="text-xs text-slate-600 sm:col-span-3">You can put this off until {day(item.snooze_limit)} at the latest. {item.days_late >= 0 ? "It is already due, so the project manager is still told if it stays late." : "After the deadline, the project manager is told if it is still not done."}</p>
      </form>}
    </li>)}</ul>
    {items.length > 6 && <div className="px-4 pb-2"><button type="button" onClick={() => setShowAll(!showAll)} className="text-sm font-semibold text-blue-700 hover:underline">{showAll ? "Show fewer" : `Show all ${items.length}`}</button></div>}
  </div>;
}

function Welcome({ roleKey, roleName, onNavigate }: { roleKey: string; roleName?: string | null; onNavigate: ModulePageProps["onNavigate"] }) {
  const key = `cems.welcomeSeen.${roleKey}`;
  const [hidden, setHidden] = useState(() => localStorage.getItem(key) === "1");
  if (hidden) return null;
  return <RoleTour roleKey={roleKey} roleName={roleName} onNavigate={onNavigate} onClose={() => { localStorage.setItem(key, "1"); setHidden(true); }} />;
}

interface SetupCounts { lists: number | null; locations: number | null; wbs: number | null; activities: number | null; budget: number | null; rates: number | null; assigned: number | null; team: number | null }

async function countOf(show: boolean, load: () => Promise<unknown[]>) {
  if (!show) return null;
  try { return (await load()).length; } catch { return null; }
}

function SetupChecklist({ projectId, can, onNavigate }: { projectId: string; can: ModulePageProps["can"]; onNavigate: ModulePageProps["onNavigate"] }) {
  const hiddenKey = `cems.setupHidden.${projectId}`;
  const [hidden, setHidden] = useState(() => localStorage.getItem(hiddenKey) === "1");
  const counts = useLoader(async (): Promise<SetupCounts> => {
    const [workers, codes, locations, wbs, activities, budget, rates, assigned, team] = await Promise.all([
      countOf(can("company_resources.create"), () => api.listCompanyResources("workers")),
      countOf(can("company_resources.create"), () => api.listCompanyResources("cost-codes")),
      countOf(can("locations.create"), () => api.listLocations(projectId)),
      countOf(can("wbs_nodes.create"), () => api.listWbs(projectId)),
      countOf(can("schedule_activities.create"), () => api.listActivities(projectId)),
      countOf(can("cost_items.edit") && can("cost_budget.view"), () => api.listBudgetLines(projectId)),
      countOf(can("labour_rates.create"), () => api.listLabourRates()),
      countOf(can("project_assignments.create"), () => api.listAssignments(projectId)),
      countOf(can("project_assignments.create") || can("wbs_nodes.create"), () => api.listProjectMemberships(projectId))
    ]);
    return { lists: workers === null || codes === null ? null : Math.min(workers, codes), locations, wbs, activities, budget, rates, assigned, team: team === null ? null : team - 1 };
  }, [projectId], null as SetupCounts | null);
  useEffect(() => { setHidden(localStorage.getItem(hiddenKey) === "1"); }, [hiddenKey]);
  const data = counts.data;
  if (hidden || !data) return null;
  const open = (module: Parameters<typeof onNavigate>[0], key?: string, value?: string) => { if (key && value) remember(key, value); onNavigate(module); };
  const steps = [
    { label: "Fill in your company lists", hint: "Workers, materials, units and cost codes — paste them from Excel", count: data.lists, go: () => open("Company & Project Setup", "tab.setup", "All lists") },
    { label: "Mark out the places on site", hint: "Blocks, floors and zones", count: data.locations, go: () => open("WBS & Work Packages", "tab.wbs", "Locations") },
    { label: "Split the job into work packages", hint: "Start from a ready-made list in one click", count: data.wbs, go: () => open("WBS & Work Packages") },
    { label: "Plan the activities", hint: "What gets done when — or paste them from Excel", count: data.activities, go: () => open("Planning & Schedule") },
    { label: "Enter the budget", hint: "One line per cost code", count: data.budget, go: () => open("Cost Control", "tab.cost", "Budget") },
    { label: "Set labour rates", hint: "So approved hours get a cost", count: data.rates, go: () => open("Cost Control", "tab.cost", "Rates") },
    { label: "Put workers and machines on this project", hint: "So only they show on this project's forms", count: data.assigned, go: () => open("Company & Project Setup", "tab.setup", "On this project") },
    { label: "Give your team logins", hint: "Who can log in, and their job on this project", count: data.team, go: () => open("Settings", "tab.settings", "Project team") }
  ].filter((step) => step.count !== null);
  const doneCount = steps.filter((step) => (step.count ?? 0) > 0).length;
  if (steps.length === 0 || doneCount === steps.length) return null;
  const next = steps.find((step) => !step.count);
  return <section aria-label="Get this project ready" className="rounded-xl border border-blue-100 bg-white p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-base font-bold text-slate-900">Get this project ready</h2>
        <p className="text-sm text-slate-600">{doneCount} of {steps.length} done. Do them in any order.</p>
      </div>
      <button type="button" onClick={() => { localStorage.setItem(hiddenKey, "1"); setHidden(true); }} className="min-h-8 rounded-lg px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100">Hide this list</button>
    </div>
    <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-emerald-600" style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
    <ol className="mt-3 grid gap-2 sm:grid-cols-2">{steps.map((step) => {
      const done = (step.count ?? 0) > 0;
      return <li key={step.label}><button type="button" onClick={step.go} className={`flex min-h-12 w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition ${done ? "border-slate-200 bg-slate-50" : step === next ? "border-[#173b63] bg-[#e8eef6] hover:shadow-sm" : "border-slate-200 bg-white hover:border-[#173b63]/40"}`}>
        {done ? <CheckCircle2 size={18} className="shrink-0 text-emerald-600" /> : <Circle size={18} className="shrink-0 text-slate-400" />}
        <span className="min-w-0 flex-1"><strong className={`block text-sm ${done ? "text-slate-600" : "text-slate-900"}`}>{step.label}</strong><small className="block text-xs text-slate-600">{done ? "Done" : step.hint}</small></span>
        {!done && <ArrowRight size={15} className="shrink-0 text-[#173b63]" />}
      </button></li>;
    })}</ol>
  </section>;
}

function ReadinessPanel({ data, loading, error, showMaterials, onPlanning, onMaterials }: {
  data: ReadinessSummary | null;
  loading: boolean;
  error: string | null;
  showMaterials: boolean;
  onPlanning: (state?: string) => void;
  onMaterials: () => void;
}) {
  if (!data) return <Panel title="Work readiness — next 7 days" icon={CalendarClock}><p className="p-4 text-sm text-slate-500">{error ?? (loading ? "Loading…" : "No data.")}</p></Panel>;
  const material = data.materials;
  const label = (item: { code: string; title: string; wbs_code: string | null }) => <><strong className="text-blue-700">{item.code}</strong> {item.title}{item.wbs_code && <small className="ml-1 text-slate-500">{item.wbs_code}</small>}</>;
  const head = (title: string, count: number, Icon: LucideIcon, tone: string, go: () => void) => <button type="button" onClick={go} className="flex w-full items-center gap-2.5 border-b border-slate-100 px-4 py-2.5 text-left hover:bg-slate-50"><span className={`grid size-7 place-items-center rounded-lg ${tone}`}><Icon size={15} /></span><span className="flex-1 text-sm font-semibold text-slate-800">{title}</span><strong className="font-display text-lg text-slate-900">{num(count)}</strong></button>;
  const more = (total: number, shown: number, state?: string) => total > shown && <li><button type="button" onClick={() => onPlanning(state)} className="px-4 py-2 text-sm font-semibold text-blue-700 hover:underline">+{total - shown} more in Schedule</button></li>;
  return <Panel title="What can start in the next 7 days" icon={CalendarClock} action="Open Schedule" onAction={() => onPlanning()}>
    <div className="grid divide-y divide-slate-100 md:grid-cols-3 md:divide-x md:divide-y-0">
      <section>
        {head("Can start this week", data.ready_this_week.total, CheckCircle2, "text-emerald-700 bg-emerald-50", () => onPlanning("Ready to start"))}
        {data.ready_this_week.items.length === 0 ? <p className="px-4 py-3 text-xs text-slate-500">Nothing ready to start in the next 7 days.</p>
          : <ul className="divide-y divide-slate-50">{data.ready_this_week.items.map((item) => <li key={item.id} className="flex items-start justify-between gap-2 px-4 py-2 text-sm">
            <span className="min-w-0">{label(item)}</span><span className={`shrink-0 text-xs ${item.start < data.today ? "font-bold text-rose-600" : "text-slate-500"}`}>{item.start < data.today ? `was due ${day(item.start)}` : day(item.start)}</span>
          </li>)}{more(data.ready_this_week.total, data.ready_this_week.items.length, "Ready to start")}</ul>}
      </section>
      <section>
        {head("Due to start but blocked", data.blocked_this_week.total, Lock, data.blocked_this_week.total ? "text-rose-700 bg-rose-50" : "text-slate-600 bg-slate-100", () => onPlanning())}
        {data.blocked_this_week.items.length === 0 ? <p className="flex items-center gap-1 px-4 py-3 text-xs text-emerald-700"><CheckCircle2 size={14} />Nothing due this week is blocked.</p>
          : <ul className="divide-y divide-slate-50">{data.blocked_this_week.items.map((item) => <li key={item.id} className="grid gap-0.5 px-4 py-2 text-sm">
            <span className="flex items-start justify-between gap-2"><span className="min-w-0">{label(item)}</span><span className="shrink-0 text-xs text-slate-500">{day(item.start)}</span></span>
            {item.reason && <small className="flex items-start gap-1 text-xs text-amber-800"><Lock size={11} className="mt-0.5 shrink-0" />{item.reason}{item.ready_from && ` · can start from ${day(item.ready_from)}`}</small>}
          </li>)}{more(data.blocked_this_week.total, data.blocked_this_week.items.length)}</ul>}
      </section>
      <section>
        {head("Unblocked in the last 7 days", data.recently_unblocked.total, Unlock, "text-[#173b63] bg-[#e8eef6]", () => onPlanning("Ready to start"))}
        {data.recently_unblocked.items.length === 0 ? <p className="px-4 py-3 text-xs text-slate-500">Nothing was unblocked in the last 7 days.</p>
          : <ul className="divide-y divide-slate-50">{data.recently_unblocked.items.map((item) => <li key={item.id} className="grid gap-0.5 px-4 py-2 text-sm">
            <span className="min-w-0">{label(item)}</span>
            <small className="flex items-start gap-1 text-xs text-slate-500"><Unlock size={11} className="mt-0.5 shrink-0 text-blue-600" />{item.because} · {day(item.on)}</small>
          </li>)}{more(data.recently_unblocked.total, data.recently_unblocked.items.length, "Ready to start")}</ul>}
      </section>
    </div>
    {showMaterials && (material.order_now || material.to_order) > 0 && <button type="button" onClick={onMaterials} className={`flex w-full items-center gap-2 border-t border-slate-100 px-4 py-2.5 text-left text-sm font-semibold hover:bg-slate-50 ${material.order_now || material.delivery_late ? "text-rose-700" : "text-amber-700"}`}><Package size={15} />{num(material.order_now || material.to_order)} material line{(material.order_now || material.to_order) === 1 ? "" : "s"} to order {material.order_now ? "now" : "soon"} for this work<ArrowRight size={14} className="ml-auto" /></button>}
  </Panel>;
}
