import { Activity, AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, CircleDollarSign, ClipboardList, Clock3, Inbox, Lock, Package, RefreshCw, Unlock } from "lucide-react";
import { api, type ReadinessSummary } from "../../lib/api";
import { CostRow, MetricCompact, Panel, ProgressBar, WorkOrderTable, day, money, num, remember, secondaryButtonClass, useLoader } from "./modules/components";
import type { ModuleName, ModulePageProps } from "./modules/types";

export function Dashboard({ projectLabel, selectedProjectId, orders, summary, can, access, onNavigate, onCommand, onEditOrder, onCreateOrder, onCreateProject, onRefresh }: ModulePageProps) {
  const showReadiness = can("schedule_activities.view");
  const readiness = useLoader(() => selectedProjectId && showReadiness ? api.getReadinessSummary(selectedProjectId) : Promise.resolve(null), [selectedProjectId, showReadiness], null as ReadinessSummary | null);
  if (!selectedProjectId) {
    return <div className="grid place-items-center gap-3 rounded-md border border-slate-200 bg-white p-10 text-center">
      <h1 className="font-display text-xl font-extrabold text-[#173b63]">No project yet</h1>
            <button type="button" onClick={onCreateProject} className={secondaryButtonClass}>Create a project</button>
    </div>;
  }

  const completed = orders.filter((order) => order.status === "Complete").length;
  const inProgress = orders.filter((order) => order.status === "In progress").length;
  const blocked = orders.filter((order) => order.status === "Blocked").length;
  const ready = orders.filter((order) => order.status === "Ready").length;
  const completion = orders.length ? completed / orders.length : 0;
  const approvals = summary?.approvals;
  const inbox: Array<{ label: string; count: number; module: ModuleName; show: boolean; tone: "amber" | "red"; before?: () => void }> = [
    { label: "Daily logs waiting for approval", count: approvals?.daily_logs ?? 0, module: "Daily Logs", show: can("daily_logs.approve"), tone: "amber" },
    { label: "Daily logs sent back — fix and resubmit", count: approvals?.rejected_logs ?? 0, module: "Daily Logs", show: can("daily_logs.edit"), tone: "red" },
    { label: "Timesheets waiting for approval", count: approvals?.timesheets ?? 0, module: "Workforce", show: can("timesheets.approve"), tone: "amber" },
    { label: "Requisitions waiting for approval", count: approvals?.requisitions ?? 0, module: "Materials & Procurement", show: can("requisitions.approve"), tone: "amber" },
    { label: "Purchase orders waiting for approval", count: approvals?.purchase_orders ?? 0, module: "Materials & Procurement", show: can("purchase_orders.approve"), tone: "amber" },
    { label: "Goods receipts to post", count: approvals?.goods_receipts ?? 0, module: "Materials & Procurement", show: can("goods_receipts.approve") || can("goods_receipts.edit"), tone: "amber" },
    { label: "Material lines to order (order plan)", count: summary?.materials_to_order ?? 0, module: "Materials & Procurement", show: can("requisitions.create") || can("material_requirements.view"), tone: "red", before: () => remember("tab.materials", "Requirements") }
  ];
  const myInbox = inbox.filter((item) => item.show && item.count > 0);
  const cost = summary?.cost;
  const showCost = can("cost_items.view") && !!cost;
  const spent = cost && cost.budget > 0 ? cost.actual / cost.budget : 0;
  const statusRows = [["Ready", ready, "bg-amber-500"], ["In progress", inProgress, "bg-blue-500"], ["Blocked", blocked, "bg-rose-500"], ["Complete", completed, "bg-emerald-500"]] as const;
  const myOrders = orders.filter((order) => order.status !== "Complete").slice(0, 8);

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="font-display text-xl font-extrabold text-[#173b63] sm:text-2xl">{projectLabel}</h1><p className="text-xs text-slate-500">{access?.role_name ? `You are working as ${access.role_name}.` : "Project overview."}</p></div>
      <button type="button" onClick={() => { onRefresh(); void readiness.reload(); }} className={secondaryButtonClass}><RefreshCw size={14} />Refresh</button>
    </div>

    <div className="grid gap-2 sm:grid-cols-4">
      <MetricCompact label={`Open work orders (of ${orders.length})`} value={`${orders.length - completed}`} icon={ClipboardList} onClick={() => onNavigate("Work Orders")} />
      <MetricCompact label="In progress" value={`${inProgress}`} icon={Activity} tone="green" onClick={() => onNavigate("Work Orders")} />
      <MetricCompact label="Blocked" value={`${blocked}`} icon={AlertTriangle} tone={blocked ? "red" : undefined} onClick={() => onNavigate("Work Orders")} />
      <MetricCompact label="Waiting on you" value={`${myInbox.reduce((total, item) => total + item.count, 0)}`} icon={Inbox} tone={myInbox.length ? "amber" : undefined} />
    </div>

    {showReadiness && <ReadinessPanel data={readiness.data} loading={readiness.loading} error={readiness.error} showMaterials={can("material_requirements.view")}
      onPlanning={(state) => { if (state) remember("planning.readiness", state); onNavigate("Planning & Schedule"); }}
      onMaterials={() => { remember("tab.materials", "Requirements"); onNavigate("Materials & Procurement"); }} />}

    <div className={`grid gap-3 ${showCost ? "lg:grid-cols-2 xl:grid-cols-3" : "xl:grid-cols-[minmax(0,1fr)_minmax(300px,.8fr)]"}`}>
      <Panel title="Your inbox" icon={Inbox}>
        {myInbox.length === 0
          ? <p className="flex items-center gap-2 p-5 text-sm text-emerald-700"><CheckCircle2 size={17} />Nothing is waiting for you.</p>
          : <ul className="divide-y divide-slate-100">{myInbox.map((item) => <li key={item.label}><button type="button" onClick={() => { item.before?.(); onNavigate(item.module); }} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50">
            <span className={`grid min-w-8 place-items-center rounded px-2 py-1 text-sm font-extrabold ${item.tone === "red" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>{item.count}</span>
            <span className="flex-1 text-sm text-slate-700">{item.label}</span><ArrowRight size={15} className="text-slate-400" />
          </button></li>)}</ul>}
      </Panel>

      <Panel title="Work order status" icon={CheckCircle2} action="Work orders" onAction={() => onNavigate("Work Orders")}>
        <div className="p-4">
          <div className="mb-3 flex items-end justify-between gap-3"><div><p className="text-xs font-semibold text-slate-500">Completed</p><strong className="font-display text-3xl font-extrabold text-[#173b63]">{Math.round(completion * 100)}%</strong></div><span className="text-xs text-slate-500">{completed} of {orders.length}</span></div>
          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">{statusRows.map(([label, count, color]) => count > 0 && <span key={label} className={color} style={{ width: `${(count / orders.length) * 100}%` }} title={`${label}: ${count}`} />)}</div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">{statusRows.map(([label, count, color]) => <div key={label} className="flex items-center gap-2 text-xs text-slate-600"><i className={`size-2 rounded-full ${color}`} /><span className="flex-1">{label}</span><strong className="text-slate-800">{num(count)}</strong></div>)}</div>
        </div>
      </Panel>

      {showCost && cost && <Panel title="Cost snapshot" icon={CircleDollarSign} action="Cost control" onAction={() => onNavigate("Cost Control")}>
        <div className="p-4">
          <CostRow label="Budget" value={money(cost.budget)} />
          <CostRow label="Committed (POs and subcontracts not yet received)" value={money(cost.committed)} />
          <CostRow label="Actual cost posted" value={money(cost.actual)} />
          <CostRow label="Remaining budget" value={money(cost.budget - cost.actual - cost.committed)} strong />
          <div className="mt-3"><ProgressBar value={spent} /><small className="text-[10px] text-slate-500">Share of budget spent</small></div>
          {summary?.stock_value !== undefined && <p className="mt-2 flex items-center gap-1 text-xs text-slate-500"><Package size={13} />Stock on hand: {money(summary.stock_value)}</p>}
        </div>
      </Panel>}
    </div>

    <Panel title="Open work orders" icon={Clock3} action={can("work_orders.create") ? "Create work order" : undefined} onAction={onCreateOrder} primaryAction>
      <WorkOrderTable orders={myOrders} can={can} onCommand={onCommand} onEdit={onEditOrder} />
      {orders.length > myOrders.length && <div className="border-t border-slate-100 p-2 text-right"><button type="button" onClick={() => onNavigate("Work Orders")} className={secondaryButtonClass}>All work orders<ArrowRight size={14} /></button></div>}
    </Panel>
  </div>;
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
  const label = (item: { code: string; title: string; wbs_code: string | null }) => <><strong className="text-blue-700">{item.code}</strong> {item.title}{item.wbs_code && <small className="ml-1 text-slate-400">{item.wbs_code}</small>}</>;
  const more = (total: number, shown: number, state?: string) => total > shown && <li><button type="button" onClick={() => onPlanning(state)} className="px-4 py-2 text-xs font-bold text-blue-700 hover:underline">+{total - shown} more in Planning & Schedule</button></li>;
  return <Panel title="Work readiness — next 7 days" icon={CalendarClock} action="Planning & Schedule" onAction={() => onPlanning()}>
    <div className={`grid gap-2 border-b border-slate-100 p-3 ${showMaterials ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
      <MetricCompact label="Can start this week" value={num(data.ready_this_week.total)} icon={CheckCircle2} tone="green" onClick={() => onPlanning("Ready to start")} />
      <MetricCompact label="Due to start but blocked" value={num(data.blocked_this_week.total)} icon={Lock} tone={data.blocked_this_week.total ? "red" : undefined} onClick={() => onPlanning()} />
      <MetricCompact label="Unblocked in the last 7 days" value={num(data.recently_unblocked.total)} icon={Unlock} onClick={() => onPlanning("Ready to start")} />
      {showMaterials && <MetricCompact label={material.order_now ? "Materials to order now" : "Materials to order soon"} value={num(material.order_now || material.to_order)} icon={Package} tone={material.order_now || material.delivery_late ? "red" : material.to_order ? "amber" : undefined} onClick={onMaterials} />}
    </div>
    <div className="grid divide-y divide-slate-100 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
      <section>
        <h3 className="px-4 pt-3 text-[10px] font-bold uppercase tracking-wider text-emerald-700">Can start this week</h3>
        {data.ready_this_week.items.length === 0 ? <p className="px-4 py-3 text-xs text-slate-500">Nothing ready to start in the next 7 days.</p>
          : <ul className="divide-y divide-slate-50">{data.ready_this_week.items.map((item) => <li key={item.id} className="flex items-start justify-between gap-2 px-4 py-2 text-sm">
            <span className="min-w-0">{label(item)}</span><span className={`shrink-0 text-xs ${item.start < data.today ? "font-bold text-rose-600" : "text-slate-500"}`}>{item.start < data.today ? `was due ${day(item.start)}` : day(item.start)}</span>
          </li>)}{more(data.ready_this_week.total, data.ready_this_week.items.length, "Ready to start")}</ul>}
      </section>
      <section>
        <h3 className="px-4 pt-3 text-[10px] font-bold uppercase tracking-wider text-amber-700">Due to start but blocked</h3>
        {data.blocked_this_week.items.length === 0 ? <p className="flex items-center gap-1 px-4 py-3 text-xs text-emerald-700"><CheckCircle2 size={14} />Nothing due this week is blocked.</p>
          : <ul className="divide-y divide-slate-50">{data.blocked_this_week.items.map((item) => <li key={item.id} className="grid gap-0.5 px-4 py-2 text-sm">
            <span className="flex items-start justify-between gap-2"><span className="min-w-0">{label(item)}</span><span className="shrink-0 text-xs text-slate-500">{day(item.start)}</span></span>
            {item.reason && <small className="flex items-start gap-1 text-[11px] text-amber-800"><Lock size={11} className="mt-0.5 shrink-0" />{item.reason}{item.ready_from && ` · can start from ${day(item.ready_from)}`}</small>}
          </li>)}{more(data.blocked_this_week.total, data.blocked_this_week.items.length)}</ul>}
      </section>
      <section>
        <h3 className="px-4 pt-3 text-[10px] font-bold uppercase tracking-wider text-blue-700">Recently unblocked</h3>
        {data.recently_unblocked.items.length === 0 ? <p className="px-4 py-3 text-xs text-slate-500">Nothing was unblocked in the last 7 days.</p>
          : <ul className="divide-y divide-slate-50">{data.recently_unblocked.items.map((item) => <li key={item.id} className="grid gap-0.5 px-4 py-2 text-sm">
            <span className="min-w-0">{label(item)}</span>
            <small className="flex items-start gap-1 text-[11px] text-slate-500"><Unlock size={11} className="mt-0.5 shrink-0 text-blue-600" />{item.because} · {day(item.on)}</small>
          </li>)}{more(data.recently_unblocked.total, data.recently_unblocked.items.length, "Ready to start")}</ul>}
      </section>
    </div>
  </Panel>;
}
