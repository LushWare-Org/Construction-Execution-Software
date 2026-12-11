import { useEffect, useState } from "react";
import { AlertTriangle, CircleDollarSign, ClipboardList, FileText, ShieldCheck } from "lucide-react";
import { ENTITIES, type EntityDefinition, type EntityKey } from "@cems/entities";
import { api, type ProjectSummary } from "../../lib/api";
import { cache } from "../../lib/cache";
import { MetricCompact, ModuleFrame, Panel } from "./modules/components";
import type { ModulePageProps } from "./modules/types";
import { StatusPill } from "./entity/format";

const reportRows: Array<{ module: string; entity: EntityKey }> = [
  { module: "WBS & Work Packages", entity: "wbs_packages" },
  { module: "Planning & Schedule", entity: "schedule_activities" },
  { module: "Materials & Procurement", entity: "purchase_orders" },
  { module: "Materials & Procurement", entity: "deliveries" },
  { module: "Materials & Procurement", entity: "suppliers" },
  { module: "Workforce", entity: "crews" },
  { module: "Workforce", entity: "attendance" },
  { module: "Equipment", entity: "equipment" },
  { module: "Equipment", entity: "service_records" },
  { module: "Cost Control", entity: "cost_items" },
  { module: "Quality & Inspections", entity: "inspections" },
  { module: "Site Coordination", entity: "site_issues" },
  { module: "Progress & Performance", entity: "progress_entries" },
  { module: "Help & Support", entity: "support_requests" }
];

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

export function Reports({ projectLabel, selectedProjectId }: ModulePageProps) {
  const cacheKey = `summary:${selectedProjectId}`;
  const [summary, setSummary] = useState<ProjectSummary | null>(() => cache.get<ProjectSummary>(cacheKey) ?? null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSummary(cache.get<ProjectSummary>(cacheKey) ?? null); setError(null);
    if (!selectedProjectId) return;
    api.getProjectSummary(selectedProjectId)
      .then((data) => { if (!cancelled) { cache.set(cacheKey, data); setSummary(data); } })
      .catch((reason: Error) => { if (!cancelled) setError(reason.message); });
    return () => { cancelled = true; };
  }, [selectedProjectId]);

  const orders = summary?.work_orders ?? {};
  const orderTotal = Object.values(orders).reduce((sum, count) => sum + (count ?? 0), 0);
  const completion = orderTotal ? Math.round(((orders.completed ?? 0) / orderTotal) * 100) : 0;
  const cost = summary?.entities.cost_items.totals ?? {};
  const issues = summary?.entities.site_issues.statuses ?? {};
  const openIssues = (issues.Open ?? 0) + (issues["Response due"] ?? 0);
  const failedInspections = summary?.entities.inspections.statuses.Failed ?? 0;

  return <ModuleFrame title="Reports" description="Project summary across all modules." projectLabel={projectLabel}>
    {error && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
    {!selectedProjectId ? <Panel title="Project summary" icon={FileText}><p className="p-8 text-center text-xs text-slate-500">Select a project to see its report.</p></Panel>
      : !summary ? <Panel title="Project summary" icon={FileText}><p className="p-8 text-center text-xs text-slate-500">Loading report…</p></Panel>
      : <>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCompact label={`Work orders complete (${orders.completed ?? 0} of ${orderTotal})`} value={`${completion}%`} icon={ClipboardList} />
          <MetricCompact label={`Cost actual of ${numberFormat.format(cost.budget ?? 0)} budget`} value={numberFormat.format(cost.actual ?? 0)} icon={CircleDollarSign} />
          <MetricCompact label="Open site issues and RFIs" value={`${openIssues}`} icon={AlertTriangle} />
          <MetricCompact label="Failed inspections" value={`${failedInspections}`} icon={ShieldCheck} />
        </div>
        <Panel title={`${projectLabel} — module summary`} icon={FileText}>
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left">
            <thead><tr>{["Module", "Record type", "Count", "By status", "Totals"].map((heading) => <th key={heading} className="bg-slate-50 px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-500">{heading}</th>)}</tr></thead>
            <tbody>{reportRows.map(({ module, entity: key }) => {
              const definition: EntityDefinition = ENTITIES[key];
              const data = summary.entities[key];
              return <tr key={key} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2 text-sm font-semibold text-slate-800">{module}</td>
                <td className="px-3 py-2 text-sm text-slate-600">{definition.title}</td>
                <td className="px-3 py-2 text-sm text-slate-600">{data.count}</td>
                <td className="px-3 py-2"><div className="flex flex-wrap gap-1">{definition.statuses.filter((status) => data.statuses[status.value]).map((status) => <span key={status.value} className="inline-flex items-center gap-1"><StatusPill definition={definition} status={status.value} /><span className="text-xs text-slate-500">{data.statuses[status.value]}</span></span>)}{data.count === 0 && <span className="text-xs text-slate-400">No records</span>}</div></td>
                <td className="px-3 py-2 text-xs text-slate-600">{definition.fields.filter((field) => field.total).map((field) => <div key={field.key}>{field.label}: <strong className="text-slate-800">{numberFormat.format(data.totals[field.key] ?? 0)}</strong></div>)}</td>
              </tr>;
            })}</tbody>
          </table></div>
        </Panel>
      </>}
  </ModuleFrame>;
}
