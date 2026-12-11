import { useEffect, useState } from "react";
import { Download, UsersRound } from "lucide-react";
import { api } from "../../lib/api";
import { ModuleFrame, Panel, secondaryButtonClass } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

export function Workforce({ projectLabel, selectedProjectId }: ModulePageProps) {
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState("");

  async function load() {
    if (!selectedProjectId) return;
    try { setRows(await api.listTimesheets(selectedProjectId)); setError(""); }
    catch (reason) { setError((reason as Error).message); }
  }
  useEffect(() => { setRows([]); void load(); }, [selectedProjectId]);

  async function command(id: string, next: "submit" | "approve" | "reject" | "reopen") {
    if (!selectedProjectId) return;
    try { await api.commandTimesheet(selectedProjectId, id, next); await load(); }
    catch (reason) { setError((reason as Error).message); }
  }

  return <ModuleFrame title="Workforce & Timesheets" description="Weekly labour totals derived from approved daily logs." projectLabel={projectLabel}>
    {error && <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
    <Panel title="Weekly Timesheets" icon={UsersRound} action="Export CSV" onAction={() => {
      if (selectedProjectId) window.open(`${location.origin}/api/field/projects/${selectedProjectId}/timesheets/export.csv`, "_blank", "noopener,noreferrer");
    }}>
      {!selectedProjectId ? <p className="p-8 text-center text-xs text-slate-500">Select a project first.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[780px] border-collapse text-left"><thead><tr>{["Worker", "Employee no.", "Week", "Regular", "Overtime", "Status", "Actions"].map((heading) => <th key={heading} className="bg-slate-50 px-3 py-2 text-xs font-bold uppercase text-slate-500">{heading}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={String(row.id)} className="border-t border-slate-100"><td className="px-3 py-2 text-sm font-semibold text-slate-700">{String(row.worker_name)}</td><td className="px-3 py-2 text-xs text-slate-600">{String(row.employee_no)}</td><td className="px-3 py-2 text-xs text-slate-600">{String(row.week_start).slice(0, 10)}</td><td className="px-3 py-2 text-xs text-slate-600">{String(row.regular_hours)} h</td><td className="px-3 py-2 text-xs text-slate-600">{String(row.ot_hours)} h</td><td className="px-3 py-2"><span className="rounded bg-slate-100 px-2 py-1 text-xs font-bold text-slate-600">{String(row.status)}</span></td><td className="px-3 py-2"><div className="flex gap-1"><button type="button" onClick={() => void command(String(row.id), "submit")} className={secondaryButtonClass}>Submit</button><button type="button" onClick={() => void command(String(row.id), "approve")} className={secondaryButtonClass}>Approve</button><button type="button" onClick={() => void command(String(row.id), "reject")} className={secondaryButtonClass}>Reject</button></div></td></tr>)}</tbody></table>{rows.length === 0 && <p className="p-8 text-center text-xs text-slate-500">No timesheets yet. Approve a daily log with labour lines to create one.</p>}</div>}
    </Panel>
  </ModuleFrame>;
}
