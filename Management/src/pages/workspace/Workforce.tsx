import { useState } from "react";
import { Download, UsersRound } from "lucide-react";
import { api, type Row } from "../../lib/api";
import { Empty, ModuleFrame, Notice, Pagination, Panel, Pill, RowsTable, Select, TabBar, day, labelClass, num, remember, rowButton, secondaryButtonClass, text, useAction, useLoader, usePage } from "./modules/components";
import { allowedTabs } from "./modules/features";
import { useRefs } from "./modules/refs";
import type { ModulePageProps } from "./modules/types";

const statusTabs = ["All", "Draft", "Submitted", "Approved", "Rejected"];
export function Workforce({ projectLabel, selectedProjectId, can, onRefresh, onNavigate }: ModulePageProps) {
  const views = allowedTabs("Workforce", can);
  const list = useLoader(() => selectedProjectId && can("timesheets.view") ? api.listTimesheets(selectedProjectId) : Promise.resolve([] as Row[]), [selectedProjectId], [] as Row[]);
  const refs = useRefs(selectedProjectId, ["workers", "crews", "trades"]);
  const action = useAction();
  const [tab, setTab] = useState(statusTabs[0]);
  const [savedView, setView] = useState(views[0]);
  const view = views.includes(savedView) ? savedView : views[0];
  const [week, setWeek] = useState("");
  const weeks = [...new Set(list.data.map((row) => String(row.week_start).slice(0, 10)))].sort().reverse();
  const shown = list.data.filter((row) => (tab === "All" || row.status === tab) && (!week || String(row.week_start).slice(0, 10) === week));
  const counts = Object.fromEntries(statusTabs.map((status) => [status, status === "All" ? undefined : list.data.filter((row) => row.status === status).length]));
  const totals = shown.reduce<{ regular: number; ot: number }>((sum, row) => ({ regular: sum.regular + Number(row.regular_hours), ot: sum.ot + Number(row.ot_hours) }), { regular: 0, ot: 0 });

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
  const tradeOf = (workerId: unknown) => { const tradeId = refs.find("workers", workerId)?.trade_id; if (!tradeId) return ""; const trade = refs.find("trades", tradeId); return trade ? String(trade.name) : ""; };

  return <ModuleFrame title="Labour & timesheets" description="Weekly timesheets built from approved daily reports." projectLabel={projectLabel}>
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
            <a href={`/api/field/projects/${selectedProjectId}/timesheets/export.csv`} className={secondaryButtonClass}><Download size={16} />Download for Excel</a>
          </div>
        </div>
        <RowsTable rows={shown} empty={list.loading ? "Loading…" : "No timesheets yet."} expandLabel="Days" title={(row) => `${text(row.worker_name)} · week of ${day(row.week_start)}`}
          expand={(row) => <TimesheetLines projectId={selectedProjectId} id={String(row.id)} />}
          tabs={(row) => [{ label: "Who this is", content: <WorkerCard worker={refs.find("workers", row.worker_id)} trade={tradeOf(row.worker_id)} /> }]}
          columns={[
            { label: "Worker", render: (row) => <><strong className="text-slate-800">{text(row.worker_name)}</strong> <small className="text-slate-500">{text(row.employee_no, "")}</small></> },
            { label: "Team", render: (row) => row.teams ? text(row.teams) : <span className="text-slate-400">Not in a team</span> },
            { label: "Week", render: (row) => day(row.week_start) },
            { label: "Normal", right: true, render: (row) => `${num(row.regular_hours)} h` },
            { label: "Overtime", right: true, render: (row) => `${num(row.ot_hours)} h` },
            { label: "Status", render: (row) => <Pill>{text(row.status)}</Pill> }
          ]}
          actions={(row) => <>
            {(row.status === "Draft" || row.status === "Rejected") && can("timesheets.edit") && <button type="button" disabled={action.busy} className={rowButton()} onClick={() => void command([row], "submit")}>Submit</button>}
            {row.status === "Submitted" && can("timesheets.approve") && <>
              <button type="button" disabled={action.busy} className={rowButton("green")} onClick={() => void command([row], "approve")}>Approve</button>
              <button type="button" disabled={action.busy} className={rowButton("red")} onClick={() => void command([row], "reject")}>Send back</button>
            </>}
            {row.status === "Approved" && can("timesheets.approve") && <button type="button" disabled={action.busy} className={rowButton("slate")} onClick={() => void command([row], "reopen")}>Reopen</button>}
          </>} />
      </Panel>}
      {view === "People on this project" && <Panel title={`People on this project (${assigned.length})`} icon={UsersRound} action={can("project_assignments.create") ? "Add or remove people" : undefined} onAction={() => { remember("tab.setup", "On this project"); remember("setup.assign", "worker"); onNavigate("Company & Project Setup"); }}>
        <p className="px-4 pt-3 text-sm text-slate-600">Workers who can be put on daily reports and timesheets here. Their logins are separate: Settings → Project team.</p>
        <RowsTable rows={assigned} empty="No workers assigned yet." title={(worker) => text(refs.find("workers", worker.value)?.name, worker.label)}
          tabs={(worker) => [{ label: "Who this is", content: <WorkerCard worker={refs.find("workers", worker.value)} trade={tradeOf(worker.value)} /> }]} columns={[
          { label: "Worker", render: (worker) => { const record = refs.find("workers", worker.value); return <><strong className="text-slate-800">{text(record?.name)}</strong> <small className="text-slate-500">{text(record?.employee_no, "")}</small></>; } },
          { label: "Team", render: (worker) => { const teams = refs.find("workers", worker.value)?.teams; return teams ? text(teams) : <span className="text-slate-400">Not in a team</span>; } },
          { label: "Trade", render: (worker) => { const record = refs.find("workers", worker.value); return record?.trade_id ? refs.label("trades", record.trade_id) : "—"; } },
          { label: "Employment", render: (worker) => text(refs.find("workers", worker.value)?.employment_type) }
        ]} />
      </Panel>}
    </>}
  </ModuleFrame>;
}

type CrewLink = { code: string; name: string; trade: string | null; role: string | null };

function WorkerCard({ worker, trade }: { worker: Record<string, unknown> | undefined; trade: string }) {
  if (!worker) return <p className="text-sm text-slate-500">This person is not in Company lists → People.</p>;
  const crews = Array.isArray(worker.crews) ? worker.crews as CrewLink[] : [];
  return <div className="grid gap-4 sm:grid-cols-2">
    <dl className="grid gap-3 text-sm">
      <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Own trade</dt><dd className="mt-0.5 font-semibold text-slate-900">{trade || "Not set"}</dd></div>
      <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Employment</dt><dd className="mt-0.5 text-slate-800">{text(worker.employment_type)}</dd></div>
    </dl>
    <div className="grid content-start gap-2 text-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Team</p>
      {crews.length === 0 ? <p className="text-slate-500">Not in a team</p> : crews.map((crew) => <div key={crew.code} className="rounded-lg border border-slate-200 px-3 py-2">
        <p className="font-semibold text-slate-900">{crew.name} <small className="font-normal text-slate-500">{crew.code}</small></p>
        <p className="text-slate-700">Team trade: <strong>{crew.trade ?? "Not set"}</strong>{crew.role && crew.role !== "Member" ? ` · ${crew.role}` : ""}</p>
        {crew.trade && trade && !trade.toLowerCase().includes(crew.trade.toLowerCase()) && <p className="text-xs text-slate-500">Works as {trade} in this {crew.trade.toLowerCase()} team</p>}
      </div>)}
    </div>
  </div>;
}

function TimesheetLines({ projectId, id }: { projectId: string; id: string }) {
  const lines = useLoader(() => api.listTimesheetLines(projectId, id), [projectId, id], [] as Row[]);
  const { rows, ...paging } = usePage(lines.data);
  if (lines.loading) return <p className="text-xs text-slate-500">Loading days…</p>;
  if (lines.error) return <p className="text-xs text-red-700">{lines.error}</p>;
  return <><table className="w-full text-left"><thead><tr>{["Day", "Normal", "Overtime", "Cost code", "From daily log"].map((heading) => <th key={heading} className="px-3 py-2 text-xs font-semibold text-slate-600">{heading}</th>)}</tr></thead>
    <tbody>{rows.map((line) => <tr key={String(line.id)} className="border-t border-slate-200/70 text-xs text-slate-700">
      <td className="px-2 py-1">{day(line.log_date)}</td><td className="px-2 py-1">{num(line.regular_hours)} h</td><td className="px-2 py-1">{num(line.ot_hours)} h</td>
      <td className="px-2 py-1">{text(line.cost_code)}</td><td className="px-2 py-1">{text(line.daily_log_summary, "Daily log")}</td>
    </tr>)}</tbody></table>
    <Pagination {...paging} /></>;
}
