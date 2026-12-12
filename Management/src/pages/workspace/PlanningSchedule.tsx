import { useState, type FormEvent } from "react";
import { CalendarDays, Link2, Trash2 } from "lucide-react";
import { api, entityApi, type ScheduleActivity } from "../../lib/api";
import { useRefs } from "./modules/refs";
import { Dialog, Empty, Hint, ModuleFrame, Notice, Pagination, Panel, Select, TabBar, day, inputClass, labelClass, linkButtonClass, primaryButtonClass, tdClass, thClass, useAction, useLoader, usePage } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

const DAY = 86_400_000;
const toTime = (value: string | null | undefined) => value ? new Date(`${value.slice(0, 10)}T00:00:00Z`).getTime() : NaN;
const activityStatuses = ["Not started", "In progress", "Complete", "Delayed"];
const views = ["Gantt chart", "Links between activities"];

export function PlanningSchedule({ projectLabel, selectedProjectId, can }: ModulePageProps) {
  const schedule = useLoader(() => selectedProjectId ? api.getSchedule(selectedProjectId) : Promise.resolve(null), [selectedProjectId], null);
  const refs = useRefs(selectedProjectId, ["wbs"]);
  const action = useAction();
  const [editing, setEditing] = useState<Partial<ScheduleActivity> | null>(null);
  const [link, setLink] = useState({ predecessor_id: "", successor_id: "", lag_days: "0" });
  const [onlyCritical, setOnlyCritical] = useState(false);
  const [view, setView] = useState(views[0]);

  const activities = schedule.data?.activities ?? [];
  const names = new Map(activities.map((activity) => [activity.id, activity.title]));
  const shown = onlyCritical ? activities.filter((activity) => activity.cpm?.critical) : activities;
  const times = activities.flatMap((activity) => [toTime(activity.start_date), toTime(activity.finish_date), toTime(activity.cpm?.lateFinish)]).filter(Number.isFinite);
  const start = times.length ? Math.min(...times) : 0;
  const end = times.length ? Math.max(...times) + DAY : 1;
  const span = Math.max(DAY, end - start);
  const position = (from: string, to: string) => ({ left: `${((toTime(from) - start) / span) * 100}%`, width: `${Math.max(0.6, ((toTime(to) + DAY - toTime(from)) / span) * 100)}%` });
  const todayLeft = ((Date.now() - start) / span) * 100;
  const months: Array<{ label: string; left: number }> = [];
  if (times.length) {
    const cursor = new Date(start); cursor.setUTCDate(1);
    while (cursor.getTime() < end) {
      const left = ((cursor.getTime() - start) / span) * 100;
      if (left >= 0) months.push({ label: cursor.toLocaleDateString(undefined, { month: "short", year: "2-digit", timeZone: "UTC" }), left });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }
  const critical = activities.filter((activity) => activity.cpm?.critical).length;
  const { rows: linkRows, ...linkPaging } = usePage(schedule.data?.links ?? []);

  async function addLink(event: FormEvent) {
    event.preventDefault();
    if (link.predecessor_id === link.successor_id) { action.setError("An activity cannot depend on itself."); return; }
    if (await action.run(() => api.addScheduleLink(selectedProjectId, { predecessor_id: link.predecessor_id, successor_id: link.successor_id, lag_days: Number(link.lag_days) || 0 }), "Link added. Critical path recalculated.")) {
      setLink({ predecessor_id: "", successor_id: "", lag_days: "0" }); void schedule.reload();
    }
  }
  async function removeLink(id: string) {
    if (await action.run(() => api.deleteScheduleLink(selectedProjectId, id), "Link removed.") !== undefined) void schedule.reload();
  }
  async function removeActivity(activity: ScheduleActivity) {
    if (!window.confirm(`Delete activity "${activity.title}"? Its links are removed too.`)) return;
    if (await action.run(() => entityApi("schedule_activities").remove(selectedProjectId, activity.id), "Activity deleted.") !== undefined) void schedule.reload();
  }

  const options = activities.map((activity) => ({ value: activity.id, label: activity.title }));

  return <ModuleFrame title="Planning & Schedule" description="Activities, links and the critical path." projectLabel={projectLabel} action={can("schedule_activities.create") ? "Add activity" : undefined} onAction={() => setEditing({})}>
    <Notice error={action.error ?? schedule.error} notice={action.notice} onClose={action.clear} />
    {schedule.data?.warning && <Notice error={schedule.data.warning} />}
    {!selectedProjectId ? <Panel title="Schedule" icon={CalendarDays}><Empty>Select a project first.</Empty></Panel> : <>
      <div className="grid gap-2 sm:grid-cols-4">
        <Stat label="Activities" value={`${activities.length}`} />
        <Stat label="On critical path" value={`${critical}`} tone="red" />
        <Stat label="Links" value={`${schedule.data?.links.length ?? 0}`} />
        <Stat label="Forecast finish" value={day(schedule.data?.project_finish)} />
      </div>
      <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={views} active={view} onChange={setView} counts={{ "Links between activities": schedule.data?.links.length ?? 0 }} /></section>
      {view === "Gantt chart" && <Panel title="Gantt chart" icon={CalendarDays}>
        <div className="flex flex-wrap items-center gap-4 border-b border-slate-100 px-3 py-2 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1"><i className="h-2.5 w-5 rounded bg-rose-500" />Critical</span>
          <span className="inline-flex items-center gap-1"><i className="h-2.5 w-5 rounded bg-blue-500" />Has float</span>
          <span className="inline-flex items-center gap-1"><i className="h-2.5 w-5 rounded bg-slate-300" />Float (can slip this far)</span>
          <span className="inline-flex items-center gap-1"><i className="h-3 w-0.5 bg-amber-500" />Today</span>
          <label className="ml-auto inline-flex items-center gap-1"><input type="checkbox" checked={onlyCritical} onChange={(event) => setOnlyCritical(event.target.checked)} />Critical only</label>
        </div>
        {shown.length === 0 ? <Empty>{schedule.loading ? "Loading…" : "No activities yet."}</Empty> : <div className="overflow-x-auto"><div className="min-w-[980px]">
          <div className="grid grid-cols-[300px_1fr] border-b border-slate-100 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
            <div className="px-3 py-2">Activity</div>
            <div className="relative h-8">{months.map((month) => <span key={month.label + month.left} className="absolute top-2 border-l border-slate-300 pl-1" style={{ left: `${month.left}%` }}>{month.label}</span>)}</div>
          </div>
          {shown.map((activity) => {
            const cpm = activity.cpm;
            const bar = position(activity.start_date, activity.finish_date);
            const floatBar = cpm && cpm.totalFloat > 0 ? position(activity.finish_date, cpm.lateFinish) : null;
            return <div key={activity.id} className="grid grid-cols-[300px_1fr] border-b border-slate-100 hover:bg-slate-50">
              <div className="flex items-center gap-2 px-3 py-1.5">
                <div className="min-w-0 flex-1"><p className={`truncate text-xs font-semibold ${cpm?.critical ? "text-rose-700" : "text-slate-800"}`}>{activity.title}</p><p className="truncate text-[10px] text-slate-500">{day(activity.start_date)} → {day(activity.finish_date)} · {cpm ? cpm.totalFloat > 0 ? `${cpm.totalFloat}d float` : "no float" : "—"} · {Math.round(activity.percent_complete)}%{activity.percent_from_work_orders ? ` from ${activity.work_orders} work order${activity.work_orders === 1 ? "" : "s"}` : ""}{activity.wbs_label ? ` · ${activity.wbs_label}` : ""}</p></div>
                {can("schedule_activities.edit") && <button type="button" className={linkButtonClass} onClick={() => setEditing(activity)}>Edit</button>}
                {can("schedule_activities.delete") && <button type="button" aria-label="Delete activity" className="text-red-600" onClick={() => void removeActivity(activity)}><Trash2 size={13} /></button>}
              </div>
              <div className="relative h-10">
                {todayLeft >= 0 && todayLeft <= 100 && <span className="absolute inset-y-0 w-0.5 bg-amber-500/70" style={{ left: `${todayLeft}%` }} />}
                {floatBar && <span className="absolute top-[18px] h-1.5 rounded bg-slate-300" style={floatBar} title={`Can slip ${cpm?.totalFloat} days`} />}
                <span className={`absolute top-2.5 h-4 overflow-hidden rounded ${cpm?.critical ? "bg-rose-500/30" : "bg-blue-500/30"}`} style={bar} title={`${activity.title}: ${Math.round(Number(activity.percent_complete) || 0)}% complete`}>
                  <span className={`block h-full ${cpm?.critical ? "bg-rose-500" : "bg-blue-500"}`} style={{ width: `${Math.min(100, Number(activity.percent_complete) || 0)}%` }} />
                </span>
              </div>
            </div>;
          })}
        </div></div>}
      </Panel>}
      {view === "Links between activities" && <Panel title="Links between activities" icon={Link2}>
        <div className="px-3 pt-3"><Hint>A link says one activity must finish before another can start. The critical path and forecast finish are worked out from these links.</Hint></div>
        {can("schedule_activities.edit") && activities.length > 1 && <form onSubmit={addLink} className="grid gap-3 border-b border-slate-100 p-3 sm:grid-cols-[1fr_1fr_120px_auto] sm:items-end">
          <label className={labelClass}>This activity must finish…<Select required value={link.predecessor_id} onChange={(value) => setLink((current) => ({ ...current, predecessor_id: value }))} options={options} placeholder="Choose…" /></label>
          <label className={labelClass}>…before this one starts<Select required value={link.successor_id} onChange={(value) => setLink((current) => ({ ...current, successor_id: value }))} options={options.filter((option) => option.value !== link.predecessor_id)} placeholder="Choose…" /></label>
          <label className={labelClass}>Gap (days)<input type="number" step={1} value={link.lag_days} onChange={(event) => setLink((current) => ({ ...current, lag_days: event.target.value }))} className={inputClass} /></label>
          <button type="submit" disabled={action.busy} className={primaryButtonClass}>Add link</button>
        </form>}
        {(schedule.data?.links.length ?? 0) === 0 ? <Empty>No links yet.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-left">
          <thead><tr><th className={thClass}>Finishes first</th><th className={thClass}>Then starts</th><th className={thClass}>Gap</th><th className={thClass} /></tr></thead>
          <tbody>{linkRows.map((item) => <tr key={item.id} className="border-t border-slate-100">
            <td className={tdClass}>{names.get(item.predecessor_id) ?? "—"}</td>
            <td className={tdClass}>{names.get(item.successor_id) ?? "—"}</td>
            <td className={tdClass}>{item.lag_days} days</td>
            <td className={`${tdClass} text-right`}>{can("schedule_activities.edit") && <button type="button" className="text-xs font-bold text-red-600" onClick={() => void removeLink(item.id)}>Remove</button>}</td>
          </tr>)}</tbody>
        </table></div>}
        <Pagination {...linkPaging} />
      </Panel>}
    </>}
    {editing && <ActivityDialog projectId={selectedProjectId} activity={editing} wbs={refs.options("wbs")} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void schedule.reload(); }} />}
  </ModuleFrame>;
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "red" }) {
  return <article className="rounded-md border border-slate-200 bg-white px-3 py-2.5 shadow-sm"><small className="block text-xs font-semibold text-slate-500">{label}</small><strong className={`font-display text-xl font-extrabold ${tone === "red" ? "text-rose-700" : "text-[#173b63]"}`}>{value}</strong></article>;
}

function ActivityDialog({ projectId, activity, wbs, onClose, onSaved }: { projectId: string; activity: Partial<ScheduleActivity>; wbs: Array<{ value: string; label: string }>; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    title: activity.title ?? "", start_date: activity.start_date?.slice(0, 10) ?? "", finish_date: activity.finish_date?.slice(0, 10) ?? "",
    percent_complete: String(activity.percent_complete ?? 0), responsible: activity.responsible ?? "", status: activity.status ?? "Not started", wbs_node_id: activity.wbs_node_id ?? ""
  });
  const action = useAction();
  const linked = Boolean(activity.percent_from_work_orders);
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (form.finish_date < form.start_date) { action.setError("Finish must be on or after start."); return; }
    const input = { title: form.title, start_date: form.start_date, finish_date: form.finish_date, ...(linked ? {} : { percent_complete: Number(form.percent_complete) || 0 }), responsible: form.responsible || null, status: form.status, wbs_node_id: form.wbs_node_id || null };
    const api = entityApi("schedule_activities");
    if (await action.run(() => activity.id ? api.update(projectId, activity.id, input) : api.create(projectId, input))) onSaved();
  }
  return <Dialog title={activity.id ? "Edit activity" : "Add activity"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}>Activity<input autoFocus required value={form.title} onChange={(event) => set("title")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Start<input type="date" required value={form.start_date} onChange={(event) => set("start_date")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Finish<input type="date" required value={form.finish_date} onChange={(event) => set("finish_date")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>% complete<input type="number" min={0} max={100} disabled={linked} value={form.percent_complete} onChange={(event) => set("percent_complete")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Status<Select value={form.status} onChange={set("status")} options={activityStatuses.map((value) => ({ value, label: value }))} /></label>
      <label className={labelClass}>Responsible<input value={form.responsible} onChange={(event) => set("responsible")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>WBS item<Select value={form.wbs_node_id} onChange={set("wbs_node_id")} options={wbs} placeholder="Not linked" /></label>
    </div>
    <Hint>{linked
      ? `% complete is worked out from the ${activity.work_orders} work order${activity.work_orders === 1 ? "" : "s"} linked to this activity, using their approved daily logs.`
      : "Type % complete by hand, or link work orders to this activity (Work Orders → Edit → Schedule activity) and it will be worked out from their approved daily logs."}</Hint>
  </Dialog>;
}
