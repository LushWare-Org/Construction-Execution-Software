import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Camera, CheckCircle2, ClipboardCheck, RotateCcw, Save, Send, UsersRound, XCircle } from "lucide-react";
import { api, type CrewMember, type DailyLog, type DailyLogDetail, type DailyLogLines } from "../../lib/api";
import {
  DetailPage, Dialog, Empty, FilterChips, Hint, LineGrid, ModuleFrame, Notice, Pagination, Panel, Pill, SearchToolbar, Select, day, inputClass, labelClass, panelClass,
  primaryButtonClass, secondaryButtonClass, dangerButtonClass, takeRemembered, RowActions, FormTabs, Req, tdClass, thClass, today, useAction, useLoader, usePage, type GridColumn } from "./modules/components";
import { useRefs } from "./modules/refs";
import type { ModulePageProps } from "./modules/types";

type Quantity = DailyLogLines["quantities"][number];
type Labour = DailyLogLines["labour"][number];
type Plant = DailyLogLines["equipment"][number];
type Material = DailyLogLines["materials"][number];
type Delay = DailyLogLines["delays"][number];

const emptyLines: DailyLogLines = { quantities: [], labour: [], equipment: [], materials: [], delays: [] };
const statusTabs = ["All", "Draft", "Submitted", "Approved", "Rejected"];
const statusText: Record<string, string> = { All: "All", Draft: "Drafts", Submitted: "Waiting for approval", Approved: "Approved", Rejected: "Sent back" };
const statusTone: Record<string, string | undefined> = { Submitted: "amber", Approved: "green", Rejected: "red" };
function LogStatus({ status }: { status: string }) {
  return <Pill tone={statusTone[status] ?? "slate"}>{status === "Draft" ? "Draft" : statusText[status] ?? status}</Pill>;
}
const delayReasons = ["Weather", "Waiting for materials", "Waiting for plant", "Waiting for drawings / RFI", "Access not available", "Inspection hold", "Labour shortage", "Breakdown", "Other"];

function asNumber(value: unknown) { return Number(value ?? 0) || 0; }

function normalizeLines(lines: DailyLogLines): DailyLogLines {
  return {
    quantities: lines.quantities.map((line) => ({ work_order_id: line.work_order_id ?? null, cost_code_id: line.cost_code_id ?? null, qty: asNumber(line.qty), notes: line.notes ?? null })),
    labour: lines.labour.map((line) => ({ worker_id: line.worker_id ?? null, trade_id: line.trade_id ?? null, cost_code_id: line.cost_code_id ?? null, regular_hours: asNumber(line.regular_hours), ot_hours: asNumber(line.ot_hours), notes: line.notes ?? null })),
    equipment: lines.equipment.map((line) => ({ equipment_id: line.equipment_id ?? null, cost_code_id: line.cost_code_id ?? null, worked_hours: asNumber(line.worked_hours), idle_hours: asNumber(line.idle_hours), notes: line.notes ?? null })),
    materials: lines.materials.map((line) => ({ material_id: line.material_id ?? null, store_id: line.store_id ?? null, cost_code_id: line.cost_code_id ?? null, qty: asNumber(line.qty), notes: line.notes ?? null })),
    delays: lines.delays.map((line) => ({ reason: line.reason, hours: asNumber(line.hours), note: line.note ?? null }))
  };
}

function lineProblems(lines: DailyLogLines) {
  const problems: string[] = [];
  if (lines.quantities.some((line) => !line.work_order_id && !line.cost_code_id)) problems.push("Each quantity line needs a work order or cost code.");
  if (lines.labour.some((line) => !line.worker_id && !line.trade_id)) problems.push("Each labour line needs a worker or trade.");
  if (lines.equipment.some((line) => !line.equipment_id)) problems.push("Each plant line needs a machine.");
  if (lines.materials.some((line) => !line.material_id || !line.store_id)) problems.push("Each material line needs a material and the store it came from.");
  if (lines.materials.some((line) => line.qty <= 0)) problems.push("Material quantities must be more than zero.");
  if (lines.delays.some((line) => !line.reason)) problems.push("Each delay line needs a reason.");
  return problems;
}

export function DailyLogs({ projectLabel, selectedProjectId, orders, can, user, onRefresh }: ModulePageProps) {
  const refs = useRefs(selectedProjectId, ["crews", "workers", "trades", "equipment", "materials", "stores", "cost-codes"]);
  const list = useLoader(() => selectedProjectId ? api.listDailyLogs(selectedProjectId) : Promise.resolve([] as DailyLog[]), [selectedProjectId], [] as DailyLog[]);
  const action = useAction();
  const [tab, setTab] = useState(statusTabs[0]);
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState<"list" | "new" | "detail">(() => takeRemembered("dailylogs.new") && can("daily_logs.create") ? "new" : "list");
  const [selectedId, setSelectedId] = useState("");
  useEffect(() => { const id = takeRemembered("dailylogs.open"); if (id) void open(id); }, []);
  const [detail, setDetail] = useState<DailyLogDetail | null>(null);
  const [lines, setLines] = useState<DailyLogLines>(emptyLines);
  const [header, setHeader] = useState({ work_order_id: "", crew_id: "", weather: "", shift: "", summary: "" });
  const [dirty, setDirty] = useState(false);
  const [showReject, setShowReject] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);

  const projectRef = useRef(selectedProjectId);
  useEffect(() => {
    if (projectRef.current === selectedProjectId) return;
    projectRef.current = selectedProjectId;
    setSelectedId(""); setDetail(null); setMode("list"); setDirty(false);
  }, [selectedProjectId]);

  function backToList() {
    if (dirty && !window.confirm("You have unsaved changes on this report. Leave without saving?")) return;
    setDirty(false); setShowReject(false); setMode("list"); action.clear();
  }

  async function open(id: string) {
    if (dirty && id !== selectedId && !window.confirm("You have unsaved changes on this report. Discard them?")) return;
    if (id !== selectedId) setDetail(null);
    setSelectedId(id); setWarnings([]); action.clear(); setMode("detail"); setShowReject(false); setRejectReason("");
    window.scrollTo({ top: 0 });
    const loaded = await action.run(() => api.getDailyLog(selectedProjectId, id));
    if (!loaded) return;
    setDetail(loaded);
    setLines(normalizeLines(loaded.lines));
    setHeader({ work_order_id: loaded.work_order_id ?? "", crew_id: loaded.crew_id ?? "", weather: loaded.weather ?? "", shift: loaded.shift ?? "", summary: loaded.summary ?? "" });
    setDirty(false);
  }

  const editable = Boolean(detail && (detail.status === "Draft" || detail.status === "Rejected") && can("daily_logs.edit"));
  const countOf = (status: string) => status === "All" ? list.data.length : list.data.filter((log) => log.status === status).length;
  const shown = list.data.filter((log) => (tab === "All" || log.status === tab) && `${day(log.log_date)} ${log.work_order_code ?? ""} ${log.work_order_activity ?? ""} ${log.crew_name ?? ""} ${log.foreman_name ?? ""} ${log.status}`.toLowerCase().includes(search.toLowerCase()));
  const { rows: pageLogs, ...paging } = usePage(shown, `${tab}|${search}`);
  const orderOptions = orders.filter((order) => order.id).map((order) => ({ value: order.id as string, label: `${order.code} — ${order.activity}` }));

  const crewMembers = useLoader(() => api.listCrewMembers(), [], [] as CrewMember[]);

  function changeLines(next: Partial<DailyLogLines>) { setLines((current) => ({ ...current, ...next })); setDirty(true); }

  function addCrewMembers() {
    const crewId = header.crew_id || orders.find((order) => order.id === header.work_order_id)?.raw?.crew_id;
    if (!crewId) { action.setNotice("Choose a crew for this report first."); return; }
    const assigned = new Set(refs.options("workers", true).map((option) => option.value));
    const present = new Set(lines.labour.map((line) => line.worker_id));
    const ids = crewMembers.data.filter((member) => member.crew_id === crewId).map((member) => member.worker_id);
    if (ids.length === 0) { action.setNotice(`${refs.label("crews", crewId)} has no members yet. Add them in Company & Project Setup → Crews → Members.`); return; }
    const toAdd = ids.filter((id) => assigned.has(id) && !present.has(id));
    const notOnProject = ids.filter((id) => !assigned.has(id)).length;
    if (toAdd.length > 0) changeLines({ labour: [...lines.labour, ...toAdd.map((id) => ({ worker_id: id, trade_id: (refs.find("workers", id)?.trade_id as string | null | undefined) ?? null, cost_code_id: defaultCode, regular_hours: 8, ot_hours: 0, notes: null }))] });
    const parts = [toAdd.length > 0 ? `Added ${toAdd.length} crew member${toAdd.length === 1 ? "" : "s"} at 8 hours. Change the hours for anyone who worked less.` : "Everyone in the crew is already on the report."];
    if (notOnProject > 0) parts.push(`${notOnProject} not assigned to this project, so left out.`);
    action.setNotice(parts.join(" "));
  }
  function changeHeader(key: keyof typeof header, value: string) { setHeader((current) => ({ ...current, [key]: value })); setDirty(true); }

  async function save() {
    if (!detail) return false;
    const problems = lineProblems(lines);
    if (problems.length) { action.setError(problems.join("\n")); return false; }
    const done = await action.run(async () => {
      await api.updateDailyLog(selectedProjectId, detail.id, { work_order_id: header.work_order_id || null, crew_id: header.crew_id || null, weather: header.weather || null, shift: header.shift || null, summary: header.summary || null });
      await api.saveDailyLogLines(selectedProjectId, detail.id, lines);
      return true;
    }, "Saved.");
    if (done) { setDirty(false); void list.reload(); }
    return Boolean(done);
  }

  async function command(name: "submit" | "approve" | "reject" | "reopen", body?: Record<string, unknown>) {
    if (!detail) return;
    if (name === "submit" && dirty && !(await save())) return;
    if (name === "reopen" && !window.confirm("Reopening takes back the cost and stock this report posted, so it can be corrected. Continue?")) return;
    const labels = { submit: "Sent for approval. You will be told when it is approved or sent back.", approve: "Approved. Progress, cost and stock have been updated.", reject: "Sent back to the foreman with your note.", reopen: "Reopened as a draft. The cost and stock it posted were taken back." };
    const updated = await action.run(() => api.commandDailyLog(selectedProjectId, detail.id, name, body), labels[name]);
    if (!updated) return;
    const nextWarnings = updated.warnings ?? [];
    void list.reload();
    await open(detail.id);
    setWarnings(nextWarnings);
    action.setNotice(labels[name]);
    onRefresh();
  }

  async function uploadPhoto(file: File) {
    if (!detail) return;
    await action.run(async () => {
      const sign = await api.signProjectAttachment(selectedProjectId);
      const form = new FormData();
      form.append("file", file);
      form.append("api_key", sign.api_key);
      form.append("timestamp", String(sign.timestamp));
      form.append("signature", sign.signature);
      form.append("folder", sign.folder);
      const response = await fetch(`https://api.cloudinary.com/v1_1/${sign.cloud_name}/image/upload`, { method: "POST", body: form });
      const uploaded = await response.json();
      if (!response.ok) throw new Error(uploaded.error?.message ?? "Photo upload failed");
      await api.confirmProjectAttachment(selectedProjectId, {
        entity_type: "daily_log", entity_id: detail.id, public_id: uploaded.public_id, secure_url: uploaded.secure_url,
        resource_type: "image", format: uploaded.format, filename: file.name, mime_type: file.type, size_bytes: uploaded.bytes
      });
      const refreshed = await api.getDailyLog(selectedProjectId, detail.id);
      setDetail((current) => current ? { ...current, attachments: refreshed.attachments } : current);
    }, "Photo added.");
  }

  const costCodes = refs.options("cost-codes");
  const quantityColumns: GridColumn<Quantity>[] = [
    { key: "work_order_id", label: "Work order", type: "select", options: orderOptions, width: "38%", onChange: (_row, value) => ({ cost_code_id: orders.find((order) => order.id === value)?.raw?.cost_code_id ?? null }) },
    { key: "qty", label: "Quantity done", type: "number", width: "14%" },
    { key: "cost_code_id", label: "Cost code", type: "select", options: costCodes, placeholder: "From work order" },
    { key: "notes", label: "Notes" }
  ];
  const labourColumns: GridColumn<Labour>[] = [
    { key: "worker_id", label: "Worker", type: "select", options: refs.options("workers", true), placeholder: "By trade only", width: "28%", onChange: (_row, value) => ({ trade_id: (refs.find("workers", value)?.trade_id as string | undefined) ?? null }) },
    { key: "trade_id", label: "Trade", type: "select", options: refs.options("trades") },
    { key: "regular_hours", label: "Normal hrs", type: "number", width: "11%" },
    { key: "ot_hours", label: "Overtime hrs", type: "number", width: "11%" },
    { key: "cost_code_id", label: "Cost code", type: "select", options: costCodes, placeholder: "From work order" },
    { key: "notes", label: "Notes" }
  ];
  const plantColumns: GridColumn<Plant>[] = [
    { key: "equipment_id", label: "Machine", type: "select", options: refs.options("equipment", true), width: "32%" },
    { key: "worked_hours", label: "Working hrs", type: "number", width: "12%" },
    { key: "idle_hours", label: "Idle hrs", type: "number", width: "12%" },
    { key: "cost_code_id", label: "Cost code", type: "select", options: costCodes, placeholder: "From work order" },
    { key: "notes", label: "Notes" }
  ];
  const materialColumns: GridColumn<Material>[] = [
    { key: "material_id", label: "Material", type: "select", options: refs.options("materials"), width: "30%" },
    { key: "store_id", label: "Taken from store", type: "select", options: refs.options("stores") },
    { key: "qty", label: "Quantity used", type: "number", width: "12%" },
    { key: "cost_code_id", label: "Cost code", type: "select", options: costCodes, placeholder: "From work order" },
    { key: "notes", label: "Notes" }
  ];
  const delayColumns: GridColumn<Delay>[] = [
    { key: "reason", label: "Reason", type: "select", options: delayReasons.map((value) => ({ value, label: value.replace("Waiting for drawings / RFI", "Waiting for drawings or an answer") })), width: "30%" },
    { key: "hours", label: "Hours lost", type: "number", width: "12%" },
    { key: "note", label: "What happened" }
  ];
  const defaultOrder = header.work_order_id || null;
  const defaultCode = orders.find((order) => order.id === defaultOrder)?.raw?.cost_code_id ?? null;

  const banner = <>
    <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
    {warnings.length > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><strong className="flex items-center gap-2"><AlertTriangle size={16} />Approved, but some costs could not be worked out:</strong><ul className="mt-1 list-disc pl-6">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div>}
  </>;

  if (mode === "new" && selectedProjectId) {
    return <CreateLogDialog projectId={selectedProjectId} orders={orderOptions} crews={refs.options("crews", true)}
      crewOf={(id) => orders.find((order) => order.id === id)?.raw?.crew_id ?? undefined}
      onClose={() => setMode("list")} onCreated={(log) => { setTab("All"); void list.reload(); void open(log.id); }} />;
  }

  if (mode === "detail") {
    const approver = can("daily_logs.approve");
    const send = editable && <button type="button" disabled={action.busy} onClick={() => void command("submit")} className={primaryButtonClass}><Send size={18} />Send for approval</button>;
    const saveButton = editable && <button type="button" disabled={action.busy || !dirty} onClick={() => void save()} className={secondaryButtonClass}><Save size={18} />{dirty ? "Save draft" : "Saved"}</button>;
    return <DetailPage backLabel="All daily reports" onBack={backToList}
      subtitle={detail ? [detail.foreman_name && `By ${detail.foreman_name}`, detail.approved_by_name && `approved by ${detail.approved_by_name}`].filter(Boolean).join(" · ") || undefined : undefined}
      title={detail ? `Daily report · ${day(detail.log_date)}` : "Daily report"}
      status={detail && <><LogStatus status={detail.status} />{detail.work_order_code && <Pill tone="blue">{detail.work_order_code}</Pill>}{detail.shift && <Pill tone="slate">{detail.shift} shift</Pill>}</>}
      actions={detail && <>
        {saveButton}{send}
        {detail.status === "Submitted" && approver && <>
          <button type="button" disabled={action.busy} onClick={() => void command("approve")} className={primaryButtonClass}><CheckCircle2 size={18} />Approve</button>
          <button type="button" disabled={action.busy} onClick={() => setShowReject(true)} className={dangerButtonClass}><XCircle size={18} />Send back</button>
        </>}
        {detail.status === "Approved" && approver && <button type="button" disabled={action.busy} onClick={() => void command("reopen")} className={secondaryButtonClass}><RotateCcw size={18} />Reopen</button>}
      </>}>
      {banner}
      {!detail ? <Empty>Loading…</Empty> : <>
        {detail.status === "Rejected" && detail.rejection_reason && <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-900"><strong className="block">Sent back. What to fix:</strong>{detail.rejection_reason}</div>}
        {detail.status === "Submitted" && !approver && <Hint>Sent. Waiting for the site manager to approve it.</Hint>}
        {showReject && <form onSubmit={(event) => { event.preventDefault(); void command("reject", { reason: rejectReason.trim() }); }} className="grid gap-4 rounded-xl border border-rose-200 bg-white p-5">
          <label className={labelClass}><span>What needs to be fixed? The foreman will see this.<Req /></span><textarea autoFocus required rows={3} value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} className={inputClass} /></label>
          <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setShowReject(false)} className={secondaryButtonClass}>Cancel</button><button type="submit" disabled={action.busy} className={dangerButtonClass}><XCircle size={18} />Send back</button></div>
        </form>}

        <FormTabs wide steps={false} tabs={[
          { label: "About the day", content: <section className={`${panelClass} grid gap-4 p-5`}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className={`${labelClass} lg:col-span-2`}>Work order<Select disabled={!editable} value={header.work_order_id} onChange={(value) => changeHeader("work_order_id", value)} options={orderOptions} placeholder="No work order" /></label>
            <label className={labelClass}>Crew<Select disabled={!editable} value={header.crew_id} onChange={(value) => changeHeader("crew_id", value)} options={refs.options("crews", true)} placeholder="Not set" /></label>
            <label className={labelClass}>Shift<Select disabled={!editable} value={header.shift} onChange={(value) => changeHeader("shift", value)} options={["Day", "Night"].map((value) => ({ value, label: value }))} placeholder="Not set" /></label>
            <label className={labelClass}>Weather<input disabled={!editable} value={header.weather} onChange={(event) => changeHeader("weather", event.target.value)} placeholder="e.g. Sunny, 31°C" className={inputClass} /></label>
            <label className={`${labelClass} sm:col-span-2 lg:col-span-3`}>What was done today?<input disabled={!editable} value={header.summary} onChange={(event) => changeHeader("summary", event.target.value)} placeholder="A short summary" className={inputClass} /></label>
          </div>
        </section> },
          { label: "Work done", count: lines.quantities.length, content: <LineGrid title="Work done" rows={lines.quantities} columns={quantityColumns} readOnly={!editable} onChange={(quantities) => changeLines({ quantities })} blank={() => ({ work_order_id: defaultOrder, cost_code_id: defaultCode, qty: 0, notes: null })} empty="No work recorded yet. Press Add line to record how much was done." /> },
          { label: "People", count: lines.labour.length, content: <LineGrid title="People who worked" rows={lines.labour} columns={labourColumns} readOnly={!editable} onChange={(labour) => changeLines({ labour })} actions={<button type="button" onClick={addCrewMembers} className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-blue-700"><UsersRound size={16} />Add the whole crew</button>} blank={() => ({ worker_id: null, trade_id: null, cost_code_id: defaultCode, regular_hours: 8, ot_hours: 0, notes: null })} empty="No one added yet. Press Add the whole crew to fill it in." /> },
          { label: "Machines", count: lines.equipment.length, content: <LineGrid title="Machines used" rows={lines.equipment} columns={plantColumns} readOnly={!editable} onChange={(equipment) => changeLines({ equipment })} blank={() => ({ equipment_id: null, cost_code_id: defaultCode, worked_hours: 8, idle_hours: 0, notes: null })} empty="No machines recorded." /> },
          { label: "Materials", count: lines.materials.length, content: <LineGrid title="Materials used" rows={lines.materials} columns={materialColumns} readOnly={!editable} onChange={(materials) => changeLines({ materials })} blank={() => ({ material_id: null, store_id: (refs.options("stores")[0]?.value) ?? null, cost_code_id: defaultCode, qty: 0, notes: null })} empty="No materials recorded." /> },
          { label: "Delays", count: lines.delays.length, alert: true, content: <LineGrid title="Delays" rows={lines.delays} columns={delayColumns} readOnly={!editable} onChange={(delays) => changeLines({ delays })} blank={() => ({ reason: "Weather", hours: 1, note: null })} empty="No delays. Good." /> },
          { label: "Photos", count: detail.attachments.length, content: <section className="rounded-xl border border-slate-200 bg-white">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3"><strong className="text-sm font-semibold text-slate-800">Photos</strong>
            {can("attachments.create") && <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 text-sm font-semibold text-blue-700"><Camera size={16} />Take or add a photo<input type="file" accept="image/*" capture="environment" disabled={action.busy} className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPhoto(file); event.currentTarget.value = ""; }} /></label>}
          </header>
          {detail.attachments.length === 0 ? <p className="px-4 py-6 text-center text-sm text-slate-600">No photos yet.</p> : <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4 lg:grid-cols-6">{detail.attachments.map((photo) => <a key={photo.id} href={photo.secure_url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-slate-200"><img src={photo.secure_url} alt={photo.filename ?? "Site photo"} className="aspect-square w-full object-cover" /></a>)}</div>}
        </section> }
        ]} />

        {editable && <div className="sticky bottom-3 z-10 flex flex-wrap justify-end gap-2 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur">{saveButton}{send}</div>}
      </>}
    </DetailPage>;
  }

  return <ModuleFrame title="Daily reports" description="What happened on site each day: work done, people, machines, materials and delays." projectLabel={projectLabel} action={can("daily_logs.create") ? "New daily report" : undefined} onAction={() => { action.clear(); setMode("new"); window.scrollTo({ top: 0 }); }}>
    {banner}
    {!selectedProjectId ? <Panel title="Daily reports" icon={ClipboardCheck}><Empty>Select a project first.</Empty></Panel> : <Panel title="Daily reports" icon={ClipboardCheck}>
      <div className="grid gap-3 p-4">
        <SearchToolbar value={search} onChange={setSearch} placeholder="Search by date, work order, crew or foreman" />
        <FilterChips value={tab} onChange={setTab} options={statusTabs.map((status) => ({ value: status, label: statusText[status], count: countOf(status) }))} />
      </div>
      {shown.length === 0 ? <Empty>{list.loading ? "Loading…" : tab === "All" && !search ? "No daily reports yet." : "No reports in this list."}</Empty> : <>
        <ul className="divide-y divide-slate-100 border-t border-slate-100 md:hidden">{pageLogs.map((log) => <li key={log.id}><button type="button" onClick={() => void open(log.id)} className="flex w-full items-start justify-between gap-3 px-4 py-4 text-left hover:bg-slate-50">
          <span className="min-w-0"><strong className="block text-base text-slate-900">{day(log.log_date)}</strong>
            <span className="block truncate text-sm text-slate-700">{log.work_order_code ? `${log.work_order_code} · ${log.work_order_activity ?? ""}` : "No work order"}</span>
            <small className="block text-xs text-slate-600">{[log.crew_name, log.foreman_name].filter(Boolean).join(" · ") || "—"}</small></span>
          <LogStatus status={log.status} />
        </button></li>)}</ul>
        <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[720px] text-left">
          <thead><tr>{["Date", "Work order", "Crew", "Foreman", "Status", "Actions"].map((heading) => <th key={heading} className={`${thClass} ${heading === "Actions" ? "text-right" : ""}`}>{heading}</th>)}</tr></thead>
          <tbody>{pageLogs.map((log) => <tr key={log.id} onClick={() => void open(log.id)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
            <td className={`${tdClass} font-semibold text-slate-900`}>{day(log.log_date)}</td>
            <td className={tdClass}>{log.work_order_code ? <><strong className="text-xs text-blue-700">{log.work_order_code}</strong> <span className="text-sm text-slate-700">{log.work_order_activity ?? ""}</span></> : <span className="text-slate-500">No work order</span>}</td>
            <td className={tdClass}>{log.crew_name ?? "—"}</td>
            <td className={tdClass}>{log.foreman_name ?? "—"}</td>
            <td className={tdClass}><LogStatus status={log.status} /></td>
            <td className={tdClass}><RowActions onView={() => void open(log.id)} /></td>
          </tr>)}</tbody>
        </table></div>
      </>}
      <Pagination {...paging} />
    </Panel>}
  </ModuleFrame>;
}

function CreateLogDialog({ projectId, orders, crews, crewOf, onClose, onCreated }: { projectId: string; orders: Array<{ value: string; label: string }>; crews: Array<{ value: string; label: string }>; crewOf: (orderId: string) => string | undefined; onClose: () => void; onCreated: (log: DailyLog) => void }) {
  const [form, setForm] = useState({ log_date: today(), work_order_id: "", crew_id: "", shift: "Day", weather: "", summary: "" });
  const action = useAction();
  async function submit(event: FormEvent) {
    event.preventDefault();
    const created = await action.run(() => api.createDailyLog(projectId, { log_date: form.log_date, work_order_id: form.work_order_id || null, crew_id: form.crew_id || null, shift: form.shift || null, weather: form.weather || null, summary: form.summary || null }));
    if (created) onCreated(created);
  }
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const pickOrder = (value: string) => setForm((current) => ({ ...current, work_order_id: value, crew_id: current.crew_id || crewOf(value) || "" }));
  return <Dialog inline title="New daily report" onClose={onClose} onSubmit={submit} submitLabel="Next: add work, people and photos" busy={action.busy} error={action.error}>
    <p className="max-w-3xl text-sm text-slate-600">Start with the basics. On the next screen you add the work done, the people and machines, materials used, delays and photos.</p>
    <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <label className={labelClass}><span>Date<Req /></span><input type="date" required max={today()} value={form.log_date} onChange={(event) => set("log_date")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Shift<Select value={form.shift} onChange={set("shift")} options={["Day", "Night"].map((value) => ({ value, label: value }))} /></label>
      <label className={`${labelClass} sm:col-span-2`}>Which work order was this for?<Select value={form.work_order_id} onChange={pickOrder} options={orders} placeholder="No work order" /></label>
      <label className={labelClass}>Crew<Select value={form.crew_id} onChange={set("crew_id")} options={crews} placeholder="Not set" /></label>
      <label className={labelClass}>Weather<input value={form.weather} onChange={(event) => set("weather")(event.target.value)} placeholder="e.g. Sunny, 31°C" className={inputClass} /></label>
      <label className={`${labelClass} sm:col-span-2`}>What was done today?<textarea rows={3} value={form.summary} onChange={(event) => set("summary")(event.target.value)} placeholder="A short summary" className={inputClass} /></label>
    </div>
  </Dialog>;
}
