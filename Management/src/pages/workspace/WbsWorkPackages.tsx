import { Fragment, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Boxes, ChartBar, Check, ChevronDown, ChevronRight, ClipboardList, Clock, Copy, FileText, GitBranch, History, Layers, Lock, Map, Network, Package, Paperclip, Plus, ShieldCheck, Wrench } from "lucide-react";
import { api, ApiError, type ActivityRecord, type TreeRecord, type WbsDetail, type WbsHistoryEvent, type WbsImpact, type WbsLink, type WbsProgress, LINK_TYPE_LABELS, PROGRESS_METHOD_LABELS } from "../../lib/api";
import { Dialog, Empty, MetricCompact, ModuleFrame, Notice, Pagination, Panel, Pill, ProgressBar, Select, TableToolbar, TabBar, day, inputClass, labelClass, linkButtonClass, money, num, secondaryButtonClass, tdClass, text, thClass, useAction, useLoader, usePage } from "./modules/components";
import { useRefs } from "./modules/refs";
import { ActivitySequence, ApplySequenceDialog, BlockerList, ReadinessToggle, StepCell, materialAlertHelp, materialAlertTone, needsOrdering, useExpanded } from "./modules/readiness";
import { ActivityDialog } from "./PlanningSchedule";
import { suggestWbs } from "../../lib/wbs-match";
import type { Can, ModuleName, ModulePageProps } from "./modules/types";

type Mode = "WBS" | "Locations";
type Option = { value: string; label: string };
type Row = TreeRecord & { depth: number; hasChildren: boolean };
type Navigate = (module: ModuleName) => void;

const wbsTypes = [{ value: "phase", label: "Phase" }, { value: "package", label: "Work package" }, { value: "subpackage", label: "Sub-package" }, { value: "area", label: "Area" }];
const locationTypes = [{ value: "site", label: "Site" }, { value: "building", label: "Block / building" }, { value: "level", label: "Level / floor" }, { value: "zone", label: "Zone" }];
const statusHelp: Record<string, string> = {
  "Not started": "No execution started", "In progress": "Actual work started", "On hold": "Work temporarily stopped",
  Completed: "Work completed and verified", Cancelled: "Scope formally cancelled"
};
const priorities = ["Low", "Normal", "High", "Critical"].map((value) => ({ value, label: value }));
const typeLabel = (mode: Mode, type: string) => (mode === "WBS" ? wbsTypes : locationTypes).find((item) => item.value === type)?.label ?? type;
const childType: Record<string, string> = { phase: "package", package: "subpackage", subpackage: "subpackage", area: "package", site: "building", building: "level", level: "zone", zone: "zone" };
const isPackage = (type: string) => type === "package" || type === "subpackage";
const activityDone = (status: string) => status === "Complete" || status === "Completed";

const statusTone = (status: string) => status === "Completed" ? "green" : status === "In progress" ? "blue" : status === "On hold" ? "amber" : status === "Cancelled" ? "red" : undefined;
const statusTitle = (row: TreeRecord) => `${statusHelp[row.status ?? ""] ?? ""}${row.status === "On hold" || row.status === "Cancelled" ? " (set manually)" : (row.activities_total ?? 0) > 0 ? " (automatic, from activities)" : ""}`;

function ordered(rows: TreeRecord[]) {
  const ids = new Set(rows.map((row) => row.id));
  const children = new globalThis.Map<string | null, TreeRecord[]>();
  for (const row of rows) {
    const key = row.parent_id && ids.has(row.parent_id) ? row.parent_id : null;
    children.set(key, [...(children.get(key) ?? []), row]);
  }
  const result: Row[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const row of (children.get(parent) ?? []).sort((left, right) => left.code.localeCompare(right.code, undefined, { numeric: true }))) {
      result.push({ ...row, depth, hasChildren: children.has(row.id) });
      walk(row.id, depth + 1);
    }
  };
  walk(null, 0);
  return result;
}

function visible(rows: Row[], collapsed: Set<string>) {
  const result: Row[] = [];
  let hideBelow: number | null = null;
  for (const row of rows) {
    if (hideBelow !== null && row.depth > hideBelow) continue;
    hideBelow = collapsed.has(row.id) ? row.depth : null;
    result.push(row);
  }
  return result;
}

type AddActivity = (wbsId: string) => void;

function Progress({ value }: { value: number | null | undefined }) {
  return value === null || value === undefined ? <span className="text-xs text-slate-400">—</span> : <ProgressBar value={value / 100} />;
}

export function WbsWorkPackages({ projectLabel, selectedProjectId, can, onNavigate }: ModulePageProps) {
  const [mode, setMode] = useState<Mode>("WBS");
  const [open, setOpen] = useState<{ id: string; section?: string } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const openItem = (id: string, section?: string) => setOpen({ id, section });
  return <ModuleFrame title="Work Breakdown Structure (WBS) & Work Packages" description="Organise, define and manage construction scope and where it takes place." projectLabel={projectLabel}>
    <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={["WBS", "Locations"]} active={mode} onChange={(value) => { setMode(value as Mode); setOpen(null); }} /></section>
    {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
    {!selectedProjectId ? <Panel title="Structure" icon={Network}><Empty>Select a project first.</Empty></Panel>
      : mode === "WBS" && open ? <WbsDetailView key={`${open.id}:${version}`} projectId={selectedProjectId} id={open.id} section={open.section} can={can} onNavigate={onNavigate} onAddActivity={setAdding} onBack={() => setOpen(null)} onOpen={openItem} />
      : <Tree key={`${mode}:${version}`} mode={mode} projectId={selectedProjectId} can={can} onNavigate={onNavigate} onAddActivity={setAdding} onOpen={openItem} />}
    {adding && <ActivityDialog projectId={selectedProjectId} editing={{ wbs_node_id: adding }} canEdit={can("schedule_activities.edit")} onClose={() => setAdding(null)}
      onSaved={(message) => { setAdding(null); setNotice(`${message} It is in the Planning & Schedule register too.`); setVersion((current) => current + 1); }} />}
  </ModuleFrame>;
}

function Unassigned({ projectId, rows: looseRows, loading, canEdit, nodes, locations, onAssigned }: { projectId: string; rows: ActivityRecord[]; loading: boolean; canEdit: boolean; nodes: TreeRecord[]; locations: TreeRecord[]; onAssigned: () => void }) {
  const action = useAction();
  const [picked, setPicked] = useState<Record<string, string>>({});
  if (looseRows.length === 0) return <Panel title="Activities not yet in the WBS" icon={ClipboardList}><Empty>{loading ? "Loading…" : "All activities are in the WBS."}</Empty></Panel>;
  const options = nodes.filter((node) => node.status !== "Cancelled" && node.type !== "phase").map((node) => ({ value: node.id, label: `${node.code} — ${node.name}` }));
  const choiceFor = (row: ActivityRecord) => picked[row.id] ?? suggestWbs(row.title, nodes, locations.find((place) => place.id === row.location_id)?.path, locations)?.id ?? "";
  const ready = looseRows.filter((row) => choiceFor(row));

  async function assign(rows: ActivityRecord[]) {
    const failed: string[] = [];
    await action.run(async () => {
      for (const row of rows) {
        try { await api.updateActivity(projectId, row.id, { wbs_node_id: choiceFor(row) }); }
        catch (reason) { failed.push(`${row.activity_code}: ${(reason as Error).message}`); }
      }
      if (failed.length) throw new Error(failed.join("\n"));
    }, `${rows.length === 1 ? "Activity" : `${rows.length} activities`} added to the WBS.`);
    setPicked({}); onAssigned();
  }

  return <Panel title={`Activities not yet in the WBS (${looseRows.length})`} icon={ClipboardList} action={canEdit && ready.length > 1 ? `Add all ${ready.length} matched` : undefined} onAction={() => void assign(ready)}>
    <div className="grid gap-2 p-3">
      <Notice error={action.error} notice={action.notice} onClose={action.clear} />
      <p className="text-xs text-slate-500">These were added in Planning & Schedule without a work package. A match is suggested from each name — check it and press Add.</p>
      <ul className="grid gap-1.5">{looseRows.map((row) => <li key={row.id} className="grid items-center gap-2 sm:grid-cols-[1fr_320px_auto]">
        <span className="text-sm"><strong className="text-blue-700">{row.activity_code}</strong> {row.title}{row.location_name && <small className="text-slate-500"> · {row.location_name}</small>}</span>
        <Select value={choiceFor(row)} onChange={(value) => setPicked((current) => ({ ...current, [row.id]: value }))} options={options} placeholder="No match — choose" />
        <button type="button" disabled={!canEdit || action.busy || !choiceFor(row)} className={secondaryButtonClass} onClick={() => void assign([row])}>Add</button>
      </li>)}</ul>
    </div>
  </Panel>;
}

function Tree({ mode, projectId, can, onNavigate, onAddActivity, onOpen }: { mode: Mode; projectId: string; can: Can; onNavigate: Navigate; onAddActivity: AddActivity; onOpen: (id: string, section?: string) => void }) {
  const list = useLoader(() => mode === "WBS" ? api.listWbs(projectId) : api.listLocations(projectId), [projectId, mode], [] as TreeRecord[]);
  const refs = useRefs(projectId, mode === "WBS" ? ["locations", "members"] : []);
  const action = useAction();
  const [editing, setEditing] = useState<Partial<TreeRecord> | null>(null);
  const [removing, setRemoving] = useState<{ row: Row; impact: WbsImpact } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [fixing, setFixing] = useState(false);
  const activities = useLoader(() => mode === "WBS" ? api.listActivities(projectId) : Promise.resolve([] as ActivityRecord[]), [projectId, mode], [] as ActivityRecord[]);
  const loose = { ...activities, data: activities.data.filter((item) => !item.wbs_node_id && item.status !== "Cancelled") };
  const [showing, setShowing] = useState<Set<string>>(new Set());
  const permission = mode === "WBS" ? "wbs_nodes" : "locations";
  const all = ordered(list.data);
  const direct = new globalThis.Map<string, ActivityRecord[]>();
  for (const item of activities.data) if (item.wbs_node_id) direct.set(item.wbs_node_id, [...(direct.get(item.wbs_node_id) ?? []), item]);
  for (const group of direct.values()) group.sort((left, right) => left.sequence_rank - right.sequence_rank);
  const pathOf = new globalThis.Map(list.data.map((node) => [node.id, node.path]));
  const readinessUnder = (row: Row) => {
    const inside = activities.data.filter((item) => { const path = item.wbs_node_id ? pathOf.get(item.wbs_node_id) : undefined; return path === row.path || Boolean(path?.startsWith(`${row.path}.`)); });
    return { ready: inside.filter((item) => item.readiness === "Ready to start").length, waiting: inside.filter((item) => item.readiness.startsWith("Waiting")).length };
  };
  const toggleActivities = (id: string) => setShowing((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const filtering = Boolean(search || typeFilter);
  const rows = filtering
    ? all.filter((row) => (!typeFilter || row.type === typeFilter || (typeFilter === "package" && row.type === "subpackage")) && `${row.code} ${row.name} ${row.type} ${row.status ?? ""} ${row.description ?? ""}`.toLowerCase().includes(search.toLowerCase()))
    : visible(all, collapsed);
  const { rows: pageRows, ...paging } = usePage(rows, `${mode}|${search}|${typeFilter}|${collapsed.size}`);
  const phases = all.filter((row) => row.type === "phase");
  const packages = all.filter((row) => isPackage(row.type));
  const roots = all.filter((row) => row.depth === 0);
  const activityTotal = roots.reduce((sum, row) => sum + (row.activities_total ?? 0), 0);
  const activityDone = roots.reduce((sum, row) => sum + (row.activities_completed ?? 0), 0);
  const completed = (items: Row[]) => items.filter((row) => row.status === "Completed").length;

  function toggle(id: string) {
    setCollapsed((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }

  async function startRemove(row: Row) {
    if (mode === "Locations") {
      if (!window.confirm(`Delete ${row.code} ${row.name}?`)) return;
      const done = await action.run(() => api.deleteLocation(projectId, row.id), "Deleted.");
      if (done !== undefined) void list.reload();
      return;
    }
    const impact = await action.run(() => api.getWbsImpact(projectId, row.id));
    if (impact) setRemoving({ row, impact });
  }

  async function duplicate(row: Row) {
    const includeChildren = row.hasChildren ? window.confirm(`Duplicate ${row.code} ${row.name} together with the items under it?\n\nOK = with sub-items, Cancel = this item only.`) : false;
    const copy = await action.run(() => api.duplicateWbs(projectId, row.id, includeChildren), "Duplicated.");
    if (copy) void list.reload();
  }

  return <>
    {mode === "WBS" && <section className="grid gap-3 sm:grid-cols-3">
      <MetricCompact label={`Phases · ${completed(phases)} completed`} value={num(phases.length)} icon={Layers} onClick={() => setTypeFilter(typeFilter === "phase" ? "" : "phase")} />
      <MetricCompact label={`Work packages · ${completed(packages)} completed`} value={num(packages.length)} icon={Package} onClick={() => setTypeFilter(typeFilter === "package" ? "" : "package")} />
      <MetricCompact label={`Total activities · ${num(activityTotal - activityDone)} open · ${num(activityDone)} completed`} value={num(activityTotal)} icon={ClipboardList} onClick={() => onNavigate("Planning & Schedule")} />
    </section>}
    {mode === "WBS" && loose.data.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <span>{loose.data.length} older {loose.data.length === 1 ? "activity has" : "activities have"} no WBS item.</span>
      <button type="button" className="text-xs font-bold text-amber-900 underline" onClick={() => setFixing((current) => !current)}>{fixing ? "Hide" : "Fix now"}</button>
    </div>}
    {mode === "WBS" && fixing && loose.data.length > 0 && <Unassigned projectId={projectId} rows={loose.data} loading={loose.loading} canEdit={can("schedule_activities.edit")} nodes={list.data} locations={(refs.rows.locations ?? []) as TreeRecord[]} onAssigned={() => { void loose.reload(); void list.reload(); }} />}
    <Panel title={mode === "WBS" ? "Work breakdown structure" : "Locations"} icon={mode === "WBS" ? Network : Map} action={can(`${permission}.create`) ? (mode === "WBS" ? "Add WBS item" : "Add location") : undefined} onAction={() => setEditing({})} primaryAction>
      <div className="grid gap-2 p-3">
        <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
        <TableToolbar
          search={search}
          onSearch={setSearch}
          placeholder={mode === "WBS" ? "Search WBS code, name or description…" : "Search locations…"}
          filterValue={typeFilter}
          onFilterChange={setTypeFilter}
          filterOptions={mode === "WBS" ? wbsTypes : locationTypes}
          filterLabel={mode === "WBS" ? "All types" : "All location types"}
        />
        {!filtering && all.some((row) => row.hasChildren) && <div className="flex gap-3">
          <button type="button" className={linkButtonClass} onClick={() => setCollapsed(new Set())}>Expand all</button>
          <button type="button" className={linkButtonClass} onClick={() => setCollapsed(new Set(all.filter((row) => row.hasChildren).map((row) => row.id)))}>Collapse all</button>
        </div>}
        {mode === "WBS" && direct.size > 0 && <div className="flex gap-3">
          <button type="button" className={linkButtonClass} onClick={() => setShowing(new Set(direct.keys()))}>Show all activities</button>
          {showing.size > 0 && <button type="button" className={linkButtonClass} onClick={() => setShowing(new Set())}>Hide activities</button>}
        </div>}
      </div>
      {rows.length === 0 ? <Empty>{list.loading ? "Loading…" : filtering ? "No items match." : mode === "WBS" ? "No WBS items yet. Start with a phase such as Substructure." : "No locations yet. Start with a block or building."}</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[960px] text-left">
        <thead><tr>{["Code / name", "Type", ...(mode === "WBS" ? ["Locations", "Planned", "Activities", "Progress", "Status"] : []), ""].map((heading, index) => <th key={index} className={thClass}>{heading}</th>)}</tr></thead>
        <tbody>{pageRows.map((row) => <Fragment key={row.id}><tr onClick={mode === "WBS" ? () => onOpen(row.id) : undefined} title={mode === "WBS" ? "Open" : undefined} className={`border-t border-slate-100 hover:bg-slate-50 ${mode === "WBS" ? "cursor-pointer hover:bg-blue-50/60" : ""} ${row.status === "Cancelled" ? "opacity-60" : ""}`}>
          <td className={tdClass}><div style={{ paddingLeft: filtering ? 0 : row.depth * 20 }} className="flex items-center gap-2">
            {!filtering && (row.hasChildren
              ? <button type="button" aria-label={collapsed.has(row.id) ? "Expand" : "Collapse"} onClick={(event) => { event.stopPropagation(); toggle(row.id); }} className="text-slate-500 hover:text-slate-800">{collapsed.has(row.id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</button>
              : <span className="w-3.5" />)}
            <strong className="text-blue-700">{row.code}</strong>
            <span className={`text-slate-800 ${row.type === "phase" ? "font-bold" : ""} ${row.status === "Cancelled" ? "line-through" : ""}`}>{row.name}</span>
          </div></td>
          <td className={tdClass}>{typeLabel(mode, row.type)}</td>
          {mode === "WBS" && <>
            <td className={tdClass}>{(row.location_ids ?? []).length === 0 ? "—" : (row.location_ids ?? []).length === 1 ? refs.label("locations", row.location_ids![0]) : `${refs.label("locations", row.location_ids![0])} +${row.location_ids!.length - 1}`}</td>
            <td className={tdClass}>{row.planned_start || row.planned_finish ? `${day(row.planned_start)} → ${day(row.planned_finish)}` : "—"}</td>
            <td className={tdClass}>{(row.activities_total ?? 0) > 0
              ? <span className="text-slate-700" title={`${num(row.activities_open ?? 0)} open · ${num(row.activities_completed ?? 0)} completed`}>
                  {direct.has(row.id)
                    ? <button type="button" aria-expanded={showing.has(row.id)} className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline" onClick={(event) => { event.stopPropagation(); toggleActivities(row.id); }}>
                        {showing.has(row.id) ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{num(row.activities_total)} {row.activities_total === 1 ? "activity" : "activities"}
                      </button>
                    : <>{num(row.activities_total)} {row.activities_total === 1 ? "activity" : "activities"}</>}
                  {(() => { const counts = readinessUnder(row); return counts.ready + counts.waiting > 0 && <small className="block text-[10px]">{counts.ready > 0 && <span className="text-emerald-700">{counts.ready} ready</span>}{counts.ready > 0 && counts.waiting > 0 && " · "}{counts.waiting > 0 && <span className="text-amber-700">{counts.waiting} waiting</span>}</small>; })()}
                  {row.hasChildren && (row.activities ?? 0) > 0 && <small className="block text-[10px] text-amber-700">{row.activities} directly under {row.type === "phase" ? "the phase" : "this item"}</small>}
                </span>
              : can("schedule_activities.create") && row.status !== "Cancelled" ? <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-blue-700" onClick={(event) => { event.stopPropagation(); onAddActivity(row.id); }}><Plus size={12} />Add</button> : <span className="text-xs text-slate-400">0</span>}</td>
            <td className={tdClass}>{row.progress_percent === null || row.progress_percent === undefined ? <Progress value={null} /> : <button type="button" title="See how this is calculated" className="w-full text-left" onClick={(event) => { event.stopPropagation(); onOpen(row.id, "progress"); }}><Progress value={row.progress_percent} /></button>}</td>
            <td className={tdClass}>{row.status ? <span title={statusTitle(row)}><Pill tone={statusTone(row.status)}>{row.status}</Pill></span> : "—"}</td>
          </>}
          <td className={`${tdClass} text-right`} onClick={(event) => event.stopPropagation()}><div className="flex justify-end gap-3">
            {can(`${permission}.create`) && row.status !== "Cancelled" && <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-slate-600" onClick={() => setEditing({ parent_id: row.id, type: childType[row.type] })}><Plus size={12} />Child</button>}
            {can(`${permission}.edit`) && <button type="button" className={linkButtonClass} onClick={() => mode === "WBS" ? onOpen(row.id, "edit") : setEditing(row)}>Edit</button>}
            {mode === "WBS" && can("wbs_nodes.create") && <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-slate-600" onClick={() => void duplicate(row)}><Copy size={12} />Duplicate</button>}
            {can(`${permission}.delete`) && <button type="button" className="text-xs font-bold text-red-600" onClick={() => void startRemove(row)}>Delete</button>}
          </div></td>
        </tr>
        {mode === "WBS" && showing.has(row.id) && direct.has(row.id) && <tr className="bg-slate-50/60">
          <td colSpan={8} className="px-3 pb-3 pt-1"><div style={{ paddingLeft: filtering ? 0 : row.depth * 20 + 22 }}><ActivitySequence activities={direct.get(row.id)!} /></div></td>
        </tr>}
        </Fragment>)}</tbody>
      </table></div>}
      <Pagination {...paging} />
      {editing && <NodeDialog mode={mode} projectId={projectId} node={editing} parents={all} locations={refs.options("locations")} members={refs.options("members")} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); action.setNotice("Saved."); void list.reload(); }} />}
      {removing && <RemoveDialog projectId={projectId} row={removing.row} impact={removing.impact} canCancel={can("wbs_nodes.edit")} onClose={() => setRemoving(null)} onDone={(message) => { setRemoving(null); action.setNotice(message); void list.reload(); }} />}
    </Panel>
  </>;
}

function RemoveDialog({ projectId, row, impact, canCancel, onClose, onDone }: { projectId: string; row: Row; impact: WbsImpact; canCancel: boolean; onClose: () => void; onDone: (message: string) => void }) {
  const action = useAction();
  const linked = impact.links.length > 0;
  const blocked = impact.children > 0 || linked;
  const [reason, setReason] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!blocked) {
      const done = await action.run(() => api.deleteWbs(projectId, row.id));
      if (done !== undefined) onDone("Deleted.");
      return;
    }
    const remarks = [row.remarks, `Cancelled: ${reason.trim()}`].filter(Boolean).join("\n");
    const saved = await action.run(() => api.updateWbs(projectId, row.id, { status: "Cancelled", remarks }));
    if (saved) onDone("Marked as cancelled. It stays in the WBS and history, and linked records are kept.");
  }

  const title = blocked ? `${row.code} ${row.name} cannot be deleted` : `Delete ${row.code} ${row.name}?`;
  const submitLabel = blocked ? (canCancel && row.status !== "Cancelled" ? "Mark as cancelled" : "Close") : "Delete";
  return <Dialog title={title} eyebrow="WBS" onClose={onClose} onSubmit={blocked && (!canCancel || row.status === "Cancelled") ? (event) => { event.preventDefault(); onClose(); } : submit} submitLabel={submitLabel} busy={action.busy} error={action.error}>
    {!blocked ? <p className="text-sm text-slate-700">Nothing is linked to this item. Deleting it removes it from the WBS; the deletion is kept in the audit history.</p> : <div className="grid gap-3 text-sm text-slate-700">
      <p>This item is part of the project record, so it can't be deleted:</p>
      <ul className="grid gap-1 rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">
        {impact.children > 0 && <li>{impact.children} WBS item{impact.children === 1 ? "" : "s"} under it</li>}
        {impact.links.map((link) => <li key={link.table}>{num(link.count)} {link.label}</li>)}
      </ul>
      {row.status === "Cancelled" ? <p>It is already cancelled.</p> : canCancel ? <>
        <p>You can mark it as <strong>Cancelled</strong> instead. It stays visible (struck through), its links and history are kept, and no new work should be added to it.</p>
        <label className={labelClass}>Reason for cancellation<textarea required rows={2} value={reason} onChange={(event) => setReason(event.target.value)} className={inputClass} /></label>
      </> : <p>Ask someone with WBS edit access to cancel it or reassign the linked records.</p>}
    </div>}
  </Dialog>;
}

const form0Cancelled = (node: Partial<TreeRecord>) => (node.status_set ?? node.status) === "Cancelled";

function NodeDialog({ mode, projectId, node, parents, locations, members, inline = false, onClose, onSaved }: { inline?: boolean; mode: Mode; projectId: string; node: Partial<TreeRecord>; parents: Row[]; locations: Option[]; members: Option[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    code: node.code ?? "", name: node.name ?? "", parent_id: node.parent_id ?? "", type: node.type ?? (mode === "WBS" ? (node.parent_id ? "package" : "phase") : "building"),
    description: node.description ?? "", responsible_user_id: node.responsible_user_id ?? "", responsible_department: node.responsible_department ?? "",
    planned_start: node.planned_start?.slice(0, 10) ?? "", planned_finish: node.planned_finish?.slice(0, 10) ?? "", priority: node.priority ?? "Normal", status: ["On hold", "Cancelled"].includes(node.status_set ?? node.status ?? "") ? (node.status_set ?? node.status)! : "auto", remarks: node.remarks ?? "",
    progress_weight: node.progress_weight ? String(node.progress_weight) : ""
  });
  const method = node.progress_method ?? parents[0]?.progress_method;
  const statusOptions = [
    { value: "auto", label: `Automatic — from activity progress${node.id && node.status && !["On hold", "Cancelled"].includes(node.status) ? ` (now: ${node.status})` : ""}` },
    { value: "On hold", label: "On hold — work temporarily stopped" },
    ...(form0Cancelled(node) ? [{ value: "Cancelled", label: "Cancelled — scope formally cancelled" }] : [])
  ];
  const [locationIds, setLocationIds] = useState<string[]>(node.location_ids ?? []);
  const action = useAction();
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const parentOptions = parents.filter((row) => row.id !== node.id && !(node.path && row.path.startsWith(`${node.path}.`))).map((row) => ({ value: row.id, label: `${"  ".repeat(row.depth)}${row.code} — ${row.name}` }));
  const isPhase = form.type === "phase";
  const codeChanging = Boolean(node.id && form.code.trim() && form.code.trim() !== node.code);
  const below = node.id ? parents.filter((row) => node.path && row.path.startsWith(`${node.path}.`)).length : 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (mode === "WBS" && codeChanging) {
      const message = `Change WBS code ${node.code} to ${form.code.trim()}?${below ? `\n\n${below} item(s) below it will be renumbered to match.` : ""}\n\nWork orders, BOQ, cost records and reports keep their link (they use the item, not the code) but will show the new code. The change is recorded in the history.`;
      if (!window.confirm(message)) return;
    }
    const base = { code: form.code.trim(), name: form.name.trim(), parent_id: form.parent_id || null, type: form.type };
    const input = mode === "WBS" ? {
      ...base,
      description: form.description.trim(), responsible_user_id: form.responsible_user_id || null, responsible_department: form.responsible_department.trim() || null,
      planned_start: form.planned_start || null, planned_finish: form.planned_finish || null, priority: form.priority, status: form.status === "auto" ? "Not started" : form.status, remarks: form.remarks.trim(),
      location_ids: isPhase ? [] : locationIds,
      ...(method === "manual" ? { progress_weight: Number(form.progress_weight) > 0 ? Number(form.progress_weight) : null } : {})
    } : base;
    if (mode === "WBS" && node.id && !codeChanging) delete (input as Partial<typeof input>).code;
    const updateWbs = async (id: string) => {
      try { return await api.updateWbs(projectId, id, input); }
      catch (reason) {
        if (!(reason instanceof ApiError && reason.body?.needs_confirmation) || !window.confirm(`${reason.message}

The move is recorded in the history.`)) throw reason;
        return api.updateWbs(projectId, id, { ...input, confirm_impact: true });
      }
    };
    const saved = await action.run(() => node.id
      ? mode === "WBS" ? updateWbs(node.id) : api.updateLocation(projectId, node.id, input)
      : mode === "WBS" ? api.createWbs(projectId, input) : api.createLocation(projectId, input as { code: string; name: string; parent_id: string | null; type: "site" | "building" | "level" | "zone" }));
    if (saved) onSaved();
  }

  const title = node.id ? `Edit ${node.code}` : mode === "WBS" ? "Add WBS item" : "Add location";
  return <Dialog title={title} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error} wide={mode === "WBS"} inline={inline}>
    {mode === "WBS" ? <div className="grid gap-4">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Basic information</legend>
        <label className={labelClass}>Type<Select value={form.type} onChange={set("type")} options={wbsTypes} /></label>
        <label className={labelClass}>Under<Select value={form.parent_id} onChange={set("parent_id")} options={parentOptions} placeholder="Top level (project)" /></label>
        <label className={labelClass}>Name<input autoFocus={!inline} required value={form.name} onChange={(event) => set("name")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>WBS code<input value={form.code} onChange={(event) => set("code")(event.target.value)} pattern="[A-Za-z0-9_\-]+(\.[A-Za-z0-9_\-]+)*" placeholder={node.id ? "Keep current" : "Automatic (e.g. 1.2)"} className={inputClass} />
          {node.id && <span className="font-normal text-slate-500">{codeChanging ? "Changing the code is recorded in the history." : "Stays the same when the item is moved."}</span>}
        </label>
        <label className={`${labelClass} sm:col-span-2`}>Description and scope<textarea rows={3} value={form.description} onChange={(event) => set("description")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Responsible person<Select value={form.responsible_user_id} onChange={set("responsible_user_id")} options={members} placeholder="Not set" /></label>
        <label className={labelClass}>Responsible department<input value={form.responsible_department} onChange={(event) => set("responsible_department")(event.target.value)} placeholder="e.g. Civil, MEP" className={inputClass} /></label>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Planning</legend>
        <label className={labelClass}>Planned start<input type="date" value={form.planned_start} onChange={(event) => set("planned_start")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Planned finish<input type="date" min={form.planned_start || undefined} value={form.planned_finish} onChange={(event) => set("planned_finish")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Priority<Select value={form.priority} onChange={set("priority")} options={priorities} /></label>
        <label className={labelClass}>Status<Select value={form.status} onChange={set("status")} options={statusOptions} />
          <span className="font-normal text-slate-500">Not started, In progress and Completed follow the activities. Completed also needs all hold points cleared.</span></label>
        {method === "manual" && <label className={labelClass}>Progress weight<input type="number" min={0} step="any" value={form.progress_weight} onChange={(event) => set("progress_weight")(event.target.value)} placeholder="e.g. 40" className={inputClass} />
          <span className="font-normal text-slate-500">Share of the parent item's progress. Used when all items at this level have a weight.</span></label>}
        {!isPhase && <div className={`${labelClass} sm:col-span-2`}>Locations covered
          {locations.length === 0 ? <span className="font-normal text-slate-500">Add locations in the Locations tab first.</span>
            : <div className="grid max-h-40 gap-1 overflow-y-auto rounded border border-slate-300 p-2 sm:grid-cols-2">{locations.map((location) => <label key={location.value} className="flex items-center gap-2 font-normal text-slate-700">
              <input type="checkbox" checked={locationIds.includes(location.value)} onChange={(event) => setLocationIds((current) => event.target.checked ? [...current, location.value] : current.filter((id) => id !== location.value))} />{location.label}
            </label>)}</div>}
        </div>}
      </fieldset>
      {!isPhase && <fieldset className="grid gap-3">
        <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Additional information</legend>
        <label className={labelClass}>Remarks<textarea rows={2} value={form.remarks} onChange={(event) => set("remarks")(event.target.value)} className={inputClass} /></label>
        <p className="text-xs text-slate-500">Attach drawings and specifications from the item's page after saving.</p>
      </fieldset>}
    </div> : <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass}>Code (letters, numbers, - _)<input autoFocus required pattern="[A-Za-z0-9_\-]+" value={form.code} onChange={(event) => set("code")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Name<input required value={form.name} onChange={(event) => set("name")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Under<Select value={form.parent_id} onChange={set("parent_id")} options={parentOptions} placeholder="Top level" /></label>
      <label className={labelClass}>Type<Select value={form.type} onChange={set("type")} options={locationTypes} /></label>
    </div>}
  </Dialog>;
}

function WbsDetailView({ projectId, id, section, can, onNavigate, onAddActivity, onBack, onOpen }: { projectId: string; id: string; section?: string; can: Can; onNavigate: Navigate; onAddActivity: AddActivity; onBack: () => void; onOpen: (id: string, section?: string) => void }) {
  const detail = useLoader(() => api.getWbs(projectId, id), [projectId, id], null as WbsDetail | null);
  const all = useLoader(() => api.listWbs(projectId), [projectId], [] as TreeRecord[]);
  const history = useLoader(() => api.getWbsHistory(projectId, id), [projectId, id], [] as WbsHistoryEvent[]);
  const refs = useRefs(projectId, ["locations", "members"]);
  const action = useAction();
  const [editing, setEditing] = useState(section === "edit");
  const [applying, setApplying] = useState(false);
  const expanded = useExpanded();
  const node = detail.data;
  const tree = ordered(all.data);
  const parent = node?.parent_id ? all.data.find((row) => row.id === node.parent_id) : undefined;
  const children = tree.filter((row) => row.parent_id === id);
  const loaded = Boolean(node);
  useEffect(() => {
    if (section && loaded) document.getElementById(`wbs-${section}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [section, loaded]);

  async function upload(file: File) {
    await action.run(async () => {
      const sign = await api.signProjectAttachment(projectId);
      const form = new FormData();
      form.append("file", file);
      form.append("api_key", sign.api_key);
      form.append("timestamp", String(sign.timestamp));
      form.append("signature", sign.signature);
      form.append("folder", sign.folder);
      const response = await fetch(`https://api.cloudinary.com/v1_1/${sign.cloud_name}/auto/upload`, { method: "POST", body: form });
      const uploaded = await response.json();
      if (!response.ok) throw new Error(uploaded.error?.message ?? "Upload failed");
      await api.confirmProjectAttachment(projectId, {
        entity_type: "wbs_node", entity_id: id, public_id: uploaded.public_id, secure_url: uploaded.secure_url,
        resource_type: uploaded.resource_type === "video" ? "video" : uploaded.resource_type === "raw" ? "raw" : "image", format: uploaded.format, filename: file.name, mime_type: file.type, size_bytes: uploaded.bytes
      });
      await detail.reload();
    }, "Document added.");
  }

  if (!node) return <Panel title="Work package" icon={Package}><div className="grid gap-2 p-3"><button type="button" onClick={onBack} className={`${linkButtonClass} inline-flex items-center gap-1`}><ArrowLeft size={12} />Back to WBS</button><Notice error={detail.error} /></div><Empty>{detail.loading ? "Loading…" : "Not found."}</Empty></Panel>;

  if (editing) return <NodeDialog inline mode="WBS" projectId={projectId} node={node} parents={tree} locations={refs.options("locations")} members={refs.options("members")} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); action.setNotice("Saved."); void detail.reload(); void all.reload(); void history.reload(); }} />;

  const related = node.related;
  const activityById = new globalThis.Map(related.activities.map((activity) => [activity.id, activity]));
  const toOrder = related.materials.filter(needsOrdering).length;
  const workOrders = related.work_orders.reduce((sum, row) => sum + row.count, 0);
  const boqTotal = related.boq_items.reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
  const jump = (target: string) => document.getElementById(`wbs-${target}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return <>
    <section className="rounded-md border border-slate-200 bg-white p-4 shadow-sm">
      <button type="button" onClick={onBack} className={`${linkButtonClass} inline-flex items-center gap-1`}><ArrowLeft size={12} />Back to WBS</button>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className={`font-display text-xl font-extrabold text-[#173b63] ${node.status === "Cancelled" ? "line-through" : ""}`}>{node.code} {node.name}</h2>
          <p className="text-xs text-slate-500">WBS code {node.code} · {typeLabel("WBS", node.type)}{parent ? <> · under <button type="button" className="text-blue-700 hover:underline" onClick={() => onOpen(parent.id)}>{parent.code} {parent.name}</button></> : ""}</p>
        </div>
        <div className="flex items-center gap-2">
          <span title={statusTitle(node)}><Pill tone={statusTone(node.status ?? "")}>{node.status ?? "Not started"}</Pill></span>
          {node.priority && node.priority !== "Normal" && <Pill tone={node.priority === "Critical" ? "red" : node.priority === "High" ? "amber" : undefined}>{node.priority} priority</Pill>}
          {can("wbs_nodes.edit") && <button type="button" className={secondaryButtonClass} onClick={() => setEditing(true)}>Edit</button>}
        </div>
      </div>
      <div className="mt-3 grid max-w-md gap-1"><small className="text-xs font-semibold text-slate-500">Progress — from approved construction records</small>{related.progress_percent === null ? <span className="text-sm text-slate-500">No activities yet</span> : <button type="button" title="See how this is calculated" className="text-left" onClick={() => jump("progress")}><ProgressBar value={related.progress_percent / 100} /><small className="text-[11px] font-bold text-blue-700">How is this calculated?</small></button>}</div>
      <div className="mt-3"><Notice error={action.error ?? detail.error} notice={action.notice} onClose={action.clear} /></div>
    </section>

    <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <MetricCompact label="Activities" value={num(related.activities.length)} icon={ClipboardList} onClick={() => jump("activities")} />
      <MetricCompact label="Materials to order" value={num(toOrder)} icon={Boxes} tone={toOrder ? "red" : undefined} onClick={() => jump("materials")} />
      <MetricCompact label="Open hold points" value={num(related.hold_points.length)} icon={ShieldCheck} tone={related.hold_points.length ? "amber" : undefined} onClick={() => jump("holds")} />
      <MetricCompact label="Work orders" value={num(workOrders)} icon={Wrench} onClick={() => jump("work-orders")} />
      <MetricCompact label="BOQ items" value={num(related.boq_items.length)} icon={FileText} onClick={() => jump("boq")} />
      <MetricCompact label="Documents" value={num(related.documents.length)} icon={Paperclip} onClick={() => jump("documents")} />
    </section>

    <section className="grid gap-3 lg:grid-cols-2">
      <Panel title="Package information" icon={Package}>
        <dl className="grid gap-3 p-4 text-sm sm:grid-cols-2">
          <Field label="Description and scope" wide>{node.description ? <span className="whitespace-pre-wrap">{node.description}</span> : "—"}</Field>
          <Field label="Parent">{parent ? `${parent.code} ${parent.name}` : "Project (top level)"}</Field>
          <Field label="Responsible">{[refs.label("members", node.responsible_user_id), node.responsible_department].filter((value) => value && value !== "—").join(" · ") || "—"}</Field>
          <Field label="Planned start">{day(node.planned_start)}</Field>
          <Field label="Planned finish">{day(node.planned_finish)}</Field>
          <Field label="Locations" wide>{(node.location_ids ?? []).length === 0 ? "—" : <div className="flex flex-wrap gap-1">{node.location_ids!.map((locationId) => <Pill key={locationId} tone="blue">{refs.label("locations", locationId)}</Pill>)}</div>}</Field>
          {node.remarks && <Field label="Remarks" wide><span className="whitespace-pre-wrap">{node.remarks}</span></Field>}
        </dl>
      </Panel>
      <ReadinessPanel node={node} />
    </section>

    {related.progress_percent !== null && <div id="wbs-progress"><ProgressBreakdown projectId={projectId} id={id} onOpen={onOpen} /></div>}

    {children.length > 0 && <Panel title="Items under this" icon={Network}>
      <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left"><thead><tr>{["Code / name", "Type", "Planned", "Progress", "Status"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
        <tbody>{children.map((row) => <tr key={row.id} className="border-t border-slate-100 hover:bg-slate-50">
          <td className={tdClass}><button type="button" onClick={() => onOpen(row.id)} className="text-left hover:underline"><strong className="text-blue-700">{row.code}</strong> {row.name}</button></td>
          <td className={tdClass}>{typeLabel("WBS", row.type)}</td>
          <td className={tdClass}>{row.planned_start || row.planned_finish ? `${day(row.planned_start)} → ${day(row.planned_finish)}` : "—"}</td>
          <td className={tdClass}><Progress value={row.progress_percent} /></td>
          <td className={tdClass}><Pill tone={statusTone(row.status ?? "")}>{row.status ?? "Not started"}</Pill></td>
        </tr>)}</tbody></table></div>
    </Panel>}

    <div id="wbs-activities"><Panel title={`Activity register (${related.activities.length})`} icon={ClipboardList} action={can("schedule_activities.create") && node.status !== "Cancelled" ? "Add activity" : undefined} onAction={() => onAddActivity(id)}>
      {can("schedule_activities.create") && node.status !== "Cancelled" && node.type !== "phase" && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-xs text-slate-500">
        <span>Use a standard work sequence to add the usual steps and link them in order.</span>
        <button type="button" onClick={() => setApplying(true)} className="inline-flex items-center gap-1 font-bold text-blue-700 hover:underline"><GitBranch size={13} />Apply sequence…</button>
      </div>}
      {applying && <ApplySequenceDialog projectId={projectId} packageId={id} defaultStart={node.planned_start ? String(node.planned_start).slice(0, 10) : null} onClose={() => setApplying(false)}
        onApplied={(plan) => { setApplying(false); action.setNotice(`"${plan.template}" applied: ${plan.create} activit${plan.create === 1 ? "y" : "ies"} added, ${plan.new_links} link${plan.new_links === 1 ? "" : "s"}, ${plan.holds_added ?? 0} hold point${plan.holds_added === 1 ? "" : "s"}.`); void detail.reload(); void history.reload(); }} />}
      {related.activities.length === 0 ? <Empty>No activities yet. Activities don't have to be created during WBS setup — add them when planning this package.</Empty> :<div className="overflow-x-auto"><table className="w-full min-w-[820px] text-left"><thead><tr>{["Step", "Activity", "WBS", "Planned", "Progress", "Status", "Readiness"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
        <tbody>{related.activities.map((activity) => <Fragment key={activity.id}><tr className="border-t border-slate-100">
          <td className={tdClass}><StepCell row={activity} /></td>
          <td className={tdClass}><strong className="text-blue-700">{activity.activity_code}</strong> {activity.title}</td>
          <td className={tdClass}>{activity.wbs_code}</td>
          <td className={tdClass}>{day(activity.start_date)} → {day(activity.finish_date)}</td>
          <td className={tdClass}><ProgressBar value={Number(activity.percent ?? 0) / 100} /></td>
          <td className={tdClass}><Pill>{activity.status}</Pill></td>
          <td className={tdClass}><ReadinessToggle row={activity} open={expanded.isOpen(activity.id)} onToggle={() => expanded.toggle(activity.id)} /></td>
        </tr>
        {expanded.isOpen(activity.id) && <tr><td colSpan={7} className="px-3 pb-3"><BlockerList row={activity} /></td></tr>}
        </Fragment>)}</tbody></table></div>}
    </Panel></div>

    <div id="wbs-materials"><Panel title={`Materials (${related.materials.length})`} icon={Boxes}>
      {related.materials.length === 0 ? <Empty>No material requirements for this package's activities or BOQ items. Add them in Materials & Procurement → Requirements.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-left">
        <thead><tr>{["Status", "Material", "For", "Required", "Short", "Need by", "Order by", "Delivery"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
        <tbody>{related.materials.map((line) => <tr key={line.id} className="border-t border-slate-100">
          <td className={tdClass}><span title={materialAlertHelp[line.status]}><Pill tone={materialAlertTone[line.status]}>{line.status}</Pill></span></td>
          <td className={tdClass}>{line.material_code} — {line.material_name}</td>
          <td className={tdClass}>{line.activity_code ? `${line.activity_code} ${line.activity_title ?? ""}` : line.boq_item_no ? `BOQ ${line.boq_item_no}` : "—"}</td>
          <td className={tdClass}>{num(line.qty)} {line.unit_code ?? ""}</td>
          <td className={tdClass}>{line.short_qty > 0 ? <strong className="text-red-700">{num(line.short_qty)}</strong> : "—"}</td>
          <td className={tdClass}>{day(line.need_by)}</td>
          <td className={tdClass}>{line.short_qty > 0 && line.order_by ? <span className={needsOrdering(line) ? "font-semibold text-red-700" : ""}>{day(line.order_by)}</span> : "—"}</td>
          <td className={tdClass}>{line.arrives ? day(line.arrives) : "—"}</td>
        </tr>)}</tbody></table></div>}
    </Panel></div>

    <section className="grid gap-3 lg:grid-cols-2">
      <div id="wbs-work-orders"><Panel title={`Work orders (${workOrders})`} icon={Wrench}>
        {related.work_order_list.length === 0 ? <Empty>No work orders linked.</Empty> : <ul className="grid divide-y divide-slate-100">{related.work_order_list.map((order) => {
          const activity = order.activity_id ? activityById.get(order.activity_id) : undefined;
          const blockedBy = order.status === "completed" || order.status === "in_progress" ? [] : [...order.open_constraints, ...(activity?.blockers.map((blocker) => blocker.text) ?? [])];
          return <li key={order.id} className="grid gap-1 px-4 py-2.5">
            <div className="flex items-start justify-between gap-3">
              <span className="text-sm"><strong className="text-blue-700">{order.code}</strong> {order.title}{order.planned_start && <small className="block text-[11px] text-slate-500">Planned start {day(order.planned_start)}</small>}</span>
              <Pill>{order.status.replace("_", " ")}</Pill>
            </div>
            {blockedBy.length > 0 && <ul className="grid gap-0.5 rounded border border-amber-200 bg-amber-50/60 px-2 py-1.5">{blockedBy.map((reason) => <li key={reason} className="flex items-start gap-1.5 text-[11px] text-amber-900"><Lock size={11} className="mt-0.5 shrink-0" />{reason}</li>)}</ul>}
          </li>;
        })}</ul>}
      </Panel></div>
      <div id="wbs-holds"><Panel title={`Hold points & approvals (${related.hold_points.length} open)`} icon={ShieldCheck}>
        {related.hold_points.length === 0 ? <Empty>No open hold points. Add them on an activity (Planning & Schedule → Edit activity) or as a work order constraint.</Empty> : <ul className="grid divide-y divide-slate-100">{related.hold_points.map((hold) => {
          const overdue = Boolean(hold.due_date && String(hold.due_date).slice(0, 10) < new Date().toISOString().slice(0, 10));
          return <li key={hold.id} className="grid gap-0.5 px-4 py-2.5 text-sm">
            <div className="flex items-start justify-between gap-3"><span><strong>{hold.type}:</strong> {hold.description}</span><Pill tone={overdue ? "red" : "amber"}>{overdue ? "Overdue" : "Open"}</Pill></div>
            <small className="text-[11px] text-slate-500">{[hold.activity_label, hold.work_order_code ? `work order ${hold.work_order_code}` : null, `blocks ${hold.required_for === "finish" ? "finish" : "start"}`, hold.due_date ? `due ${day(hold.due_date)}` : null, hold.source_title ? `clears when "${hold.source_title}" passes or is answered` : null].filter(Boolean).join(" · ")}</small>
          </li>;
        })}</ul>}
      </Panel></div>
    </section>

    <section id="wbs-boq" className="grid gap-3 lg:grid-cols-2">
      <Panel title={`BOQ items (${related.boq_items.length})`} icon={FileText}>
        {related.boq_items.length === 0 ? <Empty>No BOQ items linked.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-left"><thead><tr>{["Item", "Description", "Qty", "Amount"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
          <tbody>{related.boq_items.map((item) => <tr key={item.id} className="border-t border-slate-100">
            <td className={tdClass}>{item.item_no}</td>
            <td className={tdClass}>{item.description}</td>
            <td className={tdClass}>{num(item.qty)} {item.unit ?? ""}</td>
            <td className={tdClass}>{money(item.amount)}</td>
          </tr>)}<tr className="border-t border-slate-200 font-bold"><td className={tdClass} colSpan={3}>Total</td><td className={tdClass}>{money(boqTotal)}</td></tr></tbody></table></div>}
      </Panel>
      <div id="wbs-documents"><Panel title="Documents and drawings" icon={Paperclip}>
        <div className="grid gap-2 p-4">
          {can("attachments.create") && <label className={`${secondaryButtonClass} w-max cursor-pointer`}><Paperclip size={14} />Attach file<input type="file" accept="image/*,application/pdf,.dwg,.dxf,.doc,.docx,.xls,.xlsx" disabled={action.busy} className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file); event.currentTarget.value = ""; }} /></label>}
          {related.documents.length === 0 ? <p className="text-xs text-slate-500">No drawings or specifications attached.</p> : <ul className="grid gap-1">{related.documents.map((doc) => <li key={doc.id} className="flex items-center justify-between gap-2 text-sm"><a href={doc.secure_url} target="_blank" rel="noreferrer" className="truncate text-blue-700 hover:underline">{doc.filename ?? "Document"}</a><small className="text-xs text-slate-500">{day(doc.created_at)}</small></li>)}</ul>}
        </div>
      </Panel></div>
    </section>

    <section>
      <Panel title="History" icon={History}>
        {history.data.length === 0 ? <Empty>{history.loading ? "Loading…" : "No changes recorded yet."}</Empty> : <ul className="grid max-h-80 gap-3 overflow-y-auto p-4">{history.data.map((event) => <li key={event.id} className="text-sm">
          <div className="flex flex-wrap items-center gap-2"><Pill tone={event.event_type === "cancelled" || event.event_type === "deleted" ? "red" : event.event_type === "code_changed" ? "amber" : "blue"}>{event.event_type.replace("_", " ")}</Pill><span className="text-xs text-slate-500">{event.actor} · {new Date(event.created_at).toLocaleString()}</span></div>
          <HistoryChanges event={event} />
        </li>)}</ul>}
      </Panel>
    </section>

  </>;
}

const readinessSummary = [
  { state: "Ready to start", label: "ready", tone: "green" }, { state: "In execution", label: "in execution", tone: "blue" },
  { state: "Waiting for predecessor", label: "waiting for earlier work", tone: "amber" }, { state: "Waiting for material", label: "waiting for material", tone: "amber" },
  { state: "Waiting for approval", label: "waiting for approval", tone: "amber" }
];

function ReadinessPanel({ node }: { node: WbsDetail }) {
  const related = node.related;
  const countOf = (state: string) => related.activities.filter((activity) => activity.readiness === state).length;
  const waiting = related.activities.filter((activity) => activity.readiness.startsWith("Waiting")).length;
  const status = node.status ?? "Not started";
  const readiness = status === "Completed" ? "Done" : status === "Cancelled" ? "Cancelled" : status === "On hold" ? "On hold"
    : related.activities.length === 0 ? "No activities yet" : waiting ? `${waiting} activit${waiting === 1 ? "y" : "ies"} waiting` : "Ready";
  return <Panel title="Construction readiness" icon={GitBranch}>
    <div className="grid gap-4 p-4 text-sm">
      <dl className="grid grid-cols-2 gap-3">
        <div><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Execution status</dt><dd className="mt-1"><Pill tone={statusTone(status)}>{status}</Pill></dd></div>
        <div><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Construction readiness</dt><dd className="mt-1"><Pill tone={readiness === "Ready" || readiness === "Done" ? "green" : readiness === "Cancelled" || readiness === "No activities yet" ? undefined : "amber"}>{readiness}</Pill></dd></div>
      </dl>
      {related.activities.length > 0 && <div className="flex flex-wrap gap-1.5">{readinessSummary.filter((item) => countOf(item.state) > 0).map((item) => <Pill key={item.state} tone={item.tone}>{countOf(item.state)} {item.label}</Pill>)}</div>}
      <div>
        <h4 className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Work outside this package that must happen first</h4>
        {related.predecessors.length === 0 ? <p className="text-xs text-slate-500">Nothing outside this package has to happen first.</p> : <ul className="grid gap-1.5">{related.predecessors.map((link) => <li key={link.id} className="flex items-start justify-between gap-3">
          <span className="flex items-start gap-2">{link.waiting ? <Clock size={14} className="mt-0.5 shrink-0 text-amber-600" /> : <Check size={14} className="mt-0.5 shrink-0 text-emerald-600" />}
            <span>{link.predecessor_wbs ? `${link.predecessor_wbs} ` : ""}{link.predecessor_title}<small className="block text-[11px] text-slate-500">{LINK_TYPE_LABELS[link.link_type ?? "FS"].toLowerCase()} · before {link.successor_title}{link.waiting ? ` — ${link.waiting}` : ""}</small></span></span>
          <Pill tone={link.waiting ? "amber" : "green"}>{link.waiting ? "Pending" : "Done"}</Pill>
        </li>)}</ul>}
      </div>
      <DependencyList title="Next activities (waiting on this package)" links={related.successors} side="successor" />
      {related.internal_links > 0 && <p className="text-xs text-slate-500">{related.internal_links} link{related.internal_links === 1 ? "" : "s"} between activities inside this package.</p>}
      <p className="text-xs text-slate-500">Links and hold points are managed on each activity in Planning & Schedule; open hold points are listed below.</p>
    </div>
  </Panel>;
}

function ProgressBreakdown({ projectId, id, onOpen }: { projectId: string; id: string; onOpen: (id: string, section?: string) => void }) {
  const data = useLoader(() => api.getWbsProgress(projectId, id), [projectId, id], null as WbsProgress | null);
  const result = data.data;
  if (!result) return <Panel title="Progress breakdown" icon={ChartBar}><Empty>{data.error ?? "Loading…"}</Empty></Panel>;
  const basisNote = result.basis === result.method ? PROGRESS_METHOD_LABELS[result.basis]
    : `${PROGRESS_METHOD_LABELS.duration} (some items have no ${result.method === "budget" ? "approved budget" : "weight"}, so ${PROGRESS_METHOD_LABELS[result.method].toLowerCase()} could not be used)`;
  return <Panel title="Progress breakdown" icon={ChartBar}>
    <div className="grid gap-1 border-b border-slate-100 px-4 py-3 text-xs text-slate-600">
      <p><strong className="text-slate-800">{result.progress ?? 0}%</strong> = sum of (progress × share) of the items below. Weighted by: <strong>{basisNote}</strong>.</p>
      <p>Activity progress comes from approved daily-log quantities on its work orders; without work orders it uses the % entered on the activity. Change the weighting in Project settings.</p>
    </div>
    <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left">
      <thead><tr>{["Item", "Progress", "Share", "Based on", "Contribution"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
      <tbody>{result.items.map((item) => <tr key={item.id} className="border-t border-slate-100 align-top">
        <td className={tdClass}>
          {item.kind === "package"
            ? <button type="button" className="text-left hover:underline" onClick={() => onOpen(item.id, "progress")}><strong className="text-blue-700">{item.code}</strong> {item.name}</button>
            : <span><strong className="text-blue-700">{item.code}</strong> {item.name}</span>}
          <small className="block text-[10px] text-slate-500">{item.kind === "package" ? `Package · ${item.activities ?? 0} activities` : `Activity · ${item.duration_days ?? "—"} working days`} · {item.status}</small>
          {(item.work_orders ?? []).length > 0 && <ul className="mt-1 grid gap-0.5 text-[11px] text-slate-600">{item.work_orders!.map((order) => <li key={order.code}>
            {order.code} {order.activity}: <strong>{num(order.actual_quantity)}</strong> of {order.planned_quantity === null ? "—" : num(order.planned_quantity)} {order.unit ?? ""} · {order.approved_logs} approved log{order.approved_logs === 1 ? "" : "s"}{order.status === "completed" ? " · completed" : ""}
          </li>)}</ul>}
        </td>
        <td className={tdClass}><ProgressBar value={item.progress / 100} /></td>
        <td className={tdClass}>{item.share}%</td>
        <td className={tdClass}>{item.kind === "package"
          ? result.basis === "budget" ? `Budget ${money(item.budget ?? 0)}` : result.basis === "manual" ? `Weight ${num(item.manual_weight ?? 0)}` : `${num(item.weight)} working days`
          : item.source === "work_orders" ? "Work order quantities" : item.source === "completed" ? "Marked completed" : "Entered %"}</td>
        <td className={tdClass}><strong>{Math.round(item.progress * item.share) / 100}%</strong></td>
      </tr>)}</tbody>
    </table></div>
  </Panel>;
}

function DependencyList({ title, links, side }: { title: string; links: WbsLink[]; side: "predecessor" | "successor" }) {
  return <div>
    <h4 className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">{title}</h4>
    {links.length === 0 ? <p className="text-xs text-slate-500">None.</p> : <ul className="grid gap-1">{links.map((link) => {
      const name = side === "predecessor" ? link.predecessor_title : link.successor_title;
      const wbs = side === "predecessor" ? link.predecessor_wbs : link.successor_wbs;
      const status = side === "predecessor" ? link.predecessor_status : link.successor_status;
      const other = side === "predecessor" ? link.successor_title : link.predecessor_title;
      return <li key={link.id} className="flex items-start gap-2">
        {side === "predecessor" ? (activityDone(status) ? <Check size={14} className="mt-0.5 shrink-0 text-emerald-600" /> : <span className="mt-1 size-2.5 shrink-0 rounded-full border-2 border-amber-500" />) : <ArrowRight size={14} className="mt-0.5 shrink-0 text-slate-400" />}
        <span>{wbs && <strong className="text-blue-700">{wbs} </strong>}{name} <small className="text-slate-500">· {link.link_type ?? "FS"}{link.lag_days ? ` ${link.lag_days > 0 ? "+" : ""}${link.lag_days}d` : ""}{link.location_name ? ` · at ${link.location_name}` : ""} · {side === "predecessor" ? "before" : "after"} {other} · {status}</small></span>
      </li>;
    })}</ul>}
  </div>;
}

function HistoryChanges({ event }: { event: WbsHistoryEvent }) {
  if (event.event_type === "created" || event.event_type === "deleted") {
    const from = (event.changes as { duplicated_from?: string }).duplicated_from;
    return from ? <p className="mt-1 text-xs text-slate-600">Duplicated from {from}</p> : null;
  }
  const entries = Object.entries(event.changes).filter(([key]) => key !== "renumbered") as Array<[string, { from: unknown; to: unknown }]>;
  const renumbered = (event.changes as { renumbered?: Array<{ from: string; to: string }> }).renumbered ?? [];
  const show = (value: unknown) => Array.isArray(value) ? `${value.length} selected` : text(value);
  return <ul className="mt-1 grid gap-0.5 text-xs text-slate-600">
    {entries.map(([key, change]) => <li key={key}><strong>{key.replaceAll("_", " ")}</strong>: {show(change.from)} → {show(change.to)}</li>)}
    {renumbered.length > 0 && <li>Renumbered below: {renumbered.map((row) => `${row.from} → ${row.to}`).join(", ")}</li>}
  </ul>;
}

function Field({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return <div className={wide ? "sm:col-span-2" : ""}><dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</dt><dd className="mt-1 text-slate-700">{children}</dd></div>;
}
