import { ChartNoAxesCombined, Gauge, TrendingUp } from "lucide-react";
import { api, type Progress } from "../../lib/api";
import { CostRow, Empty, ModuleFrame, Notice, Pagination, Panel, Pill, ProgressBar, day, money, num, pct, tdClass, thClass, useLoader, usePage } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

function indexTone(value: number | null) {
  if (value === null) return "text-slate-500";
  if (value >= 1) return "text-emerald-700";
  if (value >= 0.9) return "text-amber-700";
  return "text-rose-700";
}

export function ProgressPerformance({ projectLabel, selectedProjectId, can }: ModulePageProps) {
  const progress = useLoader(() => selectedProjectId ? api.getProgress(selectedProjectId) : Promise.resolve(null as Progress | null), [selectedProjectId], null as Progress | null);
  const data = progress.data;
  const ev = data?.earned_value;
  const showCost = can("cost_items.view");
  const maxWeek = Math.max(1, ...(data?.weekly ?? []).map((week) => week.labour_hours));
  const behind = (data?.work_orders ?? []).filter((order) => order.status !== "completed" && order.percent_complete + 0.05 < order.planned_percent);
  const { rows: wbsRows, ...wbsPaging } = usePage(data?.wbs ?? []);
  const { rows: behindRows, ...behindPaging } = usePage(behind);

  return <ModuleFrame title="Progress & Performance" description="Actual vs planned progress from approved daily logs." projectLabel={projectLabel}>
    <Notice error={progress.error} />
    {!selectedProjectId ? <Panel title="Progress" icon={ChartNoAxesCombined}><Empty>Select a project first.</Empty></Panel>
      : !data ? <Panel title="Progress" icon={ChartNoAxesCombined}><Empty>{progress.loading ? "Calculating…" : "No data."}</Empty></Panel>
      : <>
        <div className="grid gap-3 lg:grid-cols-3">
          <Panel title="Overall progress" icon={Gauge}>
            <div className="grid gap-3 p-4">
              <div className="flex items-end justify-between"><div><small className="text-xs text-slate-500">Actual</small><strong className="block font-display text-3xl font-extrabold text-[#173b63]">{pct(data.percent_complete)}</strong></div><div className="text-right"><small className="text-xs text-slate-500">Planned by today</small><strong className="block font-display text-2xl font-extrabold text-slate-500">{pct(data.planned_percent)}</strong></div></div>
              <ProgressBar value={data.percent_complete} planned={data.planned_percent} />
              <p className="text-xs text-slate-500">{data.percent_complete + 0.05 < data.planned_percent ? <Pill tone="amber">Behind plan</Pill> : <Pill tone="green">On or ahead of plan</Pill>} <span className="ml-1">Plan {day(data.planned_start)} → {day(data.planned_finish)}</span></p>
            </div>
          </Panel>
          {showCost && ev ? <>
            <Panel title="Schedule and cost performance" icon={TrendingUp}>
              <div className="grid grid-cols-2 gap-3 p-4">
                <div><small className="text-xs text-slate-500">Schedule index (SPI)</small><strong className={`block font-display text-3xl font-extrabold ${indexTone(ev.spi)}`}>{ev.spi === null ? "—" : ev.spi.toFixed(2)}</strong><small className="text-[11px] text-slate-500">Below 1.00 = behind</small></div>
                <div><small className="text-xs text-slate-500">Cost index (CPI)</small><strong className={`block font-display text-3xl font-extrabold ${indexTone(ev.cpi)}`}>{ev.cpi === null ? "—" : ev.cpi.toFixed(2)}</strong><small className="text-[11px] text-slate-500">Below 1.00 = over cost</small></div>
              </div>
            </Panel>
            <Panel title="Earned value" icon={ChartNoAxesCombined}>
              <div className="px-4 py-2">
                <CostRow label="Budget at completion (BAC)" value={money(ev.bac)} />
                <CostRow label="Planned value to date (PV)" value={money(ev.pv)} />
                <CostRow label="Earned value (EV)" value={money(ev.ev)} />
                <CostRow label="Actual cost (AC)" value={money(ev.ac)} />
                <CostRow label="Forecast final cost (EAC)" value={money(ev.eac)} strong />
                <CostRow label="Forecast over / under budget (VAC)" value={money(ev.vac)} strong />
              </div>
            </Panel>
          </> : <Panel title="Performance" icon={TrendingUp}><Empty>Cost figures are visible to the project manager and cost controller.</Empty></Panel>}
        </div>

        <Panel title="Progress by WBS" icon={ChartNoAxesCombined}>
          {data.wbs.length === 0 ? <Empty>No WBS progress yet.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left">
            <thead><tr>{["WBS", "Work orders", "Progress vs plan", "Planned dates", ...(showCost ? ["Budget"] : [])].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
            <tbody>{wbsRows.map((row) => <tr key={row.id} className="border-t border-slate-100">
              <td className={tdClass}><strong className="text-slate-800">{row.code}</strong> {row.name}</td>
              <td className={tdClass}>{row.work_orders}</td>
              <td className={tdClass}><ProgressBar value={row.percent_complete} planned={row.planned_percent} /></td>
              <td className={tdClass}>{day(row.planned_start)} → {day(row.planned_finish)}</td>
              {showCost && <td className={`${tdClass} text-right tabular-nums`}>{money(row.budget)}</td>}
            </tr>)}</tbody>
          </table></div>}
          <Pagination {...wbsPaging} />
        </Panel>

        <Panel title="Work orders behind plan" icon={ChartNoAxesCombined}>
          {behind.length === 0 ? <Empty>No work order is behind its planned dates.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left">
              <thead><tr>{["Work order", "WBS", "Done", "Progress vs plan", "Planned finish"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
              <tbody>{behindRows.map((order) => <tr key={order.id} className="border-t border-slate-100">
                <td className={tdClass}><strong className="text-blue-700">{order.code}</strong> {order.activity}</td>
                <td className={tdClass}>{order.wbs_code ?? "—"}</td>
                <td className={tdClass}>{num(order.actual_quantity)} / {order.planned_quantity === null ? "—" : num(order.planned_quantity)} {order.unit ?? ""}</td>
                <td className={tdClass}><ProgressBar value={order.percent_complete} planned={order.planned_percent} /></td>
                <td className={tdClass}>{day(order.planned_finish)}</td>
              </tr>)}</tbody>
            </table></div>}
          <Pagination {...behindPaging} />
        </Panel>

        <Panel title="Last 12 weeks" icon={TrendingUp}>
          {data.weekly.length === 0 ? <Empty>No approved daily logs yet.</Empty> : <div className="grid gap-1 p-4">
            {data.weekly.map((week) => <div key={week.week} className="grid grid-cols-[110px_1fr_170px] items-center gap-3 text-xs">
              <span className="text-slate-500">Week of {day(week.week)}</span>
              <span className="h-3 rounded bg-slate-100"><span className="block h-full rounded bg-blue-500" style={{ width: `${(week.labour_hours / maxWeek) * 100}%` }} /></span>
              <span className="text-slate-600">{num(week.labour_hours)} labour hrs · {week.logs} logs</span>
            </div>)}
          </div>}
        </Panel>
      </>}
  </ModuleFrame>;
}
