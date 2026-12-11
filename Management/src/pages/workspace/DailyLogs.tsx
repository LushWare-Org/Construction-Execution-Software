import { useEffect, useState, type FormEvent } from "react";
import { Camera, ClipboardCheck, Save } from "lucide-react";
import { api, type DailyLog } from "../../lib/api";
import { ModuleFrame, Panel, primaryButtonClass, secondaryButtonClass } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

const inputClass = "rounded border border-slate-300 bg-white px-3 py-2 text-sm";

export function DailyLogs({ projectLabel, selectedProjectId, orders }: ModulePageProps) {
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [logDate, setLogDate] = useState(new Date().toISOString().slice(0, 10));
  const [workOrderId, setWorkOrderId] = useState("");
  const [weather, setWeather] = useState("");
  const [shift, setShift] = useState("");
  const [summary, setSummary] = useState("");
  const [quantities, setQuantities] = useState("[]");
  const [labour, setLabour] = useState("[]");
  const [equipment, setEquipment] = useState("[]");
  const [materials, setMaterials] = useState("[]");
  const [delays, setDelays] = useState("[]");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uploading, setUploading] = useState(false);

  async function load() {
    if (!selectedProjectId) return;
    try { setLogs(await api.listDailyLogs(selectedProjectId)); setError(""); }
    catch (reason) { setError((reason as Error).message); }
  }

  useEffect(() => { setLogs([]); setSelectedId(""); void load(); }, [selectedProjectId]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!selectedProjectId) return;
    try {
      const created = await api.createDailyLog(selectedProjectId, {
        log_date: logDate,
        work_order_id: workOrderId || null,
        weather: weather || null,
        shift: shift || null,
        summary: summary || null
      });
      setLogs((current) => [created, ...current]);
      setSelectedId(created.id); setNotice("Daily log created"); setError("");
    } catch (reason) { setError((reason as Error).message); }
  }

  async function saveLines() {
    if (!selectedProjectId || !selectedId) return;
    try {
      const parseJson = (value: string) => { const result = JSON.parse(value); if (!Array.isArray(result)) throw new Error("Line sections must contain JSON arrays"); return result; };
      await api.saveDailyLogLines(selectedProjectId, selectedId, {
        quantities: parseJson(quantities), labour: parseJson(labour), equipment: parseJson(equipment), materials: parseJson(materials), delays: parseJson(delays)
      });
      setNotice("Line entries saved"); setError("");
    } catch (reason) { setError((reason as Error).message); }
  }

  async function command(command: "submit" | "approve" | "reject" | "reopen") {
    if (!selectedProjectId || !selectedId) return;
    try {
      let body: Record<string, unknown> | undefined;
      if (command === "reject") {
        const reason = window.prompt("Rejection reason");
        if (!reason) return;
        body = { reason };
      }
      const updated = await api.commandDailyLog(selectedProjectId, selectedId, command, body);
      setLogs((current) => current.map((log) => log.id === updated.id ? updated : log));
      setNotice(`Daily log ${command === "approve" ? "approved" : command === "submit" ? "submitted" : command === "reopen" ? "reopened" : "rejected"}`); setError("");
    } catch (reason) { setError((reason as Error).message); }
  }

  async function uploadPhoto(file: File) {
    if (!selectedProjectId || !selectedId) { setError("Create or select a daily log before uploading a photo."); return; }
    setUploading(true); setError("");
    try {
      const sign = await api.signCloudinaryAttachment(selectedProjectId, selectedId, "daily_log");
      const form = new FormData();
      form.append("file", file);
      form.append("api_key", sign.api_key);
      form.append("timestamp", String(sign.timestamp));
      form.append("signature", sign.signature);
      form.append("folder", sign.folder);
      const response = await fetch(`https://api.cloudinary.com/v1_1/${sign.cloud_name}/image/upload`, { method: "POST", body: form });
      const uploaded = await response.json();
      if (!response.ok) throw new Error(uploaded.error?.message ?? "Cloudinary upload failed");
      await api.confirmAttachment({
        project_id: selectedProjectId, entity_type: "daily_log", entity_id: selectedId,
        public_id: uploaded.public_id, secure_url: uploaded.secure_url, resource_type: "image",
        format: uploaded.format, filename: file.name, mime_type: file.type, size_bytes: uploaded.bytes
      });
      setNotice("Photo uploaded");
    } catch (reason) { setError((reason as Error).message); }
    finally { setUploading(false); }
  }

  const selected = logs.find((log) => log.id === selectedId);

  return <ModuleFrame title="Daily Logs" description="Field quantities, labour, equipment, materials and delays." projectLabel={projectLabel}>
    {(error || notice) && <div className={`rounded border px-3 py-2 text-xs ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</div>}
    {!selectedProjectId ? <Panel title="Daily log" icon={ClipboardCheck}><p className="p-8 text-center text-xs text-slate-500">Select a project first.</p></Panel> : <div className="grid gap-3 xl:grid-cols-[300px_minmax(0,1fr)]">
      <Panel title="Log register" icon={ClipboardCheck}>
        <form onSubmit={create} className="grid gap-3 border-b border-slate-100 p-3">
          <label className="grid gap-1 text-xs font-semibold text-slate-700">Log date<input type="date" required value={logDate} onChange={(event) => setLogDate(event.target.value)} className={inputClass} /></label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">Work order<select value={workOrderId} onChange={(event) => setWorkOrderId(event.target.value)} className={inputClass}><option value="">No work order</option>{orders.map((order) => <option key={order.id} value={order.id}>{order.code} — {order.activity}</option>)}</select></label>
          <div className="grid grid-cols-2 gap-2"><label className="grid gap-1 text-xs font-semibold text-slate-700">Weather<input value={weather} onChange={(event) => setWeather(event.target.value)} className={inputClass} /></label><label className="grid gap-1 text-xs font-semibold text-slate-700">Shift<input value={shift} onChange={(event) => setShift(event.target.value)} className={inputClass} /></label></div>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">Summary<textarea rows={3} value={summary} onChange={(event) => setSummary(event.target.value)} className={inputClass} /></label>
          <button type="submit" className={primaryButtonClass}>Create log</button>
        </form>
        <div className="max-h-[520px] overflow-y-auto">{logs.map((log) => <button type="button" key={log.id} onClick={() => setSelectedId(log.id)} className={`flex w-full items-center justify-between border-b border-slate-100 px-3 py-3 text-left ${selectedId === log.id ? "bg-blue-50" : "hover:bg-slate-50"}`}><span><strong className="block text-xs text-slate-800">{log.log_date}</strong><small className="mt-1 block text-[10px] text-slate-500">{log.summary || "No summary"}</small></span><span className="rounded px-2 py-1 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">{log.status}</span></button>)}</div>
      </Panel>

      <Panel title={selected ? `Daily log — ${selected.log_date} — ${selected.status}` : "Line entry"} icon={ClipboardCheck}>
        {!selected ? <p className="p-8 text-center text-xs text-slate-500">Select or create a daily log.</p> : <>
          <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
            <button type="button" onClick={saveLines} className={secondaryButtonClass}><Save size={14} />Save lines</button>
            <button type="button" onClick={() => void command("submit")} className={primaryButtonClass}>Submit</button>
            <button type="button" onClick={() => void command("approve")} className={primaryButtonClass}>Approve</button>
            <button type="button" onClick={() => void command("reject")} className={secondaryButtonClass}>Reject</button>
            <button type="button" onClick={() => void command("reopen")} className={secondaryButtonClass}>Reopen</button>
            <label className={`${secondaryButtonClass} cursor-pointer`}><Camera size={14} />{uploading ? "Uploading…" : "Add photo"}<input type="file" accept="image/*" disabled={uploading} className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPhoto(file); event.currentTarget.value = ""; }} /></label>
          </div>
          <div className="grid gap-3 p-4 lg:grid-cols-2">
            <JsonSection title="Quantities" value={quantities} onChange={setQuantities} />
            <JsonSection title="Labour" value={labour} onChange={setLabour} />
            <JsonSection title="Equipment" value={equipment} onChange={setEquipment} />
            <JsonSection title="Materials" value={materials} onChange={setMaterials} />
            <JsonSection title="Delays" value={delays} onChange={setDelays} />
          </div>
        </>}
      </Panel>
    </div>}
  </ModuleFrame>;
}

function JsonSection({ title, value, onChange }: { title: string; value: string; onChange: (value: string) => void }) {
  return <label className="grid gap-1 text-xs font-semibold text-slate-700">{title}<textarea rows={7} value={value} onChange={(event) => onChange(event.target.value)} spellCheck={false} className="rounded border border-slate-300 bg-slate-950 p-3 font-mono text-xs text-slate-100" /></label>;
}
