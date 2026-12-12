import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, Download, UsersRound } from "lucide-react";
import { api, type Row } from "../../lib/api";
import { Empty, Hint, ModuleFrame, Notice, Pagination, Panel, Pill, Select, TabBar, day, labelClass, linkButtonClass, num, secondaryButtonClass, tdClass, text, thClass, useAction, useLoader, usePage } from "./modules/components";
import { useRefs } from "./modules/refs";
import type { ModulePageProps } from "./modules/types";

const statusTabs = ["All", "Draft", "Submitted", "Approved", "Rejected"];
const views = ["Timesheets", "People on this project"];

export function Workforce({ projectLabel, selectedProjectId, can, onRefresh }: ModulePageProps) {
  const list = useLoader(() => selectedProjectId ? api.listTimesheets(selectedProjectId) : Promise.resolve([] as Row[]), [selectedProjectId], [] as Row[]);
  const refs = useRefs(selectedProjectId, ["workers", "crews", "trades"]);
  const action = useAction();
  const [tab, setTab] = useState(statusTabs[0]);
  const [view, setView] = useState(views[0]);
  const [week, setWeek] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const weeks = [...new Set(list.data.map((row) => String(row.week_start).slice(0, 10)))].sort().reverse();
  const shown = list.data.filter((row) => (tab === "All" || row.status === tab) && (!week || String(row.week_start).slice(0, 10) === week));
  const counts = Object.fromEntries(statusTabs.map((status) => [status, status === "All" ? undefined : list.data.filter((row) => row.status === status).length]));
  const totals = shown.reduce<{ regular: number; ot: number }>((sum, row) => ({ regular: sum.regular + Number(row.regular_hours), ot: sum.ot + Number(row.ot_hours) }), { regular: 0, ot: 0 });
  const { rows: pageRows, ...paging } = usePage(shown, `${tab}|${week}`);

  async function command(rows: Row[], name: "submit" | "approve" | "reject" | "reopen") {
    const done = await action.run(async () => {
      for (const row of rows) await api.commandTimesheet(selectedProjectId, String(row.id), name);
      return true;
    }, `${rows.length} timesheet${rows.length === 1 ? "" : "s"} ${name === "submit" ? "submitted" : name === "approve" ? "approved" : name === "reject" ? "sent back" : "reopened"}.`);
    if (done) { void list.reload(); onRefresh(); }
  }

  const submittedShown = shown.filter((row) => row.status === "Submitted");
  const draftShown = shown.filter((row) => row.status === "Draft" || row.status === "Rejected");
  const assigned = refs.options("workers", true);
  const { rows: peopleRows, ...peoplePaging } = usePage(assigned);

  return <ModuleFrame title="Workforce" description="Weekly timesheets from approved daily logs." projectLabel={projectLabel}>
    <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
    {!selectedProjectId ? <Panel title="Timesheets" icon={UsersRound}><Empty>Select a project first.</Empty></Panel> : <>
      <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={views} active={view} onChange={setView} counts={{ "People on this project": assigned.length }} /></section>
      {view === "Timesheets" && <Panel title="Weekly timesheets" icon={UsersRound}>
        <TabBar tabs={statusTabs} active={tab} onChange={setTab} counts={counts} />
        <div className="flex flex-wrap items-end gap-2 p-3">
          <label className={`${labelClass} w-48`}>Week<Select value={week} onChange={setWeek} options={weeks.map((value) => ({ value, label: `Week of ${day(value)}` }))} placeholder="All weeks" /></label>
          <span className="text-xs text-slate-500">{shown.length} timesheets · {num(totals.regular)} normal hrs · {num(totals.ot)} overtime hrs</span>
          <div className="ml-auto flex gap-2">
            {can("timesheets.edit") && draftShown.length > 0 && <button type="button" disabled={action.busy} className={secondaryButtonClass} onClick={() => void command(draftShown, "submit")}>Submit all shown ({draftShown.length})</button>}
            {can("timesheets.approve") && submittedShown.length > 0 && <button type="button" disabled={action.busy} className={secondaryButtonClass} onClick={() => { if (window.confirm(`Approve ${submittedShown.length} timesheets?`)) void command(submittedShown, "approve"); }}>Approve all shown ({submittedShown.length})</button>}
            <a href={`/api/field/projects/${selectedProjectId}/timesheets/export.csv`} className={secondaryButtonClass}><Download size={14} />Export CSV</a>
          </div>
        </div>
        {shown.length === 0 ? <Empty>{list.loading ? "Loading…" : "No timesheets yet."}</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[820px] border-collapse text-left">
          <thead><tr>{["", "Worker", "Week", "Normal", "Overtime", "Status", "Actions"].map((heading, index) => <th key={index} className={`${thClass} ${index === 3 || index === 4 ? "text-right" : ""}`}>{heading}</th>)}</tr></thead>
          <tbody>{pageRows.map((row) => {
            const id = String(row.id);
            return <Fragment key={id}>
              <tr className="border-t border-slate-100 hover:bg-slate-50">
                <td className="w-8 px-2"><button type="button" aria-label="Show days" onClick={() => setOpen(open === id ? null : id)} className="grid size-7 place-items-center rounded text-slate-500 hover:bg-slate-100">{open === id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button></td>
                <td className={tdClass}><strong className="text-slate-800">{text(row.worker_name)}</strong> <small className="text-slate-400">{text(row.employee_no, "")}</small></td>
                <td className={tdClass}>{day(row.week_start)}</td>
                <td className={`${tdClass} text-right tabular-nums`}>{num(row.regular_hours)} h</td>
                <td className={`${tdClass} text-right tabular-nums`}>{num(row.ot_hours)} h</td>
                <td className={tdClass}><Pill>{text(row.status)}</Pill></td>
                <td className={tdClass}><div className="flex gap-3">
                  {(row.status === "Draft" || row.status === "Rejected") && can("timesheets.edit") && <button type="button" disabled={action.busy} className={linkButtonClass} onClick={() => void command([row], "submit")}>Submit</button>}
                  {row.status === "Submitted" && can("timesheets.approve") && <>
                    <button type="button" disabled={action.busy} className="text-xs font-bold text-emerald-700" onClick={() => void command([row], "approve")}>Approve</button>
                    <button type="button" disabled={action.busy} className="text-xs font-bold text-red-600" onClick={() => void command([row], "reject")}>Send back</button>
                  </>}
                  {row.status === "Approved" && can("timesheets.approve") && <button type="button" disabled={action.busy} className="text-xs font-bold text-slate-600" onClick={() => void command([row], "reopen")}>Reopen</button>}
                </div></td>
              </tr>
              {open === id && <tr className="bg-slate-50/70"><td colSpan={7} className="px-6 py-3"><TimesheetLines projectId={selectedProjectId} id={id} /></td></tr>}
            </Fragment>;
          })}</tbody>
        </table></div>}
        <Pagination {...paging} />
      </Panel>}
      {view === "People on this project" && <Panel title={`People on this project (${assigned.length})`} icon={UsersRound}>
        <div className="px-3 pt-3"><Hint>Only these workers can be put on this project's daily logs. Add or remove people under Company &amp; Project Setup → Assigned to this project.</Hint></div>
        {assigned.length === 0 ? <Empty>No workers assigned yet.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left">
          <thead><tr>{["Worker", "Trade", "Employment"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
          <tbody>{peopleRows.map((worker) => {
            const record = refs.find("workers", worker.value);
            return <tr key={worker.value} className="border-t border-slate-100">
              <td className={tdClass}>{worker.label}</td>
              <td className={tdClass}>{record?.trade_id ? refs.label("trades", record.trade_id) : "—"}</td>
              <td className={tdClass}>{text(record?.employment_type)}</td>
            </tr>;
          })}</tbody>
        </table></div>}
        <Pagination {...peoplePaging} />
      </Panel>}
    </>}
  </ModuleFrame>;
}

function TimesheetLines({ projectId, id }: { projectId: string; id: string }) {
  const lines = useLoader(() => api.listTimesheetLines(projectId, id), [projectId, id], [] as Row[]);
  const { rows, ...paging } = usePage(lines.data);
  if (lines.loading) return <p className="text-xs text-slate-500">Loading days…</p>;
  if (lines.error) return <p className="text-xs text-red-700">{lines.error}</p>;
  return <><table className="w-full text-left"><thead><tr>{["Day", "Normal", "Overtime", "Cost code", "From daily log"].map((heading) => <th key={heading} className="px-2 py-1 text-[10px] font-bold uppercase text-slate-500">{heading}</th>)}</tr></thead>
    <tbody>{rows.map((line) => <tr key={String(line.id)} className="border-t border-slate-200/70 text-xs text-slate-700">
      <td className="px-2 py-1">{day(line.log_date)}</td><td className="px-2 py-1">{num(line.regular_hours)} h</td><td className="px-2 py-1">{num(line.ot_hours)} h</td>
      <td className="px-2 py-1">{text(line.cost_code)}</td><td className="px-2 py-1">{text(line.daily_log_summary, "Daily log")}</td>
    </tr>)}</tbody></table>
    <Pagination {...paging} /></>;
}
