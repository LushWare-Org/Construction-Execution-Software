import { AlertTriangle, ChartNoAxesCombined, CircleDollarSign, Download, FileText, ShieldCheck } from "lucide-react";
import { ENTITIES, type EntityDefinition, type EntityKey } from "@cems/entities";
import { api, type Progress } from "../../lib/api";
import { Empty, MetricCompact, ModuleFrame, Notice, Pagination, Panel, money, pct, secondaryButtonClass, tdClass, thClass, useLoader, usePage } from "./modules/components";
import type { ModulePageProps } from "./modules/types";
import { StatusPill } from "./entity/format";

const reportRows: Array<{ module: string; entity: EntityKey }> = [
  { module: "Planning & Schedule", entity: "schedule_activities" },
  { module: "Materials & Procurement", entity: "purchase_orders" },
  { module: "Equipment", entity: "service_records" },
  { module: "Quality & Inspections", entity: "inspections" },
  { module: "Site Coordination", entity: "site_issues" },
  { module: "Help & Support", entity: "support_requests" }
];

export function Reports({ projectLabel, selectedProjectId, summary, can }: ModulePageProps) {
  const progress = useLoader(() => selectedProjectId && can("work_orders.view") ? api.getProgress(selectedProjectId) : Promise.resolve(null as Progress | null), [selectedProjectId], null as Progress | null);
  const cost = summary?.cost;
  const issues = summary?.entities?.site_issues?.statuses ?? {};
  const openIssues = (issues.Open ?? 0) + (issues["Response due"] ?? 0);
  const failedInspections = summary?.entities?.inspections?.statuses?.Failed ?? 0;
  const approvals = summary?.approvals;
  const waiting = approvals ? approvals.daily_logs + approvals.timesheets + approvals.requisitions + approvals.purchase_orders + approvals.goods_receipts : 0;
  const downloads = [
    { label: "Cost report (CSV)", href: `/api/cost/projects/${selectedProjectId}/cost-report/export.csv`, show: can("cost_items.view") },
    { label: "Cost ledger (CSV)", href: `/api/cost/projects/${selectedProjectId}/cost-ledger/export.csv`, show: can("cost_items.view") },
    { label: "Procurement register (Excel)", href: `/api/resources/projects/${selectedProjectId}/procurement/export.xlsx`, show: can("purchase_orders.view") || can("requisitions.view") }
  ].filter((item) => item.show);
  const registers = reportRows.filter(({ entity }) => summary?.entities?.[entity]);
  const { rows: registerRows, ...registerPaging } = usePage(registers);

  return <ModuleFrame title="Reports" description="Project status and downloads." projectLabel={projectLabel}>
    <Notice error={progress.error} />
    {!selectedProjectId ? <Panel title="Project summary" icon={FileText}><Empty>Select a project to see its report.</Empty></Panel>
      : !summary ? <Panel title="Project summary" icon={FileText}><Empty>Loading report…</Empty></Panel>
      : <>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCompact label={progress.data ? `Progress (planned ${pct(progress.data.planned_percent)})` : "Progress"} value={pct(progress.data?.percent_complete ?? null)} icon={ChartNoAxesCombined} tone={progress.data && progress.data.percent_complete + 0.05 < progress.data.planned_percent ? "amber" : "green"} />
          {can("cost_items.view") && cost && <MetricCompact label={`Actual of ${money(cost.budget)} budget`} value={money(cost.actual)} icon={CircleDollarSign} tone={cost.budget > 0 && cost.actual + cost.committed > cost.budget ? "red" : undefined} />}
          <MetricCompact label="Open site issues and RFIs (Requests for Information)" value={`${openIssues}`} icon={AlertTriangle} tone={openIssues ? "amber" : undefined} />
          <MetricCompact label="Failed inspections" value={`${failedInspections}`} icon={ShieldCheck} tone={failedInspections ? "red" : undefined} />
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <Panel title="Status at a glance" icon={FileText}>
            <table className="w-full text-left"><tbody>
              <Line label="Work orders in progress / blocked" value={`${summary.work_orders.in_progress ?? 0} / ${summary.work_orders.blocked ?? 0}`} />
              <Line label="Work orders complete" value={`${summary.work_orders.completed ?? 0}`} />
              {progress.data && <Line label="Earned value SPI / CPI" value={`${progress.data.earned_value.spi?.toFixed(2) ?? "—"} / ${progress.data.earned_value.cpi?.toFixed(2) ?? "—"}`} />}
              {can("cost_items.view") && cost && <Line label="Committed, not yet received" value={money(cost.committed)} />}
              {can("cost_items.view") && cost && <Line label="Forecast remaining budget" value={money(cost.budget - cost.committed - cost.actual)} />}
              <Line label="Materials short of requirement" value={`${summary.material_shortages ?? 0}`} />
              <Line label="Items waiting for approval" value={`${waiting}`} />
              <Line label="Open constraints" value={`${summary.open_constraints ?? 0}`} />
            </tbody></table>
          </Panel>
          <Panel title="Downloads" icon={Download}>
            {downloads.length === 0 ? <Empty>No downloads available for your role.</Empty> : <div className="grid gap-2 p-4">{downloads.map((item) => <a key={item.label} href={item.href} className={secondaryButtonClass}><Download size={14} />{item.label}</a>)}</div>}
          </Panel>
        </div>

        <Panel title="Registers" icon={FileText}>
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left">
            <thead><tr>{["Module", "Register", "Count", "By status", "Totals"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
            <tbody>{registerRows.map(({ module, entity: key }) => {
              const definition: EntityDefinition = ENTITIES[key];
              const data = summary.entities?.[key];
              if (!data) return null;
              return <tr key={key} className="border-t border-slate-100 align-top">
                <td className={`${tdClass} font-semibold text-slate-800`}>{module}</td>
                <td className={tdClass}>{definition.title}</td>
                <td className={tdClass}>{data.count}</td>
                <td className="px-3 py-2"><div className="flex flex-wrap gap-1">{definition.statuses.filter((status) => data.statuses[status.value]).map((status) => <span key={status.value} className="inline-flex items-center gap-1"><StatusPill definition={definition} status={status.value} /><span className="text-xs text-slate-500">{data.statuses[status.value]}</span></span>)}{data.count === 0 && <span className="text-xs text-slate-400">No records</span>}</div></td>
                <td className="px-3 py-2 text-xs text-slate-600">{definition.fields.filter((field) => field.total).map((field) => <div key={field.key}>{field.label}: <strong className="text-slate-800">{money(data.totals[field.key] ?? 0)}</strong></div>)}</td>
              </tr>;
            })}</tbody>
          </table></div>
          <Pagination {...registerPaging} />
        </Panel>
      </>}
  </ModuleFrame>;
}

function Line({ label, value }: { label: string; value: string }) {
  return <tr className="border-t border-slate-100 first:border-t-0"><td className={`${tdClass} text-slate-600`}>{label}</td><td className={`${tdClass} text-right font-bold text-slate-800`}>{value}</td></tr>;
}
