import { useEffect, useState, type FormEvent } from "react";
import { CalendarDays, ClipboardList, Link2, Plus, Trash2 } from "lucide-react";
import { api, ApiError, HOLD_POINT_TYPES, LINK_TYPE_LABELS, type ActivityInput, type ActivityRecord, type ActivityResource, type ActivityResourceType, type HoldPointInput, type LinkType, type TreeRecord } from "../../lib/api";
import { suggestWbs } from "../../lib/wbs-match";
import { useRefs } from "./modules/refs";
import { Dialog, Empty, Hint, ModuleFrame, Notice, Pagination, Panel, Pill, ProgressBar, Select, TabBar, TableToolbar, day, takeRemembered, today, inputClass, labelClass, linkButtonClass, primaryButtonClass, tdClass, thClass, useAction, useLoader, usePage } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

const DAY = 86_400_000;
const toTime = (value: string | null | undefined) => value ? new Date(`${value.slice(0, 10)}T00:00:00Z`).getTime() : NaN;
const activityStatuses = ["Not started", "In progress", "On hold", "Completed", "Cancelled"];
const views = ["Activity register", "Gantt chart", "Links between activities"];
const resourceTypes: Array<{ value: ActivityResourceType; label: string; unit: string }> = [
  { value: "labour", label: "Labour", unit: "man-days" }, { value: "equipment", label: "Equipment", unit: "days" }, { value: "material", label: "Material", unit: "" }
];
const linkTypes = Object.keys(LINK_TYPE_LABELS) as LinkType[];
const linkWording: Record<LinkType, [string, string]> = {
  FS: ["This activity must finish…", "…before this one can start"],
  SS: ["This activity must start…", "…before this one can start"],
  FF: ["This activity must finish…", "…before this one can finish"],
  SF: ["This activity must start…", "…before this one can finish"]
};
const lagText = (days: number) => days === 0 ? "None" : days > 0 ? `${days} d lag` : `${-days} d lead`;
const readinessTone =(value: string) => value === "Ready to start" || value === "Done" ? "green" : value.startsWith("Waiting") || value === "On hold" ? "amber" : value === "Cancelled" ? undefined : "blue";

const isoWeekday = (value: string) => ((new Date(`${value}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const shift = (value: string, days: number) => new Date(toTime(value) + days * DAY).toISOString().slice(0, 10);
function previewFinish(start: string, duration: number, workDays: number[]) {
  if (!start) return "";
  const working = new Set(workDays.length ? workDays : [1, 2, 3, 4, 5, 6]);
  let current = start;
  while (!working.has(isoWeekday(current))) current = shift(current, 1);
  for (let counted = 1; counted < duration;) { current = shift(current, 1); if (working.has(isoWeekday(current))) counted += 1; }
  return current;
}

type Editing = { id?: string; wbs_node_id?: string };

export function PlanningSchedule({ projectLabel, selectedProjectId, can }: ModulePageProps) {
  const schedule = useLoader(() => selectedProjectId ? api.getSchedule(selectedProjectId) : Promise.resolve(null), [selectedProjectId], null);
  const register = useLoader(() => selectedProjectId ? api.listActivities(selectedProjectId) : Promise.resolve([] as ActivityRecord[]), [selectedProjectId], [] as ActivityRecord[]);
  const refs = useRefs(selectedProjectId, ["wbs", "locations"]);
  const action = useAction();
  const [editing, setEditing] = useState<Editing | null>(() => {
    const wbsNodeId = takeRemembered("planning.newActivityWbs");
    return wbsNodeId && can("schedule_activities.create") ? { wbs_node_id: wbsNodeId } : null;
  });
  const blankLink = { predecessor_id: "", successor_id: "", link_type: "FS" as LinkType, lag_days: "0", location_id: "" };
  const [link, setLink] = useState(blankLink);
  const [onlyCritical, setOnlyCritical] = useState(false);
  const [view, setView] = useState(views[0]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [wbsFilter, setWbsFilter] = useState("");
  const [onlyLate, setOnlyLate] = useState(false);

  const activities = schedule.data?.activities ?? [];
  const names = new Map(activities.map((activity) => [activity.id, `${activity.activity_code ? `${activity.activity_code} ` : ""}${activity.title}`]));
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

  const wbsRows = (refs.rows.wbs ?? []) as TreeRecord[];
  const wbsPath = wbsFilter ? wbsRows.find((row) => row.id === wbsFilter)?.path : undefined;
  const inWbs = (activity: ActivityRecord) => !wbsPath || Boolean(activity.wbs_node_id && wbsRows.some((row) => row.id === activity.wbs_node_id && (row.path === wbsPath || row.path.startsWith(`${wbsPath}.`))));
  const registerRows = register.data.filter((activity) => inWbs(activity)
    && (!statusFilter || activity.status === statusFilter)
    && (!onlyLate || activity.late)
    && `${activity.activity_code} ${activity.title} ${activity.wbs_code ?? ""} ${activity.location_name ?? ""} ${activity.responsible_name ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const { rows: registerPage, ...registerPaging } = usePage(registerRows, `${search}|${statusFilter}|${wbsFilter}|${onlyLate}`);
  const lateCount = register.data.filter((activity) => activity.late).length;

  function reload() { void schedule.reload(); void register.reload(); }

  async function addLink(event: FormEvent) {
    event.preventDefault();
    if (link.predecessor_id === link.successor_id) { action.setError("An activity cannot depend on itself."); return; }
    const input = { predecessor_id: link.predecessor_id, successor_id: link.successor_id, link_type: link.link_type, lag_days: Number(link.lag_days) || 0, ...(link.location_id ? { location_id: link.location_id } : {}) };
    if (await action.run(() => api.addScheduleLink(selectedProjectId, input), "Link added. Critical path recalculated.")) {
      setLink(blankLink); reload();
    }
  }
  async function changeLink(id: string, input: { link_type?: LinkType; lag_days?: number }) {
    if (await action.run(() => api.updateScheduleLink(selectedProjectId, id, input), "Link updated. Critical path recalculated.")) reload();
  }
  async function removeLink(id: string) {
    if (await action.run(() => api.deleteScheduleLink(selectedProjectId, id), "Link removed.") !== undefined) reload();
  }
  async function removeActivity(id: string, label: string) {
    if (!window.confirm(`Delete activity "${label}"? Its links and planned resources are removed too.`)) return;
    if (await action.run(() => api.deleteActivity(selectedProjectId, id), "Activity deleted.") !== undefined) reload();
  }

  const options = activities.map((activity) => ({ value: activity.id, label: names.get(activity.id) ?? activity.title }));

  return <ModuleFrame title="Planning & Schedule" description="Activities, links and the critical path." projectLabel={projectLabel} action={can("schedule_activities.create") ? "Add activity" : undefined} onAction={() => setEditing({})}>
    <Notice error={action.error ?? schedule.error ?? register.error} notice={action.notice} onClose={action.clear} />
    {schedule.data?.warning && <Notice error={schedule.data.warning} />}
    {!selectedProjectId ? <Panel title="Schedule" icon={CalendarDays}><Empty>Select a project first.</Empty></Panel> : <>
      <div className="grid gap-2 sm:grid-cols-4">
        <Stat label="Activities" value={`${register.data.length}`} />
        <Stat label="Late" value={`${lateCount}`} tone={lateCount ? "red" : undefined} onClick={() => { setView(views[0]); setOnlyLate(true); }} />
        <Stat label="On critical path" value={`${critical}`} tone="red" onClick={() => { setView("Gantt chart"); setOnlyCritical(true); }} />
        <Stat label="Forecast finish" value={day(schedule.data?.project_finish)} />
      </div>
      <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={views} active={view} onChange={setView} counts={{ "Activity register": register.data.length, "Links between activities": schedule.data?.links.length ?? 0 }} /></section>

      {view === "Activity register" && <Panel title="Activity register" icon={ClipboardList}>
        <div className="grid gap-2 p-3">
          <TableToolbar search={search} onSearch={setSearch} placeholder="Search ID, activity, WBS, location or person…" filterValue={statusFilter} onFilterChange={setStatusFilter} filterOptions={activityStatuses.map((value) => ({ value, label: value }))} filterLabel="All statuses" />
          <div className="flex flex-wrap items-center gap-3">
            <Select value={wbsFilter} onChange={setWbsFilter} options={refs.options("wbs")} placeholder="All WBS items" className="max-w-sm" />
            <label className="inline-flex items-center gap-1 text-xs text-slate-600"><input type="checkbox" checked={onlyLate} onChange={(event) => setOnlyLate(event.target.checked)} />Late only</label>
          </div>
        </div>
        {registerRows.length === 0 ? <Empty>{register.loading ? "Loading…" : register.data.length ? "No activities match." : "No activities yet."}</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[1180px] text-left">
          <thead><tr>{["ID", "Activity", "WBS", "Location", "Duration", "Planned", "Actual", "Progress", "Status", "Readiness", "Responsible", ""].map((heading, index) => <th key={index} className={thClass}>{heading}</th>)}</tr></thead>
          <tbody>{registerPage.map((activity) => <tr key={activity.id} className={`border-t border-slate-100 hover:bg-slate-50 ${activity.status === "Cancelled" ? "opacity-60" : ""}`}>
            <td className={`${tdClass} font-bold text-blue-700`}>{activity.activity_code}</td>
            <td className={tdClass}><span className={activity.status === "Cancelled" ? "line-through" : ""}>{activity.title}</span>{activity.resources > 0 && <small className="block text-[10px] text-slate-500">{activity.resources} planned resource{activity.resources === 1 ? "" : "s"}</small>}</td>
            <td className={tdClass}>{activity.wbs_code ? <span title={activity.wbs_name ?? ""}>{activity.wbs_code}</span> : <Pill tone="amber">Not in WBS</Pill>}</td>
            <td className={tdClass}>{activity.location_name ?? "—"}</td>
            <td className={tdClass}>{activity.duration_days === 0 ? "Milestone" : `${activity.duration_days} d`}</td>
            <td className={tdClass}><span className={activity.late ? "font-semibold text-rose-700" : ""}>{day(activity.start_date)} → {day(activity.finish_date)}</span></td>
            <td className={tdClass}>{activity.actual_start ? `${day(activity.actual_start)} → ${activity.actual_finish ? day(activity.actual_finish) : "…"}` : "—"}</td>
            <td className={tdClass}><ProgressBar value={activity.percent / 100} /></td>
            <td className={tdClass}><Pill>{activity.status}</Pill>{activity.late && <small className="mt-0.5 block text-[10px] font-bold text-rose-700">Late</small>}</td>
            <td className={tdClass}><span title={activity.waiting_on.length ? `Waiting on: ${activity.waiting_on.join(", ")}` : undefined}><Pill tone={readinessTone(activity.readiness)}>{activity.readiness}</Pill></span></td>
            <td className={tdClass}>{activity.responsible_name ?? "—"}</td>
            <td className={`${tdClass} text-right`}><div className="flex justify-end gap-3">
              {can("schedule_activities.edit") && <button type="button" className={linkButtonClass} onClick={() => setEditing({ id: activity.id })}>Edit</button>}
              {can("schedule_activities.delete") && <button type="button" aria-label="Delete activity" className="text-red-600" onClick={() => void removeActivity(activity.id, `${activity.activity_code} ${activity.title}`)}><Trash2 size={13} /></button>}
            </div></td>
          </tr>)}</tbody>
        </table></div>}
        <Pagination {...registerPaging} />
      </Panel>}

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
                <div className="min-w-0 flex-1"><p className={`truncate text-xs font-semibold ${cpm?.critical ? "text-rose-700" : "text-slate-800"}`}>{names.get(activity.id)}</p><p className="truncate text-[10px] text-slate-500">{day(activity.start_date)} → {day(activity.finish_date)} · {cpm ? cpm.totalFloat > 0 ? `${cpm.totalFloat}d float` : "no float" : "—"} · {Math.round(activity.percent_complete)}%{activity.percent_from_work_orders ? ` from ${activity.work_orders} work order${activity.work_orders === 1 ? "" : "s"}` : ""}{activity.wbs_label ? ` · ${activity.wbs_label}` : ""}</p></div>
                {can("schedule_activities.edit") && <button type="button" className={linkButtonClass} onClick={() => setEditing({ id: activity.id })}>Edit</button>}
                {can("schedule_activities.delete") && <button type="button" aria-label="Delete activity" className="text-red-600" onClick={() => void removeActivity(activity.id, names.get(activity.id) ?? activity.title)}><Trash2 size={13} /></button>}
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
        <div className="px-3 pt-3"><Hint>Links set the order of work. Finish to start is the usual case; start to start lets work overlap (e.g. plastering can start 2 days after blockwork starts). A positive gap is a lag (waiting time, e.g. curing); a negative gap is a lead (overlap). Gaps count working days. Restrict a link to a location when it only applies there. The critical path and forecast finish are worked out from these links.</Hint></div>
        {can("schedule_activities.edit") && activities.length > 1 && <form onSubmit={addLink} className="grid gap-3 border-b border-slate-100 p-3 sm:grid-cols-[1fr_170px_1fr_100px_180px_auto] sm:items-end">
          <label className={labelClass}>{linkWording[link.link_type][0]}<Select required value={link.predecessor_id} onChange={(value) => setLink((current) => ({ ...current, predecessor_id: value }))} options={options} placeholder="Choose…" /></label>
          <label className={labelClass}>Link type<Select value={link.link_type} onChange={(value) => setLink((current) => ({ ...current, link_type: value as LinkType }))} options={linkTypes.map((value) => ({ value, label: `${LINK_TYPE_LABELS[value]} (${value})` }))} /></label>
          <label className={labelClass}>{linkWording[link.link_type][1]}<Select required value={link.successor_id} onChange={(value) => setLink((current) => ({ ...current, successor_id: value }))} options={options.filter((option) => option.value !== link.predecessor_id)} placeholder="Choose…" /></label>
          <label className={labelClass}>Gap (days)<input type="number" step={1} min={-365} max={365} value={link.lag_days} onChange={(event) => setLink((current) => ({ ...current, lag_days: event.target.value }))} className={inputClass} /></label>
          <label className={labelClass}>Only at location<Select value={link.location_id} onChange={(value) => setLink((current) => ({ ...current, location_id: value }))} options={refs.options("locations")} placeholder="Automatic" /></label>
          <button type="submit" disabled={action.busy} className={primaryButtonClass}>Add link</button>
        </form>}
        {(schedule.data?.links.length ?? 0) === 0 ? <Empty>No links yet.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[820px] text-left">
          <thead><tr>{["Predecessor", "Type", "Successor", "Gap", "Location", ""].map((heading, index) => <th key={index} className={thClass}>{heading}</th>)}</tr></thead>
          <tbody>{linkRows.map((item) => <tr key={item.id} className="border-t border-slate-100">
            <td className={tdClass}>{names.get(item.predecessor_id) ?? "—"}</td>
            <td className={tdClass}>{can("schedule_activities.edit")
              ? <Select value={item.link_type} onChange={(value) => void changeLink(item.id, { link_type: value as LinkType })} options={linkTypes.map((value) => ({ value, label: `${value} — ${LINK_TYPE_LABELS[value]}` }))} className="w-48" />
              : <span title={LINK_TYPE_LABELS[item.link_type]}>{item.link_type}</span>}</td>
            <td className={tdClass}>{names.get(item.successor_id) ?? "—"}</td>
            <td className={tdClass}>{can("schedule_activities.edit")
              ? <input key={`${item.id}:${item.lag_days}`} type="number" step={1} min={-365} max={365} defaultValue={item.lag_days} title={lagText(item.lag_days)} className={`${inputClass} w-20`}
                  onBlur={(event) => { const next = Number(event.target.value) || 0; if (next !== item.lag_days) void changeLink(item.id, { lag_days: next }); }} />
              : lagText(item.lag_days)}</td>
            <td className={tdClass}>{item.location_name ?? "All"}</td>
            <td className={`${tdClass} text-right`}>{can("schedule_activities.edit") && <button type="button" className="text-xs font-bold text-red-600" onClick={() => void removeLink(item.id)}>Remove</button>}</td>
          </tr>)}</tbody>
        </table></div>}
        <Pagination {...linkPaging} />
      </Panel>}
    </>}
    {editing && <ActivityDialog projectId={selectedProjectId} editing={editing} canEdit={can("schedule_activities.edit")} onClose={() => setEditing(null)} onSaved={(message) => { setEditing(null); action.setNotice(message); reload(); }} />}
  </ModuleFrame>;
}

function Stat({ label, value, tone, onClick }: { label: string; value: string; tone?: "red"; onClick?: () => void }) {
  const className = `rounded-md border border-slate-200 bg-white px-3 py-2.5 text-left shadow-sm ${onClick ? "transition hover:border-blue-300" : ""}`;
  const content = <><small className="block text-xs font-semibold text-slate-500">{label}</small><strong className={`font-display text-xl font-extrabold ${tone === "red" ? "text-rose-700" : "text-[#173b63]"}`}>{value}</strong></>;
  return onClick ? <button type="button" onClick={onClick} className={className}>{content}</button> : <article className={className}>{content}</article>;
}

type ResourceRow = Omit<ActivityResource, "id" | "resource_name">;

export function ActivityDialog({ projectId, editing, canEdit, onClose, onSaved }: { projectId: string; editing: Editing; canEdit: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const refs = useRefs(projectId, ["wbs", "locations", "members", "trades", "equipment", "materials"]);
  const settings = useLoader(() => api.getProjectSettings(projectId), [projectId], null);
  const existing = useLoader(() => editing.id ? api.getActivity(projectId, editing.id) : Promise.resolve(null), [projectId, editing.id], null as ActivityRecord | null);
  const action = useAction();
  const [form, setForm] = useState({
    activity_code: "", title: "", description: "", wbs_node_id: editing.wbs_node_id ?? "", location_id: "", start_date: today(), duration_days: "5",
    actual_start: "", actual_finish: "", percent_complete: "0", responsible_user_id: "", status: "Not started"
  });
  const [resources, setResources] = useState<ResourceRow[]>([]);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{ blockers: string[]; canOverride: boolean } | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [hold, setHold] = useState<HoldPointInput>({ type: "Inspection", description: "", required_for: "start", due_date: null });
  const [wbsMode, setWbsMode] = useState<"auto" | "manual">(editing.wbs_node_id || editing.id ? "manual" : "auto");
  const [showMore, setShowMore] = useState(Boolean(editing.id));
  const record = existing.data;

  useEffect(() => {
    if (!record || loadedId === record.id) return;
    setLoadedId(record.id);
    setForm({
      activity_code: record.activity_code, title: record.title, description: record.description ?? "", wbs_node_id: record.wbs_node_id ?? "", location_id: record.location_id ?? "",
      start_date: record.start_date, duration_days: String(record.duration_days), actual_start: record.actual_start ?? "", actual_finish: record.actual_finish ?? "",
      percent_complete: String(record.percent_complete ?? 0), responsible_user_id: record.responsible_user_id ?? "", status: record.status
    });
    setResources((record.resource_lines ?? []).map(({ resource_type, resource_id, description, quantity, unit }) => ({ resource_type, resource_id, description: description ?? "", quantity: Number(quantity), unit })));
  }, [record, loadedId]);

  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const fromWorkOrders = (record?.work_orders ?? 0) > 0;
  const wbs = (refs.rows.wbs ?? []) as TreeRecord[];
  const locations = (refs.rows.locations ?? []) as TreeRecord[];
  const chosenWbs = wbs.find((row) => row.id === form.wbs_node_id);
  const covered = locations.filter((row) => (chosenWbs?.location_ids ?? []).includes(row.id));
  const locationOptions = locations
    .filter((row) => covered.length === 0 || covered.some((area) => row.path === area.path || row.path.startsWith(`${area.path}.`)))
    .map((row) => ({ value: row.id, label: `${row.code} — ${row.name}` }));
  const wbsOptions = wbs.filter((row) => (row.status !== "Cancelled" && row.type !== "phase") || row.id === form.wbs_node_id).map((row) => ({ value: row.id, label: `${row.code} — ${row.name}` }));
  const finish = previewFinish(form.start_date, Number(form.duration_days) || 0, settings.data?.work_days ?? []);
  const locationPath = locations.find((row) => row.id === form.location_id)?.path ?? null;
  const suggested = suggestWbs(form.title, wbs, locationPath, locations);

  useEffect(() => {
    if (wbsMode !== "auto") return;
    const next = suggested?.id ?? "";
    setForm((current) => current.wbs_node_id === next ? current : { ...current, wbs_node_id: next });
  }, [wbsMode, suggested?.id]);
  const optionsFor = (type: ActivityResourceType) => refs.options(type === "labour" ? "trades" : type === "equipment" ? "equipment" : "materials");

  function updateResource(index: number, patch: Partial<ResourceRow>) {
    setResources((current) => current.map((row, position) => position === index ? { ...row, ...patch } : row));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: ActivityInput = {
      ...(blocked?.canOverride && overrideReason.trim() ? { override_reason: overrideReason.trim() } : {}),
      ...(form.activity_code.trim() && form.activity_code.trim() !== record?.activity_code ? { activity_code: form.activity_code.trim() } : {}),
      title: form.title.trim(), description: form.description.trim(), wbs_node_id: form.wbs_node_id || null, location_id: form.location_id || null,
      start_date: form.start_date, duration_days: Number(form.duration_days) || 0, actual_start: form.actual_start || null, actual_finish: form.actual_finish || null,
      ...(fromWorkOrders ? {} : { percent_complete: Number(form.percent_complete) || 0 }),
      responsible_user_id: form.responsible_user_id || null, status: form.status,
      resources: resources.filter((row) => row.resource_id || row.description.trim()).map((row) => ({ ...row, description: row.description.trim(), unit: row.unit?.trim() || null }))
    };
    const saved = await action.run(async () => {
      try {
        return await (editing.id ? api.updateActivity(projectId, editing.id, input) : api.createActivity(projectId, input));
      } catch (reason) {
        const blockers = reason instanceof ApiError && Array.isArray(reason.body?.blockers) ? reason.body.blockers as string[] : null;
        if (blockers) setBlocked({ blockers, canOverride: Boolean(reason instanceof ApiError && reason.body?.can_override) });
        throw reason;
      }
    });
    if (saved) onSaved(`${saved.activity_code} ${editing.id ? "saved" : "added"}.${input.override_reason ? " Override recorded in the history." : ""}`);
  }

  async function holdAction(work: () => Promise<unknown>) {
    if (await action.run(work) !== undefined) { setBlocked(null); void existing.reload(); }
  }
  async function addHold() {
    if (!editing.id || !hold.description.trim()) return;
    await holdAction(() => api.addHoldPoint(projectId, editing.id!, { ...hold, description: hold.description.trim(), due_date: hold.due_date || null }));
    setHold((current) => ({ ...current, description: "", due_date: null }));
  }

  if (editing.id && !record) return <Dialog title="Edit activity" onClose={onClose} onSubmit={(event) => event.preventDefault()} busy><p className="text-sm text-slate-500">{existing.error ?? "Loading…"}</p></Dialog>;

  return <Dialog title={record ? `Edit ${record.activity_code}` : "Add activity"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error} wide>
    <div className="grid gap-4">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Activity</legend>
        <label className={`${labelClass} sm:col-span-2`}>Activity name<input autoFocus required value={form.title} onChange={(event) => set("title")(event.target.value)} placeholder="e.g. Foundation concreting Block A" className={inputClass} /></label>
        <div className={labelClass}>
          <span>Work package (WBS){wbsMode === "auto" && form.wbs_node_id && <span className="ml-1 rounded bg-emerald-100 px-1.5 text-[10px] font-bold text-emerald-700">AUTO</span>}</span>
          <Select required value={form.wbs_node_id} onChange={(value) => { setWbsMode("manual"); setForm((current) => ({ ...current, wbs_node_id: value, location_id: "" })); }} options={wbsOptions} placeholder={wbsMode === "auto" ? "Type the name — it is matched automatically" : "Choose a work package"} />
          {refs.rows.wbs && wbsOptions.length === 0 && <small className="text-[11px] font-semibold text-amber-700">Set up the WBS first (WBS & Work Packages tab).</small>}
          {wbsMode === "auto" && form.wbs_node_id && <small className="text-[11px] font-normal text-slate-500">Matched from the activity name. Pick another if it's wrong.</small>}
          {wbsMode === "manual" && !form.wbs_node_id && suggested && <button type="button" className="text-left text-[11px] font-bold text-blue-700" onClick={() => setWbsMode("auto")}>Use suggested: {suggested.code} — {suggested.name}</button>}
        </div>
        <label className={labelClass}>Location<Select value={form.location_id} onChange={set("location_id")} options={locationOptions} placeholder={covered.length ? "Choose a covered location" : "Not set"} /></label>
        {showMore && <>
          <label className={labelClass}>Activity ID<input value={form.activity_code} onChange={(event) => set("activity_code")(event.target.value)} pattern="[A-Za-z0-9._\-]{1,40}" placeholder="Automatic (A-0001)" className={inputClass} /></label>
          <label className={labelClass}>Responsible<Select value={form.responsible_user_id} onChange={set("responsible_user_id")} options={refs.options("members")} placeholder={record?.responsible_name && !record.responsible_user_id ? `${record.responsible_name} (not a member)` : "Not set"} /></label>
          <label className={`${labelClass} sm:col-span-2`}>Notes<textarea rows={2} value={form.description} onChange={(event) => set("description")(event.target.value)} className={inputClass} /></label>
        </>}
      </fieldset>

      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Plan</legend>
        <label className={labelClass}>Planned start<input type="date" required value={form.start_date} onChange={(event) => set("start_date")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Duration (working days)<input type="number" required min={0} max={3650} value={form.duration_days} onChange={(event) => set("duration_days")(event.target.value)} className={inputClass} /></label>
        <div className={labelClass}>Planned finish<span className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-normal text-slate-700">{finish ? day(finish) : "—"}{Number(form.duration_days) === 0 ? " (milestone)" : ""}</span></div>
        <p className="text-xs text-slate-500 sm:col-span-3">Finish is counted in working days (set in Project settings).</p>
      </fieldset>

      <button type="button" className="justify-self-start text-xs font-bold text-blue-700" onClick={() => setShowMore((current) => !current)}>
        {showMore ? "− Fewer details" : "+ More details (ID, responsible, status, resources)"}
      </button>

      {showMore && <>
      <fieldset className="grid gap-3 sm:grid-cols-4">
        <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Execution</legend>
        <label className={labelClass}>Status<Select value={form.status} onChange={set("status")} options={activityStatuses.map((value) => ({ value, label: value }))} /></label>
        <label className={labelClass}>Actual start<input type="date" max={today()} value={form.actual_start} onChange={(event) => set("actual_start")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Actual finish<input type="date" max={today()} min={form.actual_start || undefined} disabled={!form.actual_start} value={form.actual_finish} onChange={(event) => set("actual_finish")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>% complete<input type="number" min={0} max={100} disabled={fromWorkOrders || form.status === "Completed"} value={form.status === "Completed" && !fromWorkOrders ? "100" : form.percent_complete} onChange={(event) => set("percent_complete")(event.target.value)} className={inputClass} /></label>
        <p className="text-xs text-slate-500 sm:col-span-4">{fromWorkOrders
          ? `Progress comes from the ${record?.work_orders} linked work order${record?.work_orders === 1 ? "" : "s"} (approved daily logs). `
          : "Link work orders to this activity to calculate progress from approved daily logs. "}
          Setting In progress fills in the actual start as today; Completed fills in the actual finish. Entering an actual finish marks the activity Completed.</p>
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Planned resources</legend>
        {resources.length === 0 ? <p className="text-xs text-slate-500">No resources planned. They are optional.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left">
          <thead><tr>{["Type", "Resource", "Quantity", "Unit", ""].map((heading, index) => <th key={index} className={thClass}>{heading}</th>)}</tr></thead>
          <tbody>{resources.map((row, index) => <tr key={index} className="border-t border-slate-100">
            <td className={tdClass}>{resourceTypes.find((type) => type.value === row.resource_type)?.label}</td>
            <td className={tdClass}>{optionsFor(row.resource_type).length > 0
              ? <Select value={row.resource_id ?? ""} onChange={(value) => updateResource(index, { resource_id: value || null })} options={optionsFor(row.resource_type)} placeholder="Choose…" />
              : <input value={row.description} onChange={(event) => updateResource(index, { description: event.target.value })} placeholder="Describe" className={inputClass} />}</td>
            <td className={tdClass}><input type="number" min={0} step="any" value={row.quantity} onChange={(event) => updateResource(index, { quantity: Number(event.target.value) })} className={`${inputClass} w-28`} /></td>
            <td className={tdClass}><input value={row.unit ?? ""} onChange={(event) => updateResource(index, { unit: event.target.value })} className={`${inputClass} w-28`} /></td>
            <td className={`${tdClass} text-right`}><button type="button" aria-label="Remove resource" className="text-red-600" onClick={() => setResources((current) => current.filter((_, position) => position !== index))}><Trash2 size={13} /></button></td>
          </tr>)}</tbody>
        </table></div>}
        <div className="flex flex-wrap gap-3">{resourceTypes.map((type) => <button key={type.value} type="button" className="inline-flex items-center gap-1 text-xs font-bold text-blue-700" onClick={() => setResources((current) => [...current, { resource_type: type.value, resource_id: null, description: "", quantity: 1, unit: type.unit || null }])}><Plus size={12} />{type.label}</button>)}</div>
      </fieldset>
      </>}

      {record && <fieldset className="grid gap-2">
        <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Links</legend>
        {(record.links ?? []).length === 0 ? <p className="text-xs text-slate-500">No links. Add them under “Links between activities”.</p> : <ul className="grid gap-1 text-xs text-slate-700">
          {(record.links ?? []).map((item) => <li key={item.id} className="flex flex-wrap items-center gap-2">
            <Pill tone={item.direction === "predecessor" ? "amber" : "blue"}>{item.direction === "predecessor" ? "Depends on" : "Leads to"}</Pill>
            <span className="font-semibold">{item.activity_label}</span>
            <span className="text-slate-500">{LINK_TYPE_LABELS[item.link_type]} · {lagText(item.lag_days)}{item.location_name ? ` · at ${item.location_name}` : ""} · {item.activity_status}</span>
          </li>)}
        </ul>}
      </fieldset>}

      {record && <fieldset className="grid gap-2">
        <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Hold points</legend>
        <p className="text-xs text-slate-500">An open hold point stops the activity from starting (or finishing) until it is cleared, e.g. a formwork inspection before concreting.</p>
        {(record.hold_points ?? []).length > 0 && <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left">
          <thead><tr>{["Type", "Description", "Blocks", "Due", "Status", ""].map((heading, index) => <th key={index} className={thClass}>{heading}</th>)}</tr></thead>
          <tbody>{(record.hold_points ?? []).map((point) => <tr key={point.id} className="border-t border-slate-100">
            <td className={tdClass}>{point.type}</td>
            <td className={tdClass}>{point.description}{point.source_title && <small className="block text-[10px] text-slate-500">Clears with: {point.source_title}</small>}{point.work_order_code && <small className="block text-[10px] text-slate-500">From work order {point.work_order_code}</small>}</td>
            <td className={tdClass}>{point.required_for === "finish" ? "Finish" : "Start"}</td>
            <td className={tdClass}>{day(point.due_date)}</td>
            <td className={tdClass}><Pill tone={point.status === "Open" ? "amber" : "green"}>{point.status}</Pill></td>
            <td className={`${tdClass} text-right`}>{canEdit && !point.work_order_id && <div className="flex justify-end gap-3">
              <button type="button" className={linkButtonClass} onClick={() => void holdAction(() => api.setHoldPoint(projectId, point.id, point.status === "Open" ? "clear" : "reopen"))}>{point.status === "Open" ? "Clear" : "Reopen"}</button>
              <button type="button" aria-label="Remove hold point" className="text-red-600" onClick={() => { if (window.confirm("Remove this hold point?")) void holdAction(() => api.deleteHoldPoint(projectId, point.id)); }}><Trash2 size={13} /></button>
            </div>}</td>
          </tr>)}</tbody>
        </table></div>}
        {canEdit && <div className="grid gap-2 sm:grid-cols-[140px_1fr_110px_150px_auto] sm:items-end">
          <label className={labelClass}>Type<Select value={hold.type} onChange={(value) => setHold((current) => ({ ...current, type: value as HoldPointInput["type"] }))} options={HOLD_POINT_TYPES.map((value) => ({ value, label: value }))} /></label>
          <label className={labelClass}>Description<input value={hold.description} onChange={(event) => setHold((current) => ({ ...current, description: event.target.value }))} placeholder="e.g. Rebar inspection by consultant" className={inputClass} /></label>
          <label className={labelClass}>Blocks<Select value={hold.required_for} onChange={(value) => setHold((current) => ({ ...current, required_for: value as "start" | "finish" }))} options={[{ value: "start", label: "Start" }, { value: "finish", label: "Finish" }]} /></label>
          <label className={labelClass}>Due<input type="date" value={hold.due_date ?? ""} onChange={(event) => setHold((current) => ({ ...current, due_date: event.target.value || null }))} className={inputClass} /></label>
          <button type="button" disabled={action.busy || !hold.description.trim()} className={primaryButtonClass} onClick={() => void addHold()}>Add</button>
        </div>}
      </fieldset>}

      {blocked && <div className="grid gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        <strong>This activity cannot {form.actual_finish && !record?.actual_finish ? "finish" : "start"} yet:</strong>
        <ul className="list-disc pl-5 text-xs">{blocked.blockers.map((text) => <li key={text}>{text}</li>)}</ul>
        {blocked.canOverride
          ? <label className={labelClass}>Override reason (recorded in the history)<textarea rows={2} required minLength={5} value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} placeholder="Why is it safe to proceed?" className={inputClass} /></label>
          : <p className="text-xs">Clear the items above first, or ask someone with schedule approval rights to override.</p>}
      </div>}
    </div>
  </Dialog>;
}
