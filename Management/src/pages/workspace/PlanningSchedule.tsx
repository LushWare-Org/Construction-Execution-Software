import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CalendarDays, Check, ClipboardList, Clock, FileSpreadsheet, Link2, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { ImportPage, findBy, toDate, toNumber, type ImportRow } from "./modules/importer";
import { api, ApiError, HOLD_POINT_TYPES, LINK_TYPE_LABELS, type ActivityInput, type ActivityRecord, type ActivityResource, type ActivityResourceType, type HoldPointInput, type LinkType, type TreeRecord } from "../../lib/api";
import { suggestWbs } from "../../lib/wbs-match";
import { useRefs } from "./modules/refs";
import { ApplySequenceDialog, BlockerList, ReadinessToggle, readinessLabels, useExpanded } from "./modules/readiness";
import { Dialog, Empty, FieldGroup, FilterChips, FormTabs, ModuleFrame, MoreOptions, Req, Notice, Pagination, Panel, Pill, ProgressBar, iconButtonClass, SearchToolbar, Select, TabBar, dangerButtonClass, day, takeRemembered, today, inputClass, labelClass, linkButtonClass, primaryButtonClass, secondaryButtonClass, tdClass, thClass, useAction, useLoader, usePage } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

const DAY = 86_400_000;
const toTime = (value: string | null | undefined) => value ? new Date(`${value.slice(0, 10)}T00:00:00Z`).getTime() : NaN;
const activityStatuses = ["Not started", "In progress", "On hold", "Completed", "Cancelled"];
const views = ["Activities", "Timeline", "Order of work"];
const hatched = "repeating-linear-gradient(135deg, rgb(245 158 11 / 0.55) 0 4px, rgb(245 158 11 / 0.2) 4px 8px)";
const LATE = "__late";
const CRITICAL = "__critical";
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
const lagText = (days: number) => days === 0 ? "no wait" : days > 0 ? `wait ${days} d` : `${-days} d overlap`;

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

function ActivityImport({ projectId, existing, wbs, locations, onClose, onDone }: { projectId: string; existing: ActivityRecord[]; wbs: TreeRecord[]; locations: TreeRecord[]; onClose: () => void; onDone: (added: number) => void }) {
  const known = useRef<Map<string, string> | null>(null);
  if (!known.current) {
    known.current = new Map();
    for (const activity of existing) { if (activity.activity_code) known.current.set(activity.activity_code.toLowerCase(), activity.id); known.current.set(activity.title.trim().toLowerCase(), activity.id); }
  }
  const packages = wbs.filter((row) => row.status !== "Cancelled") as unknown as Array<Record<string, unknown>>;
  const places = locations as unknown as Array<Record<string, unknown>>;
  function check(row: ImportRow) {
    if (!findBy(packages, row.wbs, "code", "name")) return `Work package "${row.wbs}" not found`;
    if (row.location && !findBy(places, row.location, "code", "name")) return `Location "${row.location}" not found`;
    if (!toDate(row.start_date)) return "Start date could not be read — use day/month/year";
    const days = toNumber(row.duration_days);
    if (days === undefined || days === null || days < 0) return "Days must be a number (0 for a milestone)";
    return null;
  }
  async function save(row: ImportRow) {
    const after = (row.after ?? "").split(/[;,]/).map((item) => item.trim()).filter(Boolean);
    const before = after.map((item) => ({ item, id: known.current!.get(item.toLowerCase()) }));
    const missing = before.filter((item) => !item.id).map((item) => item.item);
    if (missing.length) throw new Error(`"${missing.join(", ")}" not found — put the earlier activity higher up in the sheet`);
    const created = await api.createActivity(projectId, {
      ...(row.activity_code?.trim() ? { activity_code: row.activity_code.trim() } : {}),
      title: row.title.trim(), description: (row.description ?? "").trim(),
      wbs_node_id: String(findBy(packages, row.wbs, "code", "name")!.id),
      location_id: row.location ? String(findBy(places, row.location, "code", "name")!.id) : null,
      start_date: toDate(row.start_date)!, duration_days: Number(toNumber(row.duration_days)), status: "Not started", percent_complete: 0
    });
    known.current!.set(created.activity_code.toLowerCase(), created.id);
    known.current!.set(created.title.trim().toLowerCase(), created.id);
    for (const item of before) {
      try { await api.addScheduleLink(projectId, { predecessor_id: item.id!, successor_id: created.id, link_type: "FS", lag_days: 0 }); }
      catch (reason) { throw new Error(`Activity added, but it could not be linked after "${item.item}": ${(reason as Error).message}`); }
    }
    return created;
  }
  return <ImportPage title="Add activities from Excel" fileName="activities.csv" onClose={onClose} onDone={onDone} check={check} save={save}
    intro="One row per activity. If an activity can only start after another one, put that one higher up and name it in the &quot;After&quot; column — the link is made for you."
    fields={[
      { key: "activity_code", label: "ID", example: "A-100", help: "leave empty and one is given" },
      { key: "title", label: "Activity", required: true, example: "Pour ground floor slab" },
      { key: "wbs", label: "Work package", required: true, example: "1.3", help: "code or name from Work breakdown" },
      { key: "start_date", label: "Start", required: true, example: "01/03/2027" },
      { key: "duration_days", label: "Days", required: true, example: "3", help: "working days; 0 = milestone" },
      { key: "after", label: "After", example: "A-090", help: "ID or name of the activity that must finish first; several with ;" },
      { key: "location", label: "Location", example: "B1-L0", help: "code or name from Locations" },
      { key: "description", label: "Notes" }
    ]} />;
}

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
  const [readinessFilter, setReadinessFilter] = useState(() => takeRemembered("planning.readiness") ?? "");
  const [sortBy, setSortBy] = useState<"start" | "sequence">("start");
  const [focus, setFocus] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [importing, setImporting] = useState(false);
  const expanded = useExpanded();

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
  const criticalIds = new Set(activities.filter((activity) => activity.cpm?.critical).map((activity) => activity.id));
  const registerRows = register.data.filter((activity) => inWbs(activity)
    && (!statusFilter || activity.status === statusFilter)
    && (!readinessFilter || (readinessFilter === CRITICAL ? criticalIds.has(activity.id) : activity.readiness === readinessFilter))
    && (!onlyLate || activity.late)
    && `${activity.activity_code} ${activity.title} ${activity.wbs_code ?? ""} ${activity.location_name ?? ""} ${activity.responsible_name ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  if (sortBy === "sequence") registerRows.sort((a, b) => (a.wbs_code ?? "~").localeCompare(b.wbs_code ?? "~", undefined, { numeric: true }) || a.sequence_rank - b.sequence_rank);
  const { rows: registerPage, ...registerPaging } = usePage(registerRows, `${search}|${statusFilter}|${readinessFilter}|${wbsFilter}|${onlyLate}|${sortBy}`);
  const lateCount = register.data.filter((activity) => activity.late).length;
  const countOf = (state: string) => register.data.filter((activity) => activity.readiness === state).length;
  const readinessById = new Map(register.data.map((activity) => [activity.id, activity]));
  const focusBefore = new Set((schedule.data?.links ?? []).filter((item) => item.successor_id === focus).map((item) => item.predecessor_id));
  const focusAfter = new Set((schedule.data?.links ?? []).filter((item) => item.predecessor_id === focus).map((item) => item.successor_id));
  const canEdit = can("schedule_activities.edit");
  const chipValue = onlyLate ? LATE : readinessFilter;
  function pickChip(value: string) {
    setView(views[0]);
    if (value === LATE) { setOnlyLate(true); setReadinessFilter(""); }
    else { setOnlyLate(false); setReadinessFilter(value); }
  }
  const open = (id: string) => { if (canEdit) setEditing({ id }); };

  function reload() { void schedule.reload(); void register.reload(); }

  async function afterSave(message: string) {
    setEditing(null);
    const before = new Map(register.data.map((activity) => [activity.id, activity.readiness]));
    let nowReady: string[] = [];
    try {
      const after = await api.listActivities(selectedProjectId);
      nowReady = after.filter((activity) => activity.readiness === "Ready to start" && before.get(activity.id)?.startsWith("Waiting")).map((activity) => `${activity.activity_code} ${activity.title}`);
    } catch { nowReady = []; }
    action.setNotice(nowReady.length ? `${message} Now ready to start: ${nowReady.join(", ")}.` : message);
    reload();
  }

  async function addLink(event: FormEvent) {
    event.preventDefault();
    if (link.predecessor_id === link.successor_id) { action.setError("An activity cannot depend on itself."); return; }
    const input = { predecessor_id: link.predecessor_id, successor_id: link.successor_id, link_type: link.link_type, lag_days: Number(link.lag_days) || 0, ...(link.location_id ? { location_id: link.location_id } : {}) };
    if (await action.run(() => api.addScheduleLink(selectedProjectId, input), "Link added. Dates and the critical path were recalculated.")) {
      setLink(blankLink); reload();
    }
  }
  async function changeLink(id: string, input: { link_type?: LinkType; lag_days?: number }) {
    if (await action.run(() => api.updateScheduleLink(selectedProjectId, id, input), "Link updated. Dates and the critical path were recalculated.")) reload();
  }
  async function removeLink(id: string) {
    if (await action.run(() => api.deleteScheduleLink(selectedProjectId, id), "Link removed.") !== undefined) reload();
  }

  const options = activities.map((activity) => ({ value: activity.id, label: names.get(activity.id) ?? activity.title }));

  if (editing && selectedProjectId) return <ActivityDialog projectId={selectedProjectId} editing={editing} canEdit={canEdit} canDelete={can("schedule_activities.delete")}
    onClose={() => { setEditing(null); reload(); }} onSaved={(message) => void afterSave(message)} onDeleted={(message) => { setEditing(null); action.setNotice(message); reload(); }} />;
  if (applying && selectedProjectId) return <ApplySequenceDialog projectId={selectedProjectId} packages={wbsRows.filter((row) => row.type !== "phase" && row.status !== "Cancelled").map((row) => ({ id: row.id, label: `${row.code} ${row.name}` }))} onClose={() => setApplying(false)}
    onApplied={(plan) => { setApplying(false); action.setNotice(`"${plan.template}" applied to ${plan.package}: ${plan.create} activit${plan.create === 1 ? "y" : "ies"} added, ${plan.new_links} link${plan.new_links === 1 ? "" : "s"}, ${plan.holds_added ?? 0} check${plan.holds_added === 1 ? "" : "s"}.`); reload(); }} />;
  if (importing && selectedProjectId) return <ActivityImport projectId={selectedProjectId} existing={register.data} wbs={wbsRows} locations={(refs.rows.locations ?? []) as TreeRecord[]} onClose={() => setImporting(false)}
    onDone={(added) => { setImporting(false); if (added) action.setNotice(`${added} activit${added === 1 ? "y" : "ies"} added. Dates and the critical path were worked out again.`); reload(); }} />;

  return <ModuleFrame title="Schedule" description="What gets done when, what each job waits for, and what can start." projectLabel={projectLabel} action={can("schedule_activities.create") ? "Add activity" : undefined} onAction={() => setEditing({})}>
    <Notice error={action.error ?? schedule.error ?? register.error} notice={action.notice} onClose={action.clear} />
    {schedule.data?.warning && <Notice error={schedule.data.warning} />}
    {!selectedProjectId ? <Panel title="Schedule" icon={CalendarDays}><Empty>Select a project first.</Empty></Panel> : <>
      <section className="rounded-xl border border-slate-200 bg-white"><TabBar tabs={views} active={view} onChange={setView} counts={{ [views[2]]: schedule.data?.links.length ?? 0 }} /></section>

      {view === views[0] && <Panel title="Activities" icon={ClipboardList}>
        <div className="grid gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <SearchToolbar value={search} onChange={setSearch} placeholder="Search activity, ID, work package, location or person" />
            {can("schedule_activities.create") && <button type="button" className={secondaryButtonClass} onClick={() => setImporting(true)}><FileSpreadsheet size={16} />Add many from Excel</button>}
          </div>
          <FilterChips label="Can it start?" value={chipValue} onChange={pickChip} options={[
            { value: "", label: "All", count: register.data.length },
            { value: "Ready to start", label: "Ready to start", count: countOf("Ready to start") },
            { value: "Waiting for predecessor", label: "Waiting for earlier work", count: countOf("Waiting for predecessor") },
            { value: "Waiting for material", label: "Waiting for material", count: countOf("Waiting for material") },
            { value: "Waiting for approval", label: "Waiting for a check", count: countOf("Waiting for approval") },
            { value: "In execution", label: "Under way", count: countOf("In execution") },
            { value: LATE, label: "Late", count: lateCount },
            { value: CRITICAL, label: "On the critical path", count: critical },
          ]} />
          <MoreOptions label="More filters and sorting" defaultOpen={Boolean(wbsFilter || statusFilter || sortBy !== "start")}>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className={labelClass}>Work package<Select value={wbsFilter} onChange={setWbsFilter} options={refs.options("wbs")} placeholder="All work packages" /></label>
              <label className={labelClass}>Status<Select value={statusFilter} onChange={setStatusFilter} options={activityStatuses.map((value) => ({ value, label: value }))} placeholder="Any status" /></label>
              <label className={labelClass}>Sort by<Select value={sortBy} onChange={(value) => setSortBy(value as "start" | "sequence")} options={[{ value: "start", label: "Planned start" }, { value: "sequence", label: "Order of work in each package" }]} /></label>
            </div>
          </MoreOptions>
        </div>
        {registerRows.length === 0 ? <Empty>{register.loading ? "Loading…" : register.data.length ? "No activities match." : "No activities yet. Press Add activity, or apply a standard sequence under Order of work."}</Empty> : <>
          <ul className="divide-y divide-slate-100 border-t border-slate-100 md:hidden">{registerPage.map((activity) => <li key={activity.id} className={`grid gap-2 px-4 py-4 ${activity.status === "Cancelled" ? "opacity-60" : ""}`}>
            <button type="button" disabled={!canEdit} onClick={() => open(activity.id)} className="grid gap-1 text-left">
              <span className="flex items-start justify-between gap-3"><span className="min-w-0"><strong className="block text-xs text-blue-700">{activity.activity_code}</strong><span className={`block text-base font-semibold text-slate-900 ${activity.status === "Cancelled" ? "line-through" : ""}`}>{activity.title}</span></span><Pill>{activity.status}</Pill></span>
              <span className={`text-sm ${activity.late ? "font-semibold text-rose-700" : "text-slate-600"}`}>{day(activity.start_date)} → {day(activity.finish_date)}{activity.late ? " · late" : ""}</span>
              <span className="text-xs text-slate-600">{[activity.wbs_code, activity.location_name, activity.responsible_name].filter(Boolean).join(" · ") || "Not in a work package"}</span>
            </button>
            <ProgressBar value={activity.percent / 100} />
            <ReadinessToggle row={activity} open={expanded.isOpen(activity.id)} onToggle={() => expanded.toggle(activity.id)} />
            {expanded.isOpen(activity.id) && <BlockerList row={activity} />}
          </li>)}</ul>
          <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[900px] text-left">
            <thead><tr>{["Activity", "When", "Progress", "Status", "Can it start?", "Actions"].map((heading, index) => <th key={index} className={`${thClass} ${heading === "Actions" ? "text-right" : ""}`}>{heading}</th>)}</tr></thead>
            <tbody>{registerPage.map((activity) => <Fragment key={activity.id}><tr onClick={() => open(activity.id)} className={`border-t border-slate-100 hover:bg-slate-50 ${canEdit ? "cursor-pointer" : ""} ${activity.status === "Cancelled" ? "opacity-60" : ""}`}>
              <td className={`${tdClass} min-w-64`}>
                <span className="text-xs font-semibold text-blue-700">{activity.activity_code}{activity.sequence_no ? ` · step ${activity.sequence_no}` : ""}</span>
                <span className={`block font-semibold text-slate-900 ${activity.status === "Cancelled" ? "line-through" : ""}`}>{activity.title}</span>
                <small className="block text-xs text-slate-600">{activity.wbs_code ? <span title={activity.wbs_name ?? ""}>{activity.wbs_code}</span> : <span className="font-semibold text-amber-700">Not in a work package</span>}{activity.location_name ? ` · ${activity.location_name}` : ""}{activity.responsible_name ? ` · ${activity.responsible_name}` : ""}</small>
              </td>
              <td className={`${tdClass} whitespace-nowrap`}><span className={activity.late ? "font-semibold text-rose-700" : ""}>{day(activity.start_date)} → {day(activity.finish_date)}</span>
                <small className="block text-xs text-slate-600">{activity.duration_days === 0 ? "Milestone" : `${activity.duration_days} working days`}{activity.actual_start ? ` · started ${day(activity.actual_start)}` : ""}</small></td>
              <td className={tdClass}><ProgressBar value={activity.percent / 100} /></td>
              <td className={tdClass}><Pill>{activity.status}</Pill>{activity.late && <small className="mt-0.5 block text-xs font-bold text-rose-700">Late</small>}</td>
              <td className={tdClass}><ReadinessToggle row={activity} open={expanded.isOpen(activity.id)} onToggle={() => expanded.toggle(activity.id)} /></td>
              <td className={`${tdClass} text-right`}>{canEdit && <button type="button" className={`${iconButtonClass} ml-auto`} title="Edit" aria-label="Edit" onClick={(event) => { event.stopPropagation(); open(activity.id); }}><Pencil size={15} /></button>}</td>
            </tr>
            {expanded.isOpen(activity.id) && <tr><td colSpan={6} className="px-4 pb-3"><BlockerList row={activity} /></td></tr>}
            </Fragment>)}</tbody>
          </table></div>
        </>}
        <Pagination {...registerPaging} />
      </Panel>}

      {view === views[1] && <Panel title="Timeline" icon={CalendarDays}>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-slate-100 px-4 py-3 text-sm text-slate-600">
          <span className="inline-flex items-center gap-1.5"><i className="h-3 w-6 rounded bg-rose-500" />Critical — no spare time</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-3 w-6 rounded bg-blue-500" />Has spare time</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-2 w-6 rounded bg-slate-300" />Spare time</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-3 w-6 rounded" style={{ background: hatched }} />Cannot start yet</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-4 w-0.5 bg-amber-500" />Today</span>
          <span>Forecast finish <strong className="text-slate-900">{day(schedule.data?.project_finish)}</strong></span>
          <label className="ml-auto inline-flex min-h-10 items-center gap-2 font-semibold text-slate-700"><input type="checkbox" checked={onlyCritical} onChange={(event) => setOnlyCritical(event.target.checked)} />Only critical work</label>
        </div>
        <p className="border-b border-slate-100 px-4 py-2 text-sm text-slate-600">Tap an activity to highlight the work before and after it.</p>
        {shown.length === 0 ? <Empty>{schedule.loading ? "Loading…" : "No activities yet."}</Empty> : <div className="overflow-x-auto"><div className="min-w-[900px]">
          <div className="grid grid-cols-[260px_1fr] border-b border-slate-100 bg-slate-50 text-xs font-semibold text-slate-600 md:grid-cols-[320px_1fr]">
            <div className="px-4 py-2">Activity</div>
            <div className="relative h-8">{months.map((month) => <span key={month.label + month.left} className="absolute top-2 border-l border-slate-300 pl-1" style={{ left: `${month.left}%` }}>{month.label}</span>)}</div>
          </div>
          {shown.map((activity) => {
            const cpm = activity.cpm;
            const bar = position(activity.start_date, activity.finish_date);
            const floatBar = cpm && cpm.totalFloat > 0 ? position(activity.finish_date, cpm.lateFinish) : null;
            const state = readinessById.get(activity.id);
            const waiting = Boolean(state?.readiness.startsWith("Waiting"));
            const role = focus === activity.id ? "focus" : focusBefore.has(activity.id) ? "before" : focusAfter.has(activity.id) ? "after" : null;
            const rowTone = role === "focus" ? "bg-blue-50" : role === "before" ? "bg-amber-50" : role === "after" ? "bg-sky-50" : "hover:bg-slate-50";
            return <div key={activity.id} className={`grid cursor-pointer grid-cols-[260px_1fr] border-b border-slate-100 md:grid-cols-[320px_1fr] ${rowTone} ${focus && !role ? "opacity-50" : ""}`} onClick={() => setFocus(focus === activity.id ? null : activity.id)}>
              <div className="flex items-center gap-2 px-4 py-2">
                <div className="min-w-0 flex-1">
                  <p className={`flex items-center gap-1 truncate text-sm font-semibold ${cpm?.critical ? "text-rose-700" : "text-slate-800"}`}>{waiting && <Lock size={13} className="shrink-0 text-amber-600" />}{role === "before" && <span className="rounded bg-amber-200 px-1 text-xs font-bold text-amber-900">BEFORE</span>}{role === "after" && <span className="rounded bg-sky-200 px-1 text-xs font-bold text-sky-900">AFTER</span>}<span className="truncate">{names.get(activity.id)}</span></p>
                  <p className="truncate text-xs text-slate-600">{waiting && state?.blockers[0] ? <span className="text-amber-700">{state.blockers[0].text}{state.blockers.length > 1 ? ` (+${state.blockers.length - 1} more)` : ""}</span> : <>{day(activity.start_date)} → {day(activity.finish_date)} · {cpm ? cpm.totalFloat > 0 ? `${cpm.totalFloat} d spare` : "no spare time" : "—"} · {Math.round(activity.percent_complete)}%</>}</p>
                </div>
                {canEdit && <button type="button" className={linkButtonClass} onClick={(event) => { event.stopPropagation(); setEditing({ id: activity.id }); }}>Open</button>}
              </div>
              <div className="relative h-12">
                {todayLeft >= 0 && todayLeft <= 100 && <span className="absolute inset-y-0 w-0.5 bg-amber-500/70" style={{ left: `${todayLeft}%` }} />}
                {floatBar && <span className="absolute top-[22px] h-1.5 rounded bg-slate-300" style={floatBar} title={`Can slip ${cpm?.totalFloat} days`} />}
                <span className={`absolute top-3.5 h-5 overflow-hidden rounded ${waiting ? "ring-1 ring-amber-500" : cpm?.critical ? "bg-rose-500/30" : "bg-blue-500/30"}`} style={waiting ? { ...bar, background: hatched } : bar} title={`${activity.title}: ${Math.round(Number(activity.percent_complete) || 0)}% complete${waiting && state ? ` · ${readinessLabels[state.readiness] ?? state.readiness}` : ""}`}>
                  <span className={`block h-full ${cpm?.critical ? "bg-rose-500" : "bg-blue-500"}`} style={{ width: `${Math.min(100, Number(activity.percent_complete) || 0)}%` }} />
                </span>
              </div>
            </div>;
          })}
        </div></div>}
      </Panel>}

      {view === views[2] && <Panel title="Order of work" icon={Link2} action={can("schedule_activities.create") ? "Apply a standard sequence" : undefined} onAction={() => setApplying(true)}>
        {canEdit && activities.length > 1 && <form onSubmit={addLink} className="grid gap-4 border-b border-slate-100 p-4 lg:grid-cols-[1fr_200px_1fr_110px] lg:items-end">
          <label className={labelClass}>{linkWording[link.link_type][0]}<Select required value={link.predecessor_id} onChange={(value) => setLink((current) => ({ ...current, predecessor_id: value }))} options={options} placeholder="Choose…" /></label>
          <label className={labelClass}>How they connect<Select value={link.link_type} onChange={(value) => setLink((current) => ({ ...current, link_type: value as LinkType }))} options={linkTypes.map((value) => ({ value, label: LINK_TYPE_LABELS[value] }))} /></label>
          <label className={labelClass}>{linkWording[link.link_type][1]}<Select required value={link.successor_id} onChange={(value) => setLink((current) => ({ ...current, successor_id: value }))} options={options.filter((option) => option.value !== link.predecessor_id)} placeholder="Choose…" /></label>
          <label className={labelClass}>Wait in days<input type="number" inputMode="numeric" step={1} min={-365} max={365} value={link.lag_days} onChange={(event) => setLink((current) => ({ ...current, lag_days: event.target.value }))} className={inputClass} /></label>
          <div className="flex flex-wrap items-end gap-4 lg:col-span-4">
            <label className={`${labelClass} min-w-56`}>Only at this location<Select value={link.location_id} onChange={(value) => setLink((current) => ({ ...current, location_id: value }))} options={refs.options("locations")} placeholder="Everywhere" /></label>
            <button type="submit" disabled={action.busy} className={primaryButtonClass}><Plus size={18} />Add link</button>
          </div>
        </form>}
        {(schedule.data?.links.length ?? 0) === 0 ? <Empty>No links yet.</Empty> : <>
          <ul className="divide-y divide-slate-100 md:hidden">{linkRows.map((item) => <li key={item.id} className="grid gap-1 p-4 text-sm">
            <span className="font-semibold text-slate-900">{names.get(item.predecessor_id) ?? "—"}</span>
            <span className="text-slate-600">{LINK_TYPE_LABELS[item.link_type]} · {lagText(item.lag_days)}{item.location_name ? ` · only at ${item.location_name}` : ""}</span>
            <span className="font-semibold text-slate-900">→ {names.get(item.successor_id) ?? "—"}</span>
            {canEdit && <button type="button" className={`${dangerButtonClass} mt-2`} onClick={() => void removeLink(item.id)}>Remove link</button>}
          </li>)}</ul>
          <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[820px] text-left">
            <thead><tr>{["First", "How", "Then", "Wait in days", "Location", "Actions"].map((heading, index) => <th key={index} className={`${thClass} ${heading === "Actions" ? "text-right" : ""}`}>{heading}</th>)}</tr></thead>
            <tbody>{linkRows.map((item) => <tr key={item.id} className="border-t border-slate-100">
              <td className={tdClass}>{names.get(item.predecessor_id) ?? "—"}</td>
              <td className={tdClass}>{canEdit
                ? <Select value={item.link_type} onChange={(value) => void changeLink(item.id, { link_type: value as LinkType })} options={linkTypes.map((value) => ({ value, label: LINK_TYPE_LABELS[value] }))} className={`${inputClass} w-52`} />
                : LINK_TYPE_LABELS[item.link_type]}</td>
              <td className={tdClass}>{names.get(item.successor_id) ?? "—"}</td>
              <td className={tdClass}>{canEdit
                ? <input key={`${item.id}:${item.lag_days}`} type="number" step={1} min={-365} max={365} defaultValue={item.lag_days} title={lagText(item.lag_days)} className={`${inputClass} w-24`}
                    onBlur={(event) => { const next = Number(event.target.value) || 0; if (next !== item.lag_days) void changeLink(item.id, { lag_days: next }); }} />
                : lagText(item.lag_days)}</td>
              <td className={tdClass}>{item.location_name ?? "Everywhere"}</td>
              <td className={`${tdClass} text-right`}>{canEdit && <button type="button" className="min-h-10 rounded-lg px-3 text-sm font-semibold text-red-700 hover:bg-red-50" onClick={() => void removeLink(item.id)}>Remove</button>}</td>
            </tr>)}</tbody>
          </table></div>
        </>}
        <Pagination {...linkPaging} />
      </Panel>}
    </>}
  </ModuleFrame>;
}


type ResourceRow = Omit<ActivityResource, "id" | "resource_name">;

export function ActivityDialog({ projectId, editing, canEdit, canDelete = false, onClose, onSaved, onDeleted }: { projectId: string; editing: Editing; canEdit: boolean; canDelete?: boolean; onClose: () => void; onSaved: (message: string) => void; onDeleted?: (message: string) => void }) {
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
  const record = existing.data;
  const others = useLoader(() => api.listActivities(projectId), [projectId], [] as ActivityRecord[]);
  const blankNewLink = { activity_id: "", link_type: "FS" as LinkType, lag_days: "0" };
  const [newLink, setNewLink] = useState(blankNewLink);
  const [pending, setPending] = useState<Array<{ activity_id: string; link_type: LinkType; lag_days: number }>>([]);
  const predecessors = (record?.links ?? []).filter((item) => item.direction === "predecessor");
  const successors = (record?.links ?? []).filter((item) => item.direction === "successor");
  const canLink = canEdit;
  const otherById = new Map(others.data.map((row) => [row.id, row]));
  const labelOf = (id: string) => { const row = otherById.get(id); return row ? `${row.activity_code} ${row.title}` : "Activity"; };
  const statusOf = (id: string) => otherById.get(id)?.status ?? "";
  const taken = new Set([editing.id, ...predecessors.map((item) => item.activity_id), ...pending.map((item) => item.activity_id)]);
  const predecessorOptions = others.data
    .filter((row) => !taken.has(row.id) && row.status !== "Cancelled")
    .sort((a, b) => Number(b.wbs_node_id === form.wbs_node_id) - Number(a.wbs_node_id === form.wbs_node_id) || a.start_date.localeCompare(b.start_date))
    .map((row) => ({ value: row.id, label: `${row.activity_code} ${row.title}${row.wbs_node_id === form.wbs_node_id ? "" : row.wbs_code ? ` (${row.wbs_code})` : ""}` }));

  async function addPredecessor() {
    const item = { activity_id: newLink.activity_id, link_type: newLink.link_type, lag_days: Number(newLink.lag_days) || 0 };
    if (!editing.id) { setPending((current) => [...current, item]); setNewLink(blankNewLink); return; }
    if (await holdAction(() => api.addScheduleLink(projectId, { predecessor_id: item.activity_id, successor_id: editing.id!, link_type: item.link_type, lag_days: item.lag_days }))) setNewLink(blankNewLink);
  }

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
    if (!saved) return;
    const failed: string[] = [];
    if (!editing.id) for (const item of pending) {
      try { await api.addScheduleLink(projectId, { predecessor_id: item.activity_id, successor_id: saved.id, link_type: item.link_type, lag_days: item.lag_days }); }
      catch (reason) { failed.push(`${labelOf(item.activity_id)} (${(reason as Error).message})`); }
    }
    const linked = editing.id ? 0 : pending.length - failed.length;
    onSaved(`${saved.activity_code} ${editing.id ? "saved" : "added"}.${linked ? ` ${linked} link${linked === 1 ? "" : "s"} added.` : ""}${failed.length ? ` Could not link: ${failed.join("; ")}.` : ""}${input.override_reason ? " Override recorded in the history." : ""}`);
  }

  async function holdAction(work: () => Promise<unknown>) {
    if (await action.run(work) === undefined) return false;
    setBlocked(null); void existing.reload(); void others.reload();
    return true;
  }
  async function addHold() {
    if (!editing.id || !hold.description.trim()) return;
    await holdAction(() => api.addHoldPoint(projectId, editing.id!, { ...hold, description: hold.description.trim(), due_date: hold.due_date || null }));
    setHold((current) => ({ ...current, description: "", due_date: null }));
  }
  async function remove() {
    if (!record || !onDeleted) return;
    if (!window.confirm(`Delete activity "${record.activity_code} ${record.title}"? Its links and planned resources are removed too.`)) return;
    if (await action.run(() => api.deleteActivity(projectId, record.id)) !== undefined) onDeleted(`${record.activity_code} deleted.`);
  }

  if (editing.id && !record) return <Dialog inline title="Activity" onClose={onClose} onSubmit={(event) => event.preventDefault()} busy><p className="text-sm text-slate-600">{existing.error ?? "Loading…"}</p></Dialog>;

  return <Dialog inline title={record ? `${record.activity_code} · ${record.title}` : "Add activity"} onClose={onClose} onSubmit={submit} submitLabel={record ? "Save changes" : "Add activity"} busy={action.busy} error={action.error}>
    {blocked && <div className="grid max-w-4xl gap-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <strong>This activity cannot {form.actual_finish && !record?.actual_finish ? "finish" : "start"} yet:</strong>
      <ul className="list-disc pl-5">{blocked.blockers.map((text) => <li key={text}>{text}</li>)}</ul>
      {blocked.canOverride
        ? <label className={labelClass}><span>Reason to go ahead anyway — kept in the history<Req /></span><textarea rows={2} required minLength={5} value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} placeholder="Why is it safe to proceed?" className={inputClass} /></label>
        : <p>Clear the items above first, or ask someone allowed to approve the schedule to override.</p>}
    </div>}

    <FormTabs tabs={[
    { label: "The activity", required: true, content: <>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={`${labelClass} sm:col-span-2`}><span>What is the work?<Req /></span><input autoFocus={!record} required value={form.title} onChange={(event) => set("title")(event.target.value)} placeholder="e.g. Foundation concreting Block A" className={inputClass} /></label>
        <div className={labelClass}>
          <span>Work package<Req />{wbsMode === "auto" && form.wbs_node_id && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700">Picked for you</span>}</span>
          <Select required value={form.wbs_node_id} onChange={(value) => { setWbsMode("manual"); setForm((current) => ({ ...current, wbs_node_id: value, location_id: "" })); }} options={wbsOptions} placeholder={wbsMode === "auto" ? "Type the work name above — it is matched automatically" : "Choose a work package"} />
          {refs.rows.wbs && wbsOptions.length === 0 && <small className="text-sm font-semibold text-amber-700">Set up the work breakdown first in Plan → Work breakdown.</small>}
          {wbsMode === "auto" && form.wbs_node_id && <small className="text-sm font-normal text-slate-600">Matched from the name. Pick another if it is wrong.</small>}
          {wbsMode === "manual" && !form.wbs_node_id && suggested && <button type="button" className={`${linkButtonClass} text-left`} onClick={() => setWbsMode("auto")}>Use suggested: {suggested.code} — {suggested.name}</button>}
        </div>
        <label className={labelClass}>Where?<Select value={form.location_id} onChange={set("location_id")} options={locationOptions} placeholder={covered.length ? "Choose a location in this package" : "Not set"} /></label>
      </div>
      <FieldGroup title="When" hint="Counted in working days, as set in Settings.">
      <div className="grid gap-4 sm:grid-cols-3">
        <label className={labelClass}><span>Starts on<Req /></span><input type="date" required value={form.start_date} onChange={(event) => set("start_date")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}><span>Takes how many working days<Req /></span><input type="number" inputMode="numeric" required min={0} max={3650} value={form.duration_days} onChange={(event) => set("duration_days")(event.target.value)} className={inputClass} /></label>
        <div className={labelClass}>Finishes on<span className="flex min-h-11 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-normal text-slate-800">{finish ? day(finish) : "—"}{Number(form.duration_days) === 0 ? " (milestone)" : ""}</span></div>
      </div>
      </FieldGroup>
    </> },
    { label: "What must happen first", hint: "The work that has to be done or started before this activity. This is how the system knows when it can start.", content: <>
      {predecessors.length === 0 && pending.length === 0 && <p className="text-sm text-slate-600">Nothing yet. Add the activity that comes before this one.</p>}
      {(predecessors.length > 0 || pending.length > 0) && <ul className="grid gap-2">
        {predecessors.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
          {item.waiting ? <Clock size={16} className="text-amber-600" /> : <Check size={16} className="text-emerald-600" />}
          <span className="font-semibold">{item.activity_label}</span>
          <span className="text-slate-600">{LINK_TYPE_LABELS[item.link_type]} · {lagText(item.lag_days)} · {item.activity_status}</span>
          {item.waiting && <span className="text-amber-700">— {item.waiting}</span>}
          {canLink && <button type="button" aria-label="Remove link" className="ml-auto grid size-9 place-items-center rounded-lg text-red-600 hover:bg-red-50" onClick={() => void holdAction(() => api.deleteScheduleLink(projectId, item.id))}><Trash2 size={16} /></button>}
        </li>)}
        {pending.map((item, index) => <li key={item.activity_id} className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-blue-300 px-3 py-2 text-sm text-slate-700">
          <Plus size={16} className="text-blue-600" />
          <span className="font-semibold">{labelOf(item.activity_id)}</span>
          <span className="text-slate-600">{LINK_TYPE_LABELS[item.link_type]} · {lagText(item.lag_days)} · {statusOf(item.activity_id)} · added when you save</span>
          <button type="button" aria-label="Remove link" className="ml-auto grid size-9 place-items-center rounded-lg text-red-600 hover:bg-red-50" onClick={() => setPending((current) => current.filter((_, position) => position !== index))}><Trash2 size={16} /></button>
        </li>)}
      </ul>}
      {canLink && <div className="grid gap-3 sm:grid-cols-[1fr_200px_110px_auto] sm:items-end">
        <label className={labelClass}>Activity before<Select value={newLink.activity_id} onChange={(value) => setNewLink((current) => ({ ...current, activity_id: value }))} options={predecessorOptions} placeholder="Choose…" /></label>
        <label className={labelClass}>How<Select value={newLink.link_type} onChange={(value) => setNewLink((current) => ({ ...current, link_type: value as LinkType }))} options={linkTypes.map((value) => ({ value, label: LINK_TYPE_LABELS[value] }))} /></label>
        <label className={labelClass}>Wait in days<input type="number" inputMode="numeric" step={1} min={-365} max={365} value={newLink.lag_days} onChange={(event) => setNewLink((current) => ({ ...current, lag_days: event.target.value }))} className={inputClass} /></label>
        <button type="button" disabled={action.busy || !newLink.activity_id} className={secondaryButtonClass} onClick={() => void addPredecessor()}><Plus size={18} />Add</button>
      </div>}
      {successors.length > 0 && <div className="grid gap-2">
        <p className="text-sm font-semibold text-slate-700">Waiting on this activity</p>
        <ul className="grid gap-1">{successors.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
          <ArrowRight size={16} className="text-slate-500" /><span className="font-semibold">{item.activity_label}</span>
          <span className="text-slate-600">{LINK_TYPE_LABELS[item.link_type]} · {lagText(item.lag_days)} · {item.activity_status}</span>
        </li>)}</ul>
      </div>}
      {record && record.status === "Not started" && (record.blockers.length > 0 ? <BlockerList row={record} /> : <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800"><Check size={16} />Nothing is blocking this activity. It can start.</p>)}
    </> },
    { label: "Checks", hint: "An open check stops the activity from starting or finishing until it is cleared, for example a formwork inspection before concreting.", content: record && <>
      {(record.hold_points ?? []).length > 0 && <ul className="grid gap-2">{(record.hold_points ?? []).map((point) => <li key={point.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
        <Pill tone={point.status === "Open" ? "amber" : "green"}>{point.status}</Pill>
        <span className="min-w-0 flex-1"><strong className="font-semibold text-slate-900">{point.type}: {point.description}</strong>
          <small className="block text-xs text-slate-600">Blocks the {point.required_for === "finish" ? "finish" : "start"}{point.due_date ? ` · due ${day(point.due_date)}` : ""}{point.source_title ? ` · clears with ${point.source_title}` : ""}{point.work_order_code ? ` · from work order ${point.work_order_code}` : ""}</small></span>
        {canEdit && !point.work_order_id && <span className="flex gap-1">
          <button type="button" className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50" onClick={() => void holdAction(() => api.setHoldPoint(projectId, point.id, point.status === "Open" ? "clear" : "reopen"))}>{point.status === "Open" ? "Mark cleared" : "Reopen"}</button>
          <button type="button" aria-label="Remove check" className="grid size-10 place-items-center rounded-lg text-red-600 hover:bg-red-50" onClick={() => { if (window.confirm("Remove this check?")) void holdAction(() => api.deleteHoldPoint(projectId, point.id)); }}><Trash2 size={16} /></button>
        </span>}
      </li>)}</ul>}
      {canEdit && <div className="grid gap-3 sm:grid-cols-[150px_1fr_120px_160px_auto] sm:items-end">
        <label className={labelClass}>Type<Select value={hold.type} onChange={(value) => setHold((current) => ({ ...current, type: value as HoldPointInput["type"] }))} options={HOLD_POINT_TYPES.map((value) => ({ value, label: value }))} /></label>
        <label className={labelClass}>What is checked<input value={hold.description} onChange={(event) => setHold((current) => ({ ...current, description: event.target.value }))} placeholder="e.g. Rebar inspection by consultant" className={inputClass} /></label>
        <label className={labelClass}>Blocks<Select value={hold.required_for} onChange={(value) => setHold((current) => ({ ...current, required_for: value as "start" | "finish" }))} options={[{ value: "start", label: "Start" }, { value: "finish", label: "Finish" }]} /></label>
        <label className={labelClass}>Due<input type="date" value={hold.due_date ?? ""} onChange={(event) => setHold((current) => ({ ...current, due_date: event.target.value || null }))} className={inputClass} /></label>
        <button type="button" disabled={action.busy || !hold.description.trim()} className={secondaryButtonClass} onClick={() => void addHold()}><Plus size={18} />Add</button>
      </div>}
    </> },
    { label: "Progress", hint: record && fromWorkOrders
      ? `Progress comes from the ${record.work_orders} linked work order${record.work_orders === 1 ? "" : "s"}, from approved daily reports.`
      : "Link work orders to this activity and progress fills in from approved daily reports.", content: record && <>
      <div className="grid gap-4 sm:grid-cols-4">
        <label className={labelClass}>Status<Select value={form.status} onChange={set("status")} options={activityStatuses.map((value) => ({ value, label: value }))} /></label>
        <label className={labelClass}>Actually started<input type="date" max={today()} value={form.actual_start} onChange={(event) => set("actual_start")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Actually finished<input type="date" max={today()} min={form.actual_start || undefined} disabled={!form.actual_start} value={form.actual_finish} onChange={(event) => set("actual_finish")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>% done<input type="number" inputMode="numeric" min={0} max={100} disabled={fromWorkOrders || form.status === "Completed"} value={form.status === "Completed" && !fromWorkOrders ? "100" : form.percent_complete} onChange={(event) => set("percent_complete")(event.target.value)} className={inputClass} /></label>
      </div>
      <p className="text-sm text-slate-600">Choosing In progress fills in today as the start; Completed fills in the finish.</p>
    </> },
    { label: "People & resources", content: <>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Activity ID<input value={form.activity_code} onChange={(event) => set("activity_code")(event.target.value)} pattern="[A-Za-z0-9._\-]{1,40}" placeholder="Automatic, e.g. A-0001" className={inputClass} /></label>
          <label className={labelClass}>Person responsible<Select value={form.responsible_user_id} onChange={set("responsible_user_id")} options={refs.options("members")} placeholder={record?.responsible_name && !record.responsible_user_id ? `${record.responsible_name} (not a member)` : "Not set"} /></label>
          <label className={`${labelClass} sm:col-span-2`}>Notes<textarea rows={2} value={form.description} onChange={(event) => set("description")(event.target.value)} className={inputClass} /></label>
        </div>
        <div className="grid gap-3">
          <p className="text-sm font-semibold text-slate-700">Planned resources</p>
          {resources.map((row, index) => <div key={index} className="grid gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[110px_1fr_110px_110px_auto] sm:items-center">
            <span className="text-sm font-semibold text-slate-700">{resourceTypes.find((type) => type.value === row.resource_type)?.label}</span>
            {optionsFor(row.resource_type).length > 0
              ? <Select value={row.resource_id ?? ""} onChange={(value) => updateResource(index, { resource_id: value || null })} options={optionsFor(row.resource_type)} placeholder="Choose…" />
              : <input value={row.description} onChange={(event) => updateResource(index, { description: event.target.value })} placeholder="Describe" className={inputClass} />}
            <input type="number" inputMode="decimal" min={0} step="any" aria-label="Quantity" value={row.quantity} onChange={(event) => updateResource(index, { quantity: Number(event.target.value) })} className={inputClass} />
            <input aria-label="Unit" placeholder="Unit" value={row.unit ?? ""} onChange={(event) => updateResource(index, { unit: event.target.value })} className={inputClass} />
            <button type="button" aria-label="Remove resource" className="grid size-10 place-items-center rounded-lg text-red-600 hover:bg-red-50" onClick={() => setResources((current) => current.filter((_, position) => position !== index))}><Trash2 size={16} /></button>
          </div>)}
          <div className="flex flex-wrap gap-4">{resourceTypes.map((type) => <button key={type.value} type="button" className={`${linkButtonClass} inline-flex min-h-10 items-center gap-1`} onClick={() => setResources((current) => [...current, { resource_type: type.value, resource_id: null, description: "", quantity: 1, unit: type.unit || null }])}><Plus size={16} />{type.label}</button>)}</div>
        </div>
    </> }
    ]} />

    {record && canDelete && onDeleted && <div className="max-w-4xl">
      <button type="button" onClick={() => void remove()} className={dangerButtonClass}><Trash2 size={16} />Delete this activity</button>
    </div>}
  </Dialog>;
}
