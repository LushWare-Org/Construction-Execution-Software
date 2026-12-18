import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Gantt, Tooltip, Willow, type IApi, type ICellProps, type IColumnConfig, type ILink, type IScaleConfig, type ITask } from "@svar-ui/react-gantt";
import { Locale } from "@svar-ui/react-core";
import "@svar-ui/react-gantt/all.css";
import "./timeline.css";
import { Bookmark, Check, ChevronsDownUp, ChevronsUpDown, CalendarClock, CalendarDays, CalendarRange, GitBranch, Link2, Lock, MousePointerClick, Pencil, Trash2, X } from "lucide-react";
import { api as backend, type ActivityRecord, type BaselineActivity, type BaselineComparison, type LinkType, type MovePreview, type ScheduleActivity, type ScheduleBaseline, type ScheduleLink, type TreeRecord } from "../../../lib/api";
import { BlockerList, readinessLabels } from "./readiness";
import { Dialog, Empty, Notice, Pill, ProgressBar, SearchToolbar, Select, day, inputClass, labelClass, linkButtonClass, primaryButtonClass, secondaryButtonClass, useAction, useLoader, useRemembered } from "./components";

type Zoom = "day" | "week" | "month" | "quarter";
type Cpm = ScheduleActivity["cpm"];
type Base = BaselineActivity | null | undefined;
interface ActivityInfo { kind: "activity"; record: ActivityRecord; cpm: Cpm; blocked: boolean; base: Base }
interface PackageInfo { kind: "package"; total: number; done: number; blocked: number; late: number }
type TimelineTask = ITask & { id: string; info: ActivityInfo | PackageInfo };

const NONE = "none";
const taskTypes = ["task", "summary", "milestone", "act-done", "act-critical", "act-blocked", "act-cancelled"].map((id) => ({ id, label: id }));
const ganttLinkType: Record<LinkType, ILink["type"]> = { FS: "e2s", SS: "s2s", FF: "e2e", SF: "s2e" };
const beforeWording: Record<LinkType, string> = { FS: "must finish first", SS: "must start first", FF: "must finish before this finishes", SF: "must start before this finishes" };
const afterWording: Record<LinkType, string> = { FS: "starts when this finishes", SS: "starts when this starts", FF: "finishes after this finishes", SF: "finishes after this starts" };
const lagWording = (days: number) => days > 0 ? ` · then wait ${days} d` : days < 0 ? ` · ${-days} d overlap` : "";

const localDate = (iso: string) => { const [year, month, date] = iso.slice(0, 10).split("-").map(Number); return new Date(year, month - 1, date); };
const addDays = (date: Date, days: number) => { const next = new Date(date); next.setDate(next.getDate() + days); return next; };
const isoWeekday = (date: Date) => ((date.getDay() + 6) % 7) + 1;
const shortDate = (date: Date) => date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
const monthLabel = (date: Date) => date.toLocaleDateString(undefined, { month: "short", year: "numeric" });
const yearLabel = (date: Date) => `${date.getFullYear()}`;
const periodEnd = (date: Date, unit: string) => unit === "day" ? addDays(date, 1) : unit === "week" ? addDays(date, 7)
  : unit === "month" ? new Date(date.getFullYear(), date.getMonth() + 1, 1) : unit === "quarter" ? new Date(date.getFullYear(), date.getMonth() + 3, 1) : new Date(date.getFullYear() + 1, 0, 1);
const isNow = (date: Date, unit: string) => date.getTime() <= Date.now() && Date.now() < periodEnd(date, unit).getTime();
const nowHead = (unit: string) => (date: Date) => isNow(date, unit) ? "cems-now-head" : "";
const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, undefined, { numeric: true });
const byStart = (a: ActivityRecord, b: ActivityRecord) => a.start_date.localeCompare(b.start_date) || a.activity_code.localeCompare(b.activity_code, undefined, { numeric: true });
const isBlocked = (row: ActivityRecord) => row.readiness.startsWith("Waiting");
const isFinished = (row: ActivityRecord) => row.status === "Completed" || row.status === "Cancelled";
const dayDiff = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 86_400_000);
const midnightOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const activityCount = (count: number) => `${count} ${count === 1 ? "activity" : "activities"}`;
const slipText = (slip: number) => slip > 0 ? `${plural(slip, "day")} later than planned` : slip < 0 ? `${plural(-slip, "day")} earlier than planned` : "On plan";
const slipTone = (slip: number) => slip > 0 ? "text-rose-700" : slip < 0 ? "text-emerald-700" : "text-slate-600";
const OFF = "off";
const mondayFirst = { calendar: { weekStart: 1 } };
const linkTypeOf: Record<string, LinkType> = { e2s: "FS", s2s: "SS", e2e: "FF", s2e: "SF" };
const linkSentence: Record<LinkType, [string, string]> = { FS: ["must finish", "can start"], SS: ["must start", "can start"], FF: ["must finish", "can finish"], SF: ["must start", "can finish"] };
const shiftIso = (iso: string, days: number) => { const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
const workingBetween = (startIso: string, finishIso: string, working: Set<number>) => {
  let count = 0;
  for (let date = localDate(startIso), end = localDate(finishIso); date <= end; date = addDays(date, 1)) if (working.has(isoWeekday(date))) count += 1;
  return count;
};
interface OverlayItem { id: string; left: number; top: number; width: number; height: number; milestone: boolean }
interface ChartHandlers { drag: (id: string, task: Partial<ITask>, diff: number) => void; link: (link: Partial<ILink>) => void; canDrag: (id: string) => boolean }
const BAR_TOP = 4;
const BAR_HEIGHT = 24;
const stampOf = (rows: ActivityRecord[]) => {
  let hash = 0;
  for (const row of rows) for (const char of `${row.id}${row.start_date}${row.finish_date}${row.status}`) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return `${rows.length}:${hash}`;
};

const zooms: Record<Zoom, { label: string; cellWidth: number; scales: IScaleConfig[] }> = {
  day: { label: "Day", cellWidth: 60, scales: [{ unit: "month", step: 1, format: monthLabel }, { unit: "day", step: 1, format: (date: Date) => `${date.toLocaleDateString(undefined, { weekday: "short" })} ${date.getDate()}`, css: nowHead("day") }] },
  week: { label: "Week", cellWidth: 24, scales: [{ unit: "month", step: 1, format: monthLabel }, { unit: "week", step: 1, format: (date: Date) => `Week of ${shortDate(date)}`, css: nowHead("week") }, { unit: "day", step: 1, format: (date: Date) => `${date.getDate()}`, css: nowHead("day") }] },
  month: { label: "Month", cellWidth: 100, scales: [{ unit: "year", step: 1, format: yearLabel }, { unit: "month", step: 1, format: (date: Date) => date.toLocaleDateString(undefined, { month: "short" }), css: nowHead("month") }] },
  quarter: { label: "Quarter", cellWidth: 130, scales: [{ unit: "year", step: 1, format: yearLabel }, { unit: "quarter", step: 1, format: (date: Date) => `Q${Math.floor(date.getMonth() / 3) + 1}`, css: nowHead("quarter") }] }
};

const compactZooms: Record<Zoom, { label: string; cellWidth: number; scales: IScaleConfig[] }> = {
  day: { label: "Day", cellWidth: 34, scales: [{ unit: "month", step: 1, format: monthLabel }, { unit: "day", step: 1, format: (date: Date) => `${date.getDate()}`, css: nowHead("day") }] },
  week: { label: "Week", cellWidth: 84, scales: [{ unit: "month", step: 1, format: monthLabel }, { unit: "week", step: 1, format: shortDate, css: nowHead("week") }] },
  month: zooms.month,
  quarter: zooms.quarter
};

function barType(row: ActivityRecord, cpm: Cpm) {
  if (row.duration_days === 0) return "milestone";
  if (row.status === "Cancelled") return "act-cancelled";
  if (row.status === "Completed") return "act-done";
  if (isBlocked(row)) return "act-blocked";
  return cpm?.critical ? "act-critical" : "task";
}

function activityTask(row: ActivityRecord, cpm: Cpm, parent: string, base: Base): TimelineTask {
  const start = localDate(row.start_date);
  return {
    id: row.id, parent, text: `${row.activity_code} ${row.title}`, type: barType(row, cpm), start,
    end: row.duration_days === 0 ? start : addDays(localDate(row.finish_date), 1),
    progress: Math.round(Number(row.percent) || 0),
    info: { kind: "activity", record: row, cpm, blocked: isBlocked(row) && !isFinished(row), base }
  };
}

function buildTasks(rows: ActivityRecord[], cpmById: Map<string, Cpm>, wbs: TreeRecord[], baseById: Map<string, BaselineActivity> | null, revision: number) {
  const nodes = new Map(wbs.map((node) => [node.id, node]));
  const own = new Map<string, ActivityRecord[]>();
  for (const row of rows) {
    const key = row.wbs_node_id && nodes.has(row.wbs_node_id) ? row.wbs_node_id : NONE;
    own.set(key, [...(own.get(key) ?? []), row]);
  }
  const used = new Set<string>();
  for (const key of own.keys()) {
    let id: string | null = key === NONE ? null : key;
    while (id && !used.has(id)) { used.add(id); id = nodes.get(id)?.parent_id ?? null; }
  }
  const children = new Map<string | null, TreeRecord[]>();
  for (const node of wbs) {
    if (!used.has(node.id)) continue;
    const parent = node.parent_id && used.has(node.parent_id) ? node.parent_id : null;
    children.set(parent, [...(children.get(parent) ?? []), node]);
  }
  const tasks: TimelineTask[] = [];
  function addPackage(key: string, label: string, parent: string | undefined, kids: TreeRecord[]): ActivityRecord[] {
    const summary: TimelineTask = { id: `wbs:${key}`, text: label, type: "summary", open: true, revision, ...(parent ? { parent } : {}), info: { kind: "package", total: 0, done: 0, blocked: 0, late: 0 } };
    tasks.push(summary);
    const direct = [...(own.get(key) ?? [])].sort(byStart);
    for (const row of direct) tasks.push(activityTask(row, cpmById.get(row.id) ?? null, summary.id, baseById ? baseById.get(row.id) ?? null : undefined));
    const all = [...direct];
    for (const kid of [...kids].sort(byCode)) all.push(...addPackage(kid.id, `${kid.code} ${kid.name}`, summary.id, children.get(kid.id) ?? []));
    if (all.length) {
      const weight = (row: ActivityRecord) => Math.max(1, row.duration_days);
      summary.start = localDate(all.map((row) => row.start_date).sort()[0]);
      summary.end = addDays(localDate(all.map((row) => row.finish_date).sort()[all.length - 1]), 1);
      summary.progress = Math.round(all.reduce((sum, row) => sum + (Number(row.percent) || 0) * weight(row), 0) / all.reduce((sum, row) => sum + weight(row), 0));
      summary.info = { kind: "package", total: all.length, done: all.filter((row) => row.status === "Completed").length, blocked: all.filter((row) => isBlocked(row) && !isFinished(row)).length, late: all.filter((row) => row.late).length };
    }
    return all;
  }
  for (const root of [...(children.get(null) ?? [])].sort(byCode)) addPackage(root.id, `${root.code} ${root.name}`, undefined, children.get(root.id) ?? []);
  if (own.has(NONE)) addPackage(NONE, "Not in a work package", undefined, []);
  return tasks.filter((task) => task.info.kind === "activity" || task.info.total > 0);
}

function chainOf(id: string, links: ScheduleLink[]) {
  const found = new Set([id]);
  for (const forward of [true, false]) {
    const queue = [id];
    while (queue.length) {
      const current = queue.shift()!;
      for (const link of links) {
        const [from, to] = forward ? [link.predecessor_id, link.successor_id] : [link.successor_id, link.predecessor_id];
        if (from === current && !found.has(to)) { found.add(to); queue.push(to); }
      }
    }
  }
  return found;
}

function useWide() {
  const query = "(min-width: 768px)";
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setWide(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return wide;
}

const cellTask = (props: ICellProps) => props.row as unknown as TimelineTask;

function NameCell(props: ICellProps) {
  const row = cellTask(props);
  if (!row.info) return null;
  if (row.info.kind === "package") return <div className="cems-cell cems-cell-package" title={row.text}><span>{row.text}</span></div>;
  const { record, blocked } = row.info;
  return <div className="cems-cell" title={`${row.text}${blocked ? " — cannot start yet" : ""}`}>
    {blocked && <Lock size={13} className="shrink-0 text-amber-600" />}
    <span><b className="font-semibold text-blue-700">{record.activity_code}</b> {record.title}</span>
  </div>;
}

function StartCell(props: ICellProps) {
  const row = cellTask(props);
  return row.start ? <span className="text-slate-600">{shortDate(row.start)}</span> : null;
}

function DaysCell(props: ICellProps) {
  const row = cellTask(props);
  if (!row.info || row.info.kind === "package") return null;
  return <span className="text-slate-600">{row.info.record.duration_days === 0 ? "◆" : row.info.record.duration_days}</span>;
}

function BarLabel({ data }: { data: ITask }) {
  const info = (data as TimelineTask).info;
  if (!info || info.kind === "package") return null;
  const percent = Math.round(Number(info.record.percent) || 0);
  return <span className="cems-bar-label">{info.blocked && <Lock size={11} className="text-amber-600" />}{info.record.activity_code} {info.record.title}{percent > 0 && percent < 100 ? ` · ${percent}%` : ""}</span>;
}

const spareText = (cpm: Cpm) => !cpm ? null : cpm.critical || cpm.totalFloat <= 0 ? "No spare time — any delay moves the finish date" : `${cpm.totalFloat} working day${cpm.totalFloat === 1 ? "" : "s"} spare`;

function TaskTip({ data }: { data: object }) {
  const task = "task" in data ? data.task as TimelineTask | undefined : undefined;
  if (!task?.info) return null;
  const card = "grid max-w-80 gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left text-xs text-slate-600 shadow-lg";
  if (task.info.kind === "package") {
    const info = task.info;
    return <div className={card}>
      <strong className="text-sm text-[#173b63]">{task.text}</strong>
      {task.start && task.end && <span>{shortDate(task.start)} → {shortDate(addDays(task.end, -1))} · {task.progress ?? 0}% done</span>}
      <span>{info.total} activit{info.total === 1 ? "y" : "ies"} · {info.done} done{info.blocked ? ` · ${info.blocked} cannot start yet` : ""}{info.late ? ` · ${info.late} late` : ""}</span>
    </div>;
  }
  const { record, cpm, blocked, base } = task.info;
  return <div className={card}>
    <strong className="text-sm text-slate-900"><span className="text-blue-700">{record.activity_code}</span> {record.title}</strong>
    <span>{day(record.start_date)} → {day(record.finish_date)} · {record.duration_days === 0 ? "milestone" : `${record.duration_days} working days`}</span>
    {base !== undefined && <BaseText base={base} />}
    <span>{record.status} · {Math.round(Number(record.percent) || 0)}% done{record.late ? <b className="text-rose-700"> · late</b> : null}</span>
    {!isFinished(record) && spareText(cpm) && <span className={cpm?.critical ? "font-semibold text-rose-700" : ""}>{spareText(cpm)}</span>}
    {blocked && <ul className="mt-1 grid gap-0.5 border-t border-slate-100 pt-1 text-amber-800">{record.blockers.slice(0, 3).map((blocker) => <li key={blocker.text}>• {blocker.text}</li>)}{record.blockers.length > 3 && <li>+{record.blockers.length - 3} more</li>}</ul>}
    <span className="mt-1 text-slate-400">Click for details</span>
  </div>;
}

function BaseText({ base }: { base: BaselineActivity | null }) {
  if (!base?.start_date || !base.finish_date) return <span className="text-slate-500">Added after the baseline was saved</span>;
  return <span>Baseline {day(base.start_date)} → {day(base.finish_date)}{base.finish_slip !== null && <b className={`font-semibold ${slipTone(base.finish_slip)}`}> · {slipText(base.finish_slip)}</b>}</span>;
}

function BaselineBanner({ comparison }: { comparison: BaselineComparison }) {
  const { summary } = comparison;
  const slip = summary.finish_slip;
  const tone = slip === null ? "border-slate-200 bg-slate-50 text-slate-700" : slip > 0 ? "border-rose-200 bg-rose-50 text-rose-900" : "border-emerald-200 bg-emerald-50 text-emerald-900";
  const extras = [
    summary.late ? `${activityCount(summary.late)} finishing later` : null,
    summary.early ? `${summary.early} earlier` : null,
    summary.added ? `${summary.added} added since` : null,
    summary.removed ? `${summary.removed} dropped or cancelled` : null
  ].filter(Boolean);
  return <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm ${tone}`}>
    <Bookmark size={16} className="shrink-0" />
    <span>Against <strong>{comparison.name}</strong> (saved {day(comparison.created_at)}{comparison.created_by_name ? ` by ${comparison.created_by_name}` : ""}):</span>
    {summary.planned_finish && summary.forecast_finish && <span>planned finish {day(summary.planned_finish)}, now {day(summary.forecast_finish)}</span>}
    {slip !== null && <strong>{slip === 0 ? "On plan" : slip > 0 ? `${plural(slip, "day")} late` : `${plural(-slip, "day")} ahead`}</strong>}
    {extras.length > 0 && <span className="opacity-80">· {extras.join(" · ")}</span>}
  </div>;
}

function BaselineDialog({ projectId, baselines, onClose, onSaved, onDeleted }: {
  projectId: string; baselines: ScheduleBaseline[]; onClose: () => void; onSaved: (baseline: ScheduleBaseline) => void; onDeleted: (id: string) => void;
}) {
  const action = useAction();
  const [name, setName] = useState(() => `Baseline ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const saved = await action.run(() => backend.createBaseline(projectId, { name: name.trim(), note: note.trim() || null }));
    if (saved) onSaved(saved);
  }
  async function remove(id: string) {
    if (await action.run(() => backend.deleteBaseline(projectId, id)) !== undefined) { setConfirming(null); onDeleted(id); }
  }
  return <Dialog title="Save a baseline" submitLabel="Save baseline" busy={action.busy} error={action.error} onClose={onClose} onSubmit={(event) => void submit(event)}>
    <p className="text-sm text-slate-600">A baseline is a copy of today's dates for every activity, usually saved when the client approves the programme. The timeline then shows it as a thin grey bar under each activity, so you can see what moved and by how much.</p>
    <label className={labelClass}>Name<input className={inputClass} required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
    <label className={labelClass}>Note <span className="font-normal text-slate-500">(optional)</span><textarea className={`${inputClass} min-h-20 py-2`} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="For example: approved by the client on site meeting 12" /></label>
    {baselines.length > 0 && <section className="grid gap-2">
      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Saved baselines</h3>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">{baselines.map((baseline) => <li key={baseline.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
        <span className="min-w-0"><strong className="block text-slate-900">{baseline.name}</strong><span className="text-xs text-slate-500">{day(baseline.created_at)}{baseline.created_by_name ? ` · ${baseline.created_by_name}` : ""} · {activityCount(baseline.activity_count)}{baseline.planned_finish ? ` · finish ${day(baseline.planned_finish)}` : ""}</span></span>
        {confirming === baseline.id
          ? <span className="flex items-center gap-2"><button type="button" className="text-sm font-semibold text-red-700 hover:underline" onClick={() => void remove(baseline.id)}>Delete it</button><button type="button" className={linkButtonClass} onClick={() => setConfirming(null)}>Keep</button></span>
          : <button type="button" aria-label={`Delete ${baseline.name}`} className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700" onClick={() => setConfirming(baseline.id)}><Trash2 size={16} /></button>}
      </li>)}</ul>
    </section>}
  </Dialog>;
}

interface TimelineProps {
  projectId: string;
  canBaseline: boolean;
  activities: ScheduleActivity[];
  register: ActivityRecord[];
  links: ScheduleLink[];
  wbs: TreeRecord[];
  workDays: number[];
  projectFinish: string | null;
  loading: boolean;
  canEdit: boolean;
  onOpen: (id: string) => void;
  onChanged: () => void;
}

export function ScheduleTimeline({ projectId, canBaseline, activities, register, links, wbs, workDays, projectFinish, loading, canEdit, onOpen, onChanged }: TimelineProps) {
  const [layout, setLayout] = useRemembered<"days" | "compact">("timeline.layout", "days");
  const compact = layout === "compact";
  const [savedZoom, setDayZoom] = useRemembered<Zoom>("timeline.zoom", "day");
  const [savedCompactZoom, setCompactZoom] = useRemembered<Zoom>("timeline.zoom.compact", "week");
  const zoomSet = compact ? compactZooms : zooms;
  const zoom: Zoom = (compact ? savedCompactZoom : savedZoom) in zoomSet ? (compact ? savedCompactZoom : savedZoom) : compact ? "week" : "day";
  const setZoom = compact ? setCompactZoom : setDayZoom;
  const [search, setSearch] = useState("");
  const [wbsFilter, setWbsFilter] = useState("");
  const [only, setOnly] = useState({ late: false, critical: false, blocked: false, hideFinished: false, behind: false });
  const [managing, setManaging] = useState(false);
  const baselines = useLoader(() => backend.listBaselines(projectId), [projectId], [] as ScheduleBaseline[]);
  const [chosenBase, setChosenBase] = useRemembered<string>(`timeline.baseline.${projectId}`, "");
  const baseId = chosenBase === OFF ? null : baselines.data.some((item) => item.id === chosenBase) ? chosenBase : baselines.data[0]?.id ?? null;
  const stamp = useMemo(() => stampOf(register), [register]);
  const comparison = useLoader(() => baseId ? backend.getBaseline(projectId, baseId) : Promise.resolve(null), [projectId, baseId, stamp], null as BaselineComparison | null);
  const shownComparison = comparison.data && comparison.data.id === baseId ? comparison.data : null;
  const baseById = useMemo(() => shownComparison ? new Map(shownComparison.activities.filter((item) => item.start_date).map((item) => [item.activity_id, item])) : null, [shownComparison]);
  const comparing = Boolean(baseById?.size);
  const [chain, setChain] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [api, setApi] = useState<IApi | null>(null);
  const wide = useWide();
  const editable = canEdit && wide;
  const [revision, setRevision] = useState(0);
  const [move, setMove] = useState<{ id: string; start: string; duration: number } | null>(null);
  const [preview, setPreview] = useState<MovePreview | null>(null);
  const [linkDraft, setLinkDraft] = useState<{ from: string; to: string; type: LinkType } | null>(null);
  const action = useAction();
  const onOpenRef = useRef(onOpen);
  useEffect(() => { onOpenRef.current = onOpen; }, [onOpen]);

  const cpmById = useMemo(() => new Map(activities.map((activity) => [activity.id, activity.cpm])), [activities]);
  const chainIds = useMemo(() => chain ? chainOf(chain, links) : null, [chain, links]);
  const wbsPath = wbsFilter ? wbs.find((node) => node.id === wbsFilter)?.path : undefined;
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return register.filter((row) => (!chainIds || chainIds.has(row.id))
      && (!wbsPath || Boolean(row.wbs_node_id && wbs.some((node) => node.id === row.wbs_node_id && (node.path === wbsPath || node.path.startsWith(`${wbsPath}.`)))))
      && (!only.late || row.late)
      && (!only.critical || Boolean(cpmById.get(row.id)?.critical))
      && (!only.blocked || (isBlocked(row) && !isFinished(row)))
      && (!only.hideFinished || !isFinished(row))
      && (!only.behind || !baseById || (baseById.get(row.id)?.finish_slip ?? 0) > 0)
      && (!term || `${row.activity_code} ${row.title} ${row.wbs_code ?? ""} ${row.location_name ?? ""} ${row.responsible_name ?? ""}`.toLowerCase().includes(term)));
  }, [register, chainIds, wbsPath, wbs, only, cpmById, search, baseById]);
  const tasks = useMemo(() => buildTasks(rows, cpmById, wbs, baseById, revision), [rows, cpmById, wbs, baseById, revision]);
  const ganttLinks = useMemo(() => {
    const shown = new Set(rows.map((row) => row.id));
    return links.filter((link) => shown.has(link.predecessor_id) && shown.has(link.successor_id))
      .map((link): ILink => ({ id: link.id, source: link.predecessor_id, target: link.successor_id, type: ganttLinkType[link.link_type], lag: link.lag_days }));
  }, [rows, links]);

  const working = useMemo(() => new Set(workDays.length ? workDays : [1, 2, 3, 4, 5, 6]), [workDays]);
  const highlightTime = useCallback((date: Date, unit: string) => unit === "day" && !working.has(isoWeekday(date)) ? "wx-weekend" : "", [working]);
  const criticalLinkCss = useMemo(() => {
    const open = new Set(register.filter((row) => !isFinished(row)).map((row) => row.id));
    const onPath = (id: string) => open.has(id) && Boolean(cpmById.get(id)?.critical);
    const selectors = ganttLinks.filter((link) => onPath(String(link.source)) && onPath(String(link.target))).map((link) => `.cems-gantt g[data-link-id=":${link.id}"] > polyline.wx-line-draw`);
    return selectors.length ? `${selectors.join(",")}{stroke:#dc2626;stroke-width:2.5}` : "";
  }, [register, cpmById, ganttLinks]);

  const range = useMemo(() => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const starts = tasks.map((task) => task.start?.getTime() ?? midnight.getTime());
    const ends = tasks.map((task) => task.end?.getTime() ?? midnight.getTime());
    return {
      start: addDays(new Date(Math.min(midnight.getTime(), ...starts)), -7),
      end: addDays(new Date(Math.max(midnight.getTime(), ...ends)), 21)
    };
  }, [tasks]);

  const chartHost = useRef<HTMLDivElement>(null);
  const [todayLine, setTodayLine] = useState<{ target: HTMLElement; left: number; height: number } | null>(null);
  useEffect(() => {
    if (!api) return;
    let frame = 0;
    const place = () => {
      const chart = chartHost.current?.querySelector<HTMLElement>(".wx-chart");
      const scales = api.getState()._scales;
      if (!chart || !scales) { setTodayLine(null); return; }
      const now = new Date();
      const scaleStart = new Date(scales.start);
      const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(scaleStart.getFullYear(), scaleStart.getMonth(), scaleStart.getDate()).getTime()) / 86_400_000);
      const left = (days + 0.5) * scales.lengthUnitWidth;
      setTodayLine(left < 0 || left > scales.width ? null : { target: chart, left, height: chart.scrollHeight });
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
    const unsubscribe = api.getReactiveState()._scales?.subscribe(schedule);
    schedule();
    return () => { cancelAnimationFrame(frame); unsubscribe?.(); };
  }, [api, tasks]);

  const ghosts = useMemo(() => new Map((preview?.changes ?? []).map((change) => [change.id, change])), [preview]);
  const [overlay, setOverlay] = useState<{ target: HTMLElement; base: OverlayItem[]; ghost: OverlayItem[] } | null>(null);
  useEffect(() => {
    if (!api || (!baseById?.size && !ghosts.size)) { setOverlay(null); return; }
    let frame = 0;
    const place = () => {
      const target = chartHost.current?.querySelector<HTMLElement>(".wx-bars");
      const state = api.getState();
      const scales = state._scales;
      if (!target || !scales) { setOverlay(null); return; }
      const origin = midnightOf(new Date(scales.start));
      const unit = scales.lengthUnitWidth;
      const box = (id: string, startIso: string, finishIso: string, milestone: boolean, top: number, height: number): OverlayItem => {
        const start = localDate(startIso);
        return { id, milestone, top, height, left: dayDiff(origin, start) * unit, width: milestone ? 0 : (dayDiff(start, localDate(finishIso)) + 1) * unit };
      };
      const base: OverlayItem[] = [];
      const ghost: OverlayItem[] = [];
      for (const task of state._tasks as Array<ITask & { $y?: number; $h?: number }>) {
        if (typeof task.$y !== "number") continue;
        const id = String(task.id);
        const milestone = task.type === "milestone";
        const saved = baseById?.get(id);
        if (saved?.start_date && saved.finish_date) base.push(box(id, saved.start_date, saved.finish_date, milestone, task.$y + BAR_TOP + BAR_HEIGHT + 3, 4));
        const change = ghosts.get(id);
        if (change) ghost.push(comparing ? box(id, change.to_start, change.to_finish, milestone, task.$y + BAR_TOP, BAR_HEIGHT) : box(id, change.to_start, change.to_finish, milestone, task.$y, task.$h ?? BAR_HEIGHT));
      }
      setOverlay({ target, base, ghost });
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
    const reactive = api.getReactiveState();
    const offScales = reactive._scales?.subscribe(schedule);
    const offTasks = reactive._tasks?.subscribe(schedule);
    schedule();
    return () => { cancelAnimationFrame(frame); offScales?.(); offTasks?.(); };
  }, [api, tasks, baseById, ghosts, comparing]);
  const columns = useMemo((): IColumnConfig[] => [
    { id: "text", header: "Activity", flexgrow: 1, cell: NameCell },
    { id: "start", header: "Start", width: 70, align: "center", cell: StartCell },
    { id: "days", header: "Days", width: 70, align: "center", cell: DaysCell }
  ], []);

  const resetChart = () => setRevision((value) => value + 1);
  async function requestMove(next: { id: string; start: string; duration: number }) {
    setLinkDraft(null);
    setMove(next);
    setPreview(null);
    const result = await action.run(() => backend.moveActivity(projectId, { activity_id: next.id, start_date: next.start, duration_days: next.duration, apply: false }));
    if (result) setPreview(result);
  }
  function cancelEdit() {
    setMove(null); setPreview(null); setLinkDraft(null); action.clear(); resetChart();
  }
  async function saveMove() {
    if (!move) return;
    const result = await action.run(() => backend.moveActivity(projectId, { activity_id: move.id, start_date: move.start, duration_days: move.duration, apply: true }));
    if (!result) return;
    const pushed = result.changes.filter((change) => change.pushed).length;
    setMove(null); setPreview(null); resetChart();
    action.setNotice(pushed ? `Saved. ${activityCount(pushed)} that follow${pushed === 1 ? "s" : ""} moved with it.` : "Saved the new dates.");
    onChanged();
  }
  async function saveLink() {
    if (!linkDraft) return;
    const added = await action.run(() => backend.addScheduleLink(projectId, { predecessor_id: linkDraft.from, successor_id: linkDraft.to, link_type: linkDraft.type, lag_days: 0 }));
    if (!added) return;
    setLinkDraft(null);
    action.setNotice("Link added. Dates and the critical path were recalculated.");
    onChanged();
  }

  const handlers = useRef<ChartHandlers>({ drag: () => undefined, link: () => undefined, canDrag: () => false });
  useEffect(() => {
    handlers.current = {
      canDrag: (id) => {
        const record = register.find((row) => row.id === id);
        return editable && Boolean(record) && !isFinished(record!);
      },
      drag: (id, task, diff) => {
        const record = register.find((row) => row.id === id);
        if (!record) return;
        let start = record.start_date;
        let duration = record.duration_days;
        if ("start" in task && "end" in task) start = shiftIso(start, diff);
        else if ("end" in task) duration = Math.max(1, workingBetween(start, shiftIso(record.finish_date, diff), working));
        else if ("start" in task) { start = shiftIso(start, diff); duration = Math.max(1, workingBetween(start, record.finish_date, working)); }
        else return;
        setSelected(null);
        void requestMove({ id, start, duration });
      },
      link: (link) => {
        const from = String(link.source ?? "");
        const to = String(link.target ?? "");
        if (!from || !to || from.startsWith("wbs:") || to.startsWith("wbs:")) { action.setError("Links join two activities, not work packages."); return; }
        setMove(null); setPreview(null); setSelected(null); action.clear();
        setLinkDraft({ from, to, type: linkTypeOf[String(link.type)] ?? "FS" });
      }
    };
  });

  const init = useCallback((ganttApi: IApi) => {
    setApi(ganttApi);
    ganttApi.on("select-task", ({ id }) => setSelected(String(id)));
    ganttApi.intercept("show-editor", ({ id }) => {
      if (id && !String(id).startsWith("wbs:")) onOpenRef.current(String(id));
      return false;
    });
    ganttApi.intercept("drag-task", (ev) => ev.top === undefined && handlers.current.canDrag(String(ev.id)));
    ganttApi.intercept("update-task", (ev) => {
      const userEdit = ev.diff !== undefined || ev.inProgress !== undefined || Boolean(ev.task && "progress" in ev.task);
      if (!userEdit) return true;
      if (ev.diff && ev.task && !String(ev.id).startsWith("wbs:")) handlers.current.drag(String(ev.id), ev.task, ev.diff);
      return false;
    });
    ganttApi.intercept("add-link", (ev) => { handlers.current.link(ev.link); return false; });
    const block = ganttApi.intercept as unknown as (name: string, handler: () => boolean) => void;
    for (const name of ["add-task", "delete-task", "copy-task", "cut-task", "paste-task", "move-task", "indent-task", "update-link", "delete-link"]) block.call(ganttApi, name, () => false);
  }, []);

  const goToday = useCallback(() => { void api?.exec("scroll-chart", { date: addDays(new Date(), zoom === "day" ? -3 : zoom === "week" ? -14 : -45) }); }, [api, zoom]);
  useEffect(() => {
    if (!api) return;
    const timer = window.setTimeout(goToday, 60);
    return () => window.clearTimeout(timer);
  }, [api, goToday]);

  function select(id: string) {
    setSelected(id);
    void api?.exec("select-task", { id, show: true });
  }
  function setAllOpen(mode: boolean) {
    if (!api) return;
    for (const task of tasks) if (task.type === "summary") void api.exec("open-task", { id: task.id, mode });
  }
  const toggle = (key: keyof typeof only) => setOnly((current) => ({ ...current, [key]: !current[key] }));

  const counts = {
    late: register.filter((row) => row.late).length,
    critical: register.filter((row) => cpmById.get(row.id)?.critical).length,
    blocked: register.filter((row) => isBlocked(row) && !isFinished(row)).length,
    behind: register.filter((row) => !isFinished(row) && (baseById?.get(row.id)?.finish_slip ?? 0) > 0).length
  };
  const clearOnly = { late: false, critical: false, blocked: false, hideFinished: false, behind: false };
  const chainRecord = chain ? register.find((row) => row.id === chain) : undefined;
  const selectedTask = selected ? tasks.find((task) => task.id === selected) : undefined;
  const selectedRecord = selected ? register.find((row) => row.id === selected) : undefined;
  const filtered = Boolean(search || wbsFilter || chain || Object.values(only).some(Boolean));
  const chip = (on: boolean) => `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition ${on ? "border-[#173b63] bg-[#173b63] text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`;
  const count = (on: boolean, value: number) => <span className={`rounded-full px-2 text-xs ${on ? "bg-white/20" : "bg-slate-100 text-slate-700"}`}>{value}</span>;

  const names = new Map(register.map((row) => [row.id, row]));
  const panel = move
    ? <MovePanel record={names.get(move.id)} preview={preview} busy={action.busy} error={action.error} onSave={() => void saveMove()} onCancel={cancelEdit} />
    : linkDraft
      ? <LinkPanel from={names.get(linkDraft.from)} to={names.get(linkDraft.to)} type={linkDraft.type} busy={action.busy} error={action.error} onSave={() => void saveLink()} onCancel={cancelEdit} />
      : selectedRecord
    ? <ActivityPanel record={selectedRecord} cpm={cpmById.get(selectedRecord.id) ?? null} base={baseById ? baseById.get(selectedRecord.id) ?? null : undefined} links={links} register={register} canEdit={canEdit} chainOn={chain === selectedRecord.id}
      onSelect={select} onOpen={onOpen} onChain={() => setChain(chain === selectedRecord.id ? null : selectedRecord.id)} onClose={() => setSelected(null)} />
    : selectedTask?.info.kind === "package"
      ? <PackagePanel task={selectedTask} info={selectedTask.info} filterable={selectedTask.id !== `wbs:${NONE}`} onFilter={() => { setWbsFilter(selectedTask.id.slice(4)); setSelected(null); }} onClose={() => setSelected(null)} />
      : null;

  return <div className="grid grid-cols-[minmax(0,1fr)]">
    <div className="grid min-w-0 gap-3 border-b border-slate-100 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchToolbar value={search} onChange={setSearch} placeholder="Find an activity, package, location or person" />
        <Select value={wbsFilter} onChange={setWbsFilter} placeholder="All work packages" options={[...wbs].sort(byCode).map((node) => ({ value: node.id, label: `${node.code} ${node.name}` }))} className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 sm:w-auto sm:min-w-48" />
        {wide && <div role="group" aria-label="Zoom" className="inline-flex h-10 overflow-hidden rounded-lg border border-slate-300">
          {(Object.keys(zooms) as Zoom[]).map((key) => <button key={key} type="button" aria-pressed={zoom === key} onClick={() => setZoom(key)} className={`px-3 text-sm font-semibold ${zoom === key ? "bg-[#173b63] text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}>{zoomSet[key].label}</button>)}
        </div>}
        {baselines.data.length > 0 && <label className="inline-flex w-full items-center gap-2 text-sm font-semibold text-slate-600 sm:w-auto">
          <span className="shrink-0">Compare with</span>
          <Select value={baseId ?? OFF} onChange={(value) => { setChosenBase(value); if (value === OFF) setOnly((current) => ({ ...current, behind: false })); }}
            options={[{ value: OFF, label: "No baseline" }, ...baselines.data.map((item) => ({ value: item.id, label: `${item.name} · ${shortDate(new Date(item.created_at))}` }))]}
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 sm:w-auto sm:max-w-64" />
        </label>}
        {canBaseline && <button type="button" className={`${secondaryButtonClass} min-h-10 px-3`} onClick={() => setManaging(true)}><Bookmark size={16} />{baselines.data.length ? "Baselines" : "Save baseline"}</button>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={only.blocked} onClick={() => toggle("blocked")} className={chip(only.blocked)}><Lock size={14} />Cannot start yet{count(only.blocked, counts.blocked)}</button>
        <button type="button" aria-pressed={only.critical} onClick={() => toggle("critical")} className={chip(only.critical)}>Critical{count(only.critical, counts.critical)}</button>
        <button type="button" aria-pressed={only.late} onClick={() => toggle("late")} className={chip(only.late)}>Late{count(only.late, counts.late)}</button>
        {comparing && <button type="button" aria-pressed={only.behind} onClick={() => toggle("behind")} className={chip(only.behind)}>Behind baseline{count(only.behind, counts.behind)}</button>}
        <button type="button" aria-pressed={only.hideFinished} onClick={() => toggle("hideFinished")} className={chip(only.hideFinished)}>Hide finished</button>
        {filtered && <button type="button" className={linkButtonClass} onClick={() => { setSearch(""); setWbsFilter(""); setChain(null); setOnly(clearOnly); }}>Clear filters</button>}
        {wide && <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className={`${secondaryButtonClass} min-h-9 px-3`} aria-pressed={compact} onClick={() => setLayout(compact ? "days" : "compact")}
            title={compact ? "Show a column for every day" : "Combine days into week columns for a shorter, wider view"}>
            {compact ? <CalendarDays size={16} /> : <CalendarRange size={16} />}{compact ? "Day-by-day view" : "Compact view"}
          </button>
          <button type="button" className={`${secondaryButtonClass} min-h-9 px-3`} onClick={goToday}><CalendarClock size={16} />Today</button>
          <button type="button" className={`${secondaryButtonClass} min-h-9 px-3`} title="Open every package" onClick={() => setAllOpen(true)}><ChevronsUpDown size={16} />Expand</button>
          <button type="button" className={`${secondaryButtonClass} min-h-9 px-3`} title="Show only the package rows" onClick={() => setAllOpen(false)}><ChevronsDownUp size={16} />Collapse</button>
        </div>}
      </div>
      {!move && !linkDraft && (action.notice || action.error) && <Notice notice={action.notice} error={action.error} onClose={action.clear} />}
      {comparing && shownComparison && <BaselineBanner comparison={shownComparison} />}
      {chainRecord && <p className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-blue-900"><GitBranch size={16} />Showing only the work linked to <strong>{chainRecord.activity_code} {chainRecord.title}</strong>, before and after it.<button type="button" className={linkButtonClass} onClick={() => setChain(null)}>Show all</button></p>}
      {wide && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        <Legend swatch="bg-blue-300" fill="bg-blue-600">Planned / under way</Legend>
        <Legend swatch="bg-rose-200" fill="bg-rose-600">Critical — no spare time</Legend>
        <span className="inline-flex items-center gap-1.5"><i className="h-0.5 w-5 bg-rose-600" />Critical link</span>
        <Legend swatch="bg-amber-100 ring-1 ring-amber-500" fill="bg-amber-600">Cannot start yet</Legend>
        <Legend swatch="bg-emerald-200" fill="bg-emerald-600">Done</Legend>
        <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rotate-45 bg-[#173b63]" />Milestone</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-3.5 w-0.5 bg-amber-500" />Today</span>
        {comparing && <span className="inline-flex items-center gap-1.5"><i className="h-1 w-7 rounded-sm bg-slate-400" />Baseline (saved plan)</span>}
        <span className="text-slate-500">Darker part of a bar = work done</span>
        {projectFinish && <span className="ml-auto">Forecast finish <strong className="text-slate-900">{day(projectFinish)}</strong></span>}
      </div>}
      {editable && <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500"><MousePointerClick size={14} className="shrink-0" />
        Drag a bar to move it, or drag its left or right end to change how long it takes. To link two activities, click the dot at the end of one bar, then the dot on the other. Nothing is saved until you confirm.</p>}
    </div>

    {tasks.length === 0 ? <Empty>{loading ? "Loading…" : register.length ? "No activities match these filters." : "No activities yet."}</Empty>
      : wide ? <div className={panel ? "grid lg:grid-cols-[minmax(0,1fr)_340px]" : "grid"}>
        <div ref={chartHost} className={`cems-gantt h-[calc(100vh-320px)] min-h-[460px] min-w-0${comparing ? " cems-with-base" : ""}${editable ? " cems-editable" : ""}`}>
          {criticalLinkCss && <style>{criticalLinkCss}</style>}
          {todayLine && createPortal(<div className="cems-today-line" style={{ left: todayLine.left, height: todayLine.height }} title="Today" />, todayLine.target)}
          {overlay && createPortal(<div className="cems-base-layer" aria-hidden="true">
            {overlay.base.map((item) => <i key={item.id} className={item.milestone ? "cems-base-bar cems-base-milestone" : "cems-base-bar"} style={{ left: item.left, top: item.top, width: item.milestone ? undefined : item.width }} />)}
            {overlay.ghost.map((item) => <i key={item.id} className={item.milestone ? "cems-ghost-bar cems-ghost-milestone" : "cems-ghost-bar"} style={{ left: item.milestone ? item.left - item.height / 2 : item.left, top: item.top, height: item.height, width: item.milestone ? item.height : item.width }} />)}
          </div>, overlay.target)}
          <Locale words={mondayFirst}><Willow fonts={false}>
            <Tooltip api={api ?? undefined} content={TaskTip}>
              <Gantt init={init} readonly={!editable} tasks={tasks} links={ganttLinks} taskTypes={taskTypes} scales={zoomSet[zoom].scales} cellWidth={zoomSet[zoom].cellWidth}
                start={range.start} end={range.end} lengthUnit="day" cellHeight={comparing ? 40 : 36} scaleHeight={30} gridWidth={390} columns={columns} taskTemplate={BarLabel} highlightTime={highlightTime} />
            </Tooltip>
          </Willow></Locale>
        </div>
        {panel && <div className="border-t border-slate-200 lg:border-l lg:border-t-0">{panel}</div>}
      </div>
      : <WeekList rows={rows} cpmById={cpmById} baseById={baseById} selected={selected} onSelect={(id) => setSelected(selected === id ? null : id)} panel={panel} />}
    {managing && <BaselineDialog projectId={projectId} baselines={baselines.data} onClose={() => setManaging(false)}
      onSaved={(saved) => { setManaging(false); baselines.setData((current) => [saved, ...current]); setChosenBase(saved.id); }}
      onDeleted={(id) => { baselines.setData((current) => current.filter((item) => item.id !== id)); if (chosenBase === id) setChosenBase(""); }} />}
  </div>;
}

function Legend({ swatch, fill, children }: { swatch: string; fill: string; children: string }) {
  return <span className="inline-flex items-center gap-1.5"><i className={`flex h-3 w-7 overflow-hidden rounded-sm ${swatch}`}><i className={`h-full w-3 ${fill}`} /></i>{children}</span>;
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid grid-cols-[110px_1fr] gap-2 py-1.5 text-sm"><dt className="text-slate-500">{label}</dt><dd className="min-w-0 font-medium text-slate-800">{children}</dd></div>;
}

function ActivityPanel({ record, cpm, base, links, register, canEdit, chainOn, onSelect, onOpen, onChain, onClose }: {
  record: ActivityRecord; cpm: Cpm; base: Base; links: ScheduleLink[]; register: ActivityRecord[]; canEdit: boolean; chainOn: boolean;
  onSelect: (id: string) => void; onOpen: (id: string) => void; onChain: () => void; onClose: () => void;
}) {
  const names = new Map(register.map((row) => [row.id, row]));
  const before = links.filter((link) => link.successor_id === record.id);
  const after = links.filter((link) => link.predecessor_id === record.id);
  const readiness = readinessLabels[record.readiness] ?? record.readiness;
  const linkItem = (link: ScheduleLink, otherId: string, wording: string) => {
    const other = names.get(otherId);
    return <li key={link.id}><button type="button" onClick={() => onSelect(otherId)} className="grid w-full gap-0.5 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50">
      <span className="truncate text-sm font-semibold text-slate-800"><span className="text-blue-700">{other?.activity_code}</span> {other?.title ?? "Unknown activity"}</span>
      <span className="text-xs text-slate-500">{wording}{lagWording(link.lag_days)}{other ? ` · ${other.status}` : ""}</span>
    </button></li>;
  };
  return <aside className="grid content-start gap-4 p-4" aria-label="Activity details">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0"><p className="text-xs font-semibold text-blue-700">{record.activity_code}</p><h3 className="font-display text-lg font-bold leading-snug text-[#173b63]">{record.title}</h3></div>
      <button type="button" aria-label="Close details" onClick={onClose} className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X size={18} /></button>
    </div>
    <div className="flex flex-wrap gap-1.5">
      <Pill>{record.status}</Pill>
      {!isFinished(record) && record.status !== "In progress" && <Pill tone={isBlocked(record) ? "amber" : record.readiness === "Ready to start" ? "green" : "blue"}>{readiness}</Pill>}
      {cpm?.critical && !isFinished(record) && <Pill tone="red">Critical</Pill>}
      {record.late && <Pill tone="red">Late</Pill>}
    </div>
    <div className="grid gap-1"><span className="text-xs font-semibold text-slate-600">{Math.round(Number(record.percent) || 0)}% done</span><ProgressBar value={(Number(record.percent) || 0) / 100} /></div>
    <dl className="divide-y divide-slate-100 border-y border-slate-100">
      <DetailRow label="Planned">{day(record.start_date)} → {day(record.finish_date)}</DetailRow>
      {base !== undefined && <DetailRow label="Baseline">{base?.start_date && base.finish_date
        ? <span className="grid">{day(base.start_date)} → {day(base.finish_date)}{base.finish_slip !== null && <span className={`text-xs font-semibold ${slipTone(base.finish_slip)}`}>{slipText(base.finish_slip)}</span>}</span>
        : <span className="text-slate-500">Added after the baseline</span>}</DetailRow>}
      {(record.actual_start || record.actual_finish) && <DetailRow label="Actual">{day(record.actual_start)} → {record.actual_finish ? day(record.actual_finish) : "under way"}</DetailRow>}
      <DetailRow label="Length">{record.duration_days === 0 ? "Milestone" : `${record.duration_days} working days`}</DetailRow>
      {!isFinished(record) && spareText(cpm) && <DetailRow label="Spare time"><span className={cpm?.critical ? "text-rose-700" : ""}>{spareText(cpm)}</span></DetailRow>}
      <DetailRow label="Work package">{record.wbs_code ? `${record.wbs_code} ${record.wbs_name ?? ""}` : "—"}</DetailRow>
      {record.location_name && <DetailRow label="Location">{record.location_name}</DetailRow>}
      {record.responsible_name && <DetailRow label="Responsible">{record.responsible_name}</DetailRow>}
    </dl>
    {record.status === "Not started" && (record.blockers.length > 0 ? <BlockerList row={record} />
      : <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800"><Check size={16} />Nothing is blocking this. It can start.</p>)}
    <section className="grid gap-1">
      <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Work before ({before.length})</h4>
      {before.length ? <ul>{before.map((link) => linkItem(link, link.predecessor_id, beforeWording[link.link_type]))}</ul> : <p className="text-sm text-slate-500">Nothing has to happen first.</p>}
    </section>
    <section className="grid gap-1">
      <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Work after ({after.length})</h4>
      {after.length ? <ul>{after.map((link) => linkItem(link, link.successor_id, afterWording[link.link_type]))}</ul> : <p className="text-sm text-slate-500">Nothing waits for this.</p>}
    </section>
    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
      {canEdit && <button type="button" className={`${secondaryButtonClass} min-h-9 px-3`} onClick={() => onOpen(record.id)}><Pencil size={15} />Edit</button>}
      {(before.length > 0 || after.length > 0) && <button type="button" className={`${secondaryButtonClass} min-h-9 px-3`} aria-pressed={chainOn} onClick={onChain}><GitBranch size={15} />{chainOn ? "Show all work" : "Show only linked work"}</button>}
    </div>
  </aside>;
}

function EditHeader({ eyebrow, title, onClose }: { eyebrow: string; title: string; onClose: () => void }) {
  return <div className="flex items-start justify-between gap-2">
    <div className="min-w-0"><p className="text-xs font-semibold text-blue-700">{eyebrow}</p><h3 className="font-display text-lg font-bold leading-snug text-[#173b63]">{title}</h3></div>
    <button type="button" aria-label="Cancel" onClick={onClose} className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X size={18} /></button>
  </div>;
}

const dateRange = (start: string, finish: string) => start === finish ? day(start) : `${day(start)} → ${day(finish)}`;

function MovePanel({ record, preview, busy, error, onSave, onCancel }: {
  record: ActivityRecord | undefined; preview: MovePreview | null; busy: boolean; error: string | null; onSave: () => void; onCancel: () => void;
}) {
  const title = record ? `${record.activity_code} ${record.title}` : "Activity";
  const own = preview?.changes.find((change) => !change.pushed);
  const pushed = preview?.changes.filter((change) => change.pushed) ?? [];
  const earlier = own ? own.to_start < own.from_start : false;
  const finishShift = preview?.finish_before && preview.finish_after ? dayDiff(localDate(preview.finish_before), localDate(preview.finish_after)) : 0;
  return <aside className="grid content-start gap-4 p-4" aria-label="Move activity">
    <EditHeader eyebrow="Change dates" title={title} onClose={onCancel} />
    {error && <Notice error={error} />}
    {!preview && !error && <p className="text-sm text-slate-500">Checking what else has to move…</p>}
    {preview && <>
      {own ? <div className="grid gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-950">
        <span className="text-xs font-semibold uppercase tracking-wide text-blue-700">New dates</span>
        <span className="text-slate-500 line-through">{dateRange(own.from_start, own.from_finish)}</span>
        <strong>{dateRange(own.to_start, own.to_finish)} · {own.duration_days === 0 ? "milestone" : plural(own.duration_days, "working day")}</strong>
      </div> : <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">It lands on the same working days, so nothing changes.</p>}
      {pushed.length > 0 && <section className="grid gap-1">
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Also moves ({pushed.length}) — work that waits for it</h4>
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">{pushed.map((change) => {
          const shift = dayDiff(localDate(change.from_start), localDate(change.to_start));
          return <li key={change.id} className="grid gap-0.5 px-3 py-2 text-sm">
            <span className="flex items-start justify-between gap-2"><span className="min-w-0 font-semibold text-slate-800"><span className="text-blue-700">{change.code}</span> {change.title}</span><span className="shrink-0 text-xs font-semibold text-rose-700">+{plural(shift, "day")}</span></span>
            <span className="text-xs text-slate-500">{dateRange(change.to_start, change.to_finish)}</span>
          </li>;
        })}</ul>
      </section>}
      {own && pushed.length === 0 && !earlier && <p className="text-sm text-slate-600">Nothing else needs to move.</p>}
      {earlier && <p className="text-sm text-slate-600">Work that follows stays where it is. Move it too if you want to bring it forward.</p>}
      {preview.held.length > 0 && <div className="grid gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <strong>Already started, so not moved:</strong>
        <ul className="grid gap-0.5">{preview.held.map((item) => <li key={item.id}>• {item.code} {item.title} ({item.status.toLowerCase()}): would need to start {day(item.needed_start)}</li>)}</ul>
        <span className="text-xs">Check this with the site team.</span>
      </div>}
      {preview.too_early.length > 0 && <div className="grid gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <strong>Earlier than the order of work allows:</strong>
        <ul className="grid gap-0.5">{preview.too_early.map((item) => <li key={item.id}>• {item.code} {item.title} {linkSentence[item.link_type][0]} first</li>)}</ul>
        <span className="text-xs">You can still save. It will show as “cannot start yet” until then.</span>
      </div>}
      {preview.finish_before && preview.finish_after && <p className={`text-sm ${finishShift > 0 ? "font-semibold text-rose-700" : finishShift < 0 ? "font-semibold text-emerald-700" : "text-slate-600"}`}>
        Project finish {finishShift === 0 ? `stays ${day(preview.finish_after)}` : `${day(preview.finish_before)} → ${day(preview.finish_after)} (${finishShift > 0 ? `${plural(finishShift, "day")} later` : `${plural(-finishShift, "day")} earlier`})`}
      </p>}
    </>}
    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
      <button type="button" className={primaryButtonClass} disabled={busy || !preview || !own} onClick={onSave}><Check size={16} />{busy && preview ? "Saving…" : pushed.length ? `Save ${pushed.length + 1} changes` : "Save"}</button>
      <button type="button" className={secondaryButtonClass} onClick={onCancel}>Cancel</button>
    </div>
  </aside>;
}

function LinkPanel({ from, to, type, busy, error, onSave, onCancel }: {
  from: ActivityRecord | undefined; to: ActivityRecord | undefined; type: LinkType; busy: boolean; error: string | null; onSave: () => void; onCancel: () => void;
}) {
  const [before, after] = linkSentence[type];
  const name = (row: ActivityRecord | undefined) => <strong className="text-slate-900"><span className="text-blue-700">{row?.activity_code}</span> {row?.title ?? "Unknown activity"}</strong>;
  return <aside className="grid content-start gap-4 p-4" aria-label="Add link">
    <EditHeader eyebrow="Order of work" title="Add a link" onClose={onCancel} />
    {error && <Notice error={error} />}
    <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm leading-relaxed text-blue-950">{name(from)} {before} before {name(to)} {after}.</p>
    <p className="text-xs text-slate-500">Dates are not moved when you add a link. If the second activity now starts too early, it shows as “cannot start yet”. Drag it later, or drag the first one to push it.</p>
    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
      <button type="button" className={primaryButtonClass} disabled={busy} onClick={onSave}><Link2 size={16} />{busy ? "Saving…" : "Add link"}</button>
      <button type="button" className={secondaryButtonClass} onClick={onCancel}>Cancel</button>
    </div>
  </aside>;
}

function PackagePanel({ task, info, filterable, onFilter, onClose }: { task: TimelineTask; info: PackageInfo; filterable: boolean; onFilter: () => void; onClose: () => void }) {
  return <aside className="grid content-start gap-4 p-4" aria-label="Work package details">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0"><p className="text-xs font-semibold text-blue-700">Work package</p><h3 className="font-display text-lg font-bold leading-snug text-[#173b63]">{task.text}</h3></div>
      <button type="button" aria-label="Close details" onClick={onClose} className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X size={18} /></button>
    </div>
    <div className="grid gap-1"><span className="text-xs font-semibold text-slate-600">{task.progress ?? 0}% done</span><ProgressBar value={(task.progress ?? 0) / 100} /></div>
    <dl className="divide-y divide-slate-100 border-y border-slate-100">
      {task.start && task.end && <DetailRow label="Dates">{shortDate(task.start)} → {shortDate(addDays(task.end, -1))}</DetailRow>}
      <DetailRow label="Activities">{info.total}</DetailRow>
      <DetailRow label="Done">{info.done}</DetailRow>
      <DetailRow label="Cannot start">{info.blocked ? <span className="text-amber-700">{info.blocked}</span> : 0}</DetailRow>
      <DetailRow label="Late">{info.late ? <span className="text-rose-700">{info.late}</span> : 0}</DetailRow>
    </dl>
    {filterable && <button type="button" className={`${secondaryButtonClass} min-h-9 w-max px-3`} onClick={onFilter}>Show only this package</button>}
  </aside>;
}

const stripe: Record<string, string> = { "act-done": "bg-emerald-500", "act-critical": "bg-rose-500", "act-blocked": "bg-amber-500", "act-cancelled": "bg-slate-300", milestone: "bg-[#173b63]", task: "bg-blue-500" };

function WeekList({ rows, cpmById, baseById, selected, onSelect, panel }: { rows: ActivityRecord[]; cpmById: Map<string, Cpm>; baseById: Map<string, BaselineActivity> | null; selected: string | null; onSelect: (id: string) => void; panel: ReactNode }) {
  const now = new Date();
  const monday = (date: Date) => addDays(date, 1 - isoWeekday(date));
  const thisWeek = monday(new Date(now.getFullYear(), now.getMonth(), now.getDate())).getTime();
  const weeks = new Map<number, ActivityRecord[]>();
  for (const row of [...rows].sort(byStart)) {
    const key = monday(localDate(row.start_date)).getTime();
    weeks.set(key, [...(weeks.get(key) ?? []), row]);
  }
  const label = (key: number) => key === thisWeek ? "This week" : key === addDays(new Date(thisWeek), 7).getTime() ? "Next week" : `Week of ${shortDate(new Date(key))}`;
  return <div className="grid">{[...weeks.entries()].map(([key, items]) => <section key={key}>
    <h3 className={`sticky top-0 z-10 border-b border-slate-100 px-4 py-2 text-xs font-bold uppercase tracking-wide ${key === thisWeek ? "bg-amber-50 text-amber-800" : "bg-slate-50 text-slate-600"}`}>{label(key)} · {items.length}</h3>
    <ul className="divide-y divide-slate-100">{items.map((row) => {
      const blocked = isBlocked(row) && !isFinished(row);
      const slip = baseById?.get(row.id)?.finish_slip ?? null;
      return <li key={row.id}>
        <button type="button" onClick={() => onSelect(row.id)} aria-expanded={selected === row.id} className="flex w-full gap-3 px-4 py-3 text-left">
          <i className={`w-1.5 shrink-0 rounded-full ${stripe[barType(row, cpmById.get(row.id) ?? null)]}`} />
          <span className="grid min-w-0 flex-1 gap-1">
            <span className="flex items-start justify-between gap-2"><span className="min-w-0"><strong className="block text-xs text-blue-700">{row.activity_code}</strong><span className="block font-semibold text-slate-900">{row.title}</span></span><Pill>{row.status}</Pill></span>
            <span className={`text-sm ${row.late ? "font-semibold text-rose-700" : "text-slate-600"}`}>{day(row.start_date)} → {day(row.finish_date)}{row.late ? " · late" : ""}</span>
            {slip !== null && slip !== 0 && <span className={`text-xs font-semibold ${slipTone(slip)}`}>{slipText(slip)}</span>}
            {blocked && row.blockers[0] && <span className="flex items-start gap-1.5 text-sm text-amber-800"><Lock size={14} className="mt-0.5 shrink-0" />{row.blockers[0].text}{row.blockers.length > 1 ? ` (+${row.blockers.length - 1} more)` : ""}</span>}
            <ProgressBar value={(Number(row.percent) || 0) / 100} />
          </span>
        </button>
        {selected === row.id && panel && <div className="border-t border-slate-100 bg-slate-50/60">{panel}</div>}
      </li>;
    })}</ul>
  </section>)}</div>;
}
