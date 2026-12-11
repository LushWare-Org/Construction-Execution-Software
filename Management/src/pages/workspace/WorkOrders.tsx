import { Activity, AlertTriangle, CheckCircle2, ClipboardList } from "lucide-react";
import { DataTable, MetricCompact, ModuleFrame, Panel, SearchToolbar, WorkOrderTable } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

export function WorkOrders({ projectLabel, orders, search, onSearch, statusFilter, onStatusFilter, onStatus, onQuantity, onCommand, onCreateOrder }: ModulePageProps) {
  return <ModuleFrame title="Work Orders" description="Assignments, field quantities and execution status." projectLabel={projectLabel} action="New work order" onAction={onCreateOrder} connected>
    <div className="grid gap-2 sm:grid-cols-4"><MetricCompact label="Total orders" value={`${orders.length}`} icon={ClipboardList} /><MetricCompact label="In progress" value={`${orders.filter((order) => order.status === "In progress").length}`} icon={Activity} /><MetricCompact label="Ready" value={`${orders.filter((order) => order.status === "Ready").length}`} icon={CheckCircle2} /><MetricCompact label="Blocked" value={`${orders.filter((order) => order.status === "Blocked").length}`} icon={AlertTriangle} /></div>
    <Panel title="Work Order Register" icon={ClipboardList}><div className="flex flex-wrap items-center gap-2 p-3"><SearchToolbar value={search} onChange={onSearch} placeholder="Search code, activity, location or crew" /><select value={statusFilter} onChange={(event) => onStatusFilter(event.target.value)} className="h-9 rounded border border-slate-200 bg-white px-2 text-xs text-slate-600"><option>All statuses</option><option>Ready</option><option>In progress</option><option>Blocked</option><option>Complete</option></select></div><WorkOrderTable orders={orders} onStatus={onStatus} onQuantity={onQuantity} onCommand={onCommand} /></Panel>
  </ModuleFrame>;
}
