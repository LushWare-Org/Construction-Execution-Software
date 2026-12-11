import { Activity, AlertTriangle, ArrowRight, CheckCircle2, ClipboardList, Clock3, Search } from "lucide-react";
import { DataTable, MetricCard, Panel, WorkOrderTable, secondaryButtonClass } from "./modules/components";
import type { ModuleName, OrderStatus, WorkOrder } from "./modules/types";
import type { ProjectSummary } from "../../lib/api";

function formatUpdatedAt(value?: string) {
  if (!value) return "Not available";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function Dashboard({ projectLabel, orders, summary, onStatus, onNavigate, onCreateOrder, onSearch, search, onRefresh }: { projectLabel: string; orders: WorkOrder[]; summary: ProjectSummary | null; onStatus: (code: string, status: OrderStatus) => void; onNavigate: (module: ModuleName) => void; onCreateOrder: () => void; onSearch: (value: string) => void; search: string; onRefresh: () => void }) {
  const completed = orders.filter((order) => order.status === "Complete").length;
  const inProgress = orders.filter((order) => order.status === "In progress").length;
  const blocked = orders.filter((order) => order.status === "Blocked").length;
  const ready = orders.filter((order) => order.status === "Ready").length;
  const open = orders.length - completed;
  const completion = orders.length ? Math.round((completed / orders.length) * 100) : 0;
  const recentOrders = [...orders].sort((left, right) => (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "")).slice(0, 5);
  const filteredOrders = orders.filter((order) => `${order.code} ${order.activity} ${order.location} ${order.crew}`.toLowerCase().includes(search.toLowerCase()));
  const statusRows = [
    ["Ready", ready, "bg-amber-500"],
    ["In progress", inProgress, "bg-blue-500"],
    ["Blocked", blocked, "bg-rose-500"],
    ["Complete", completed, "bg-emerald-500"]
  ] as const;

  return <>
    <div className="mb-3 flex items-center justify-between gap-3"><h1 className="font-display text-xl font-extrabold text-[#173b63] sm:text-2xl">{projectLabel}</h1><button onClick={onRefresh} aria-label="Refresh project data" className="grid size-8 place-items-center rounded text-slate-600 hover:bg-white"><Activity size={15} /></button></div>
    <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      <MetricCard label="Work orders" value={`${orders.length}`} detail="Current project" icon={ClipboardList} color="blue" trend="Live" />
      <MetricCard label="Open" value={`${open}`} detail="Not completed" icon={Clock3} color="blue" trend="Live" />
      <MetricCard label="In progress" value={`${inProgress}`} detail="Active execution" icon={Activity} color="green" trend="Live" />
      <MetricCard label="Blocked" value={`${blocked}`} detail="Requires attention" icon={AlertTriangle} color="red" trend="Live" />
      <MetricCard label="Logs waiting" value={`${summary?.daily_logs?.Submitted ?? 0}`} detail="Daily log approvals" icon={Clock3} color="blue" trend="Today" />
      <MetricCard label="Open constraints" value={`${summary?.open_constraints ?? 0}`} detail="Blocked by constraints" icon={AlertTriangle} color="red" trend="Live" />
    </div>
    <div className="mb-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(280px,.8fr)]">
      <Panel title="Work Order Status" icon={CheckCircle2}>
        <div className="p-4">
          <div className="mb-3 flex items-end justify-between gap-3"><div><p className="text-xs font-semibold text-slate-500">Completion</p><strong className="font-display text-3xl font-extrabold text-[#173b63]">{completion}%</strong></div><span className="text-xs text-slate-500">{completed} of {orders.length} complete</span></div>
          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100" aria-label={`${completion}% of work orders complete`}>{statusRows.map(([label, count, color]) => count > 0 && <span key={label} className={color} style={{ width: `${(count / orders.length) * 100}%` }} title={`${label}: ${count}`} />)}</div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">{statusRows.map(([label, count, color]) => <div key={label} className="flex items-center gap-2 text-xs text-slate-600"><i className={`size-2 rounded-full ${color}`} /><span className="flex-1">{label}</span><strong className="text-slate-800">{count}</strong></div>)}</div>
        </div>
      </Panel>
      <Panel title="Recent Activity" icon={Activity} action="View all" onAction={() => onNavigate("Work Orders")}>
        <DataTable columns={["Work order", "Status", "Updated"]} rows={recentOrders.map((order) => [order.code, order.status, formatUpdatedAt(order.updatedAt)])} empty="No work-order activity yet." />
      </Panel>
    </div>
    <Panel title="Work Orders" icon={ClipboardList} action="Create work order" onAction={onCreateOrder} primaryAction>
      <div className="flex flex-wrap items-center justify-between gap-2 p-3"><label className="flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded border border-slate-200 px-3 text-slate-400 sm:max-w-sm"><Search size={15} /><input value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Search work orders, activities, locations…" className="w-full text-xs text-slate-700 outline-none placeholder:text-slate-400" /></label><button onClick={() => onNavigate("Work Orders")} className={secondaryButtonClass}>All work orders<ArrowRight size={14} /></button></div>
      <WorkOrderTable orders={filteredOrders.slice(0, 8)} onStatus={onStatus} />
    </Panel>
  </>;
}
