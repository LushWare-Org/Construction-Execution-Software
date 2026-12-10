import { useEffect, useState, type FormEvent } from "react";
import { Database, Plus, Trash2 } from "lucide-react";
import { api, type WorkspaceModule, type WorkspaceModuleRecord } from "../../lib/api";
import { DataTable, ModuleFrame, Panel, primaryButtonClass, secondaryButtonClass } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

interface DatabaseModuleProps extends ModulePageProps {
  module: WorkspaceModule;
  title: string;
  description: string;
}

export function DatabaseModule({ module, title, description, projectLabel, selectedProjectId }: DatabaseModuleProps) {
  const [records, setRecords] = useState<WorkspaceModuleRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [recordTitle, setRecordTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [status, setStatus] = useState("draft");
  const [details, setDetails] = useState("{}");

  useEffect(() => {
    let cancelled = false;
    setRecords([]);
    setError(null);
    if (!selectedProjectId) return;
    setLoading(true);
    api.listModuleRecords(selectedProjectId, module)
      .then((data) => { if (!cancelled) setRecords(data); })
      .catch((reason: Error) => { if (!cancelled) setError(reason.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [module, selectedProjectId]);

  async function createRecord(event: FormEvent) {
    event.preventDefault();
    if (!selectedProjectId) return;
    let parsedDetails: Record<string, unknown>;
    try { parsedDetails = JSON.parse(details); }
    catch { setError("Details must be valid JSON."); return; }
    try {
      const created = await api.createModuleRecord(selectedProjectId, module, { title: recordTitle, subtitle, status, details: parsedDetails });
      setRecords((current) => [created, ...current]);
      setRecordTitle(""); setSubtitle(""); setStatus("draft"); setDetails("{}"); setShowForm(false); setError(null);
    } catch (reason) { setError((reason as Error).message); }
  }

  async function removeRecord(id: string) {
    if (!selectedProjectId) return;
    try {
      await api.deleteModuleRecord(selectedProjectId, module, id);
      setRecords((current) => current.filter((record) => record.id !== id));
      setError(null);
    } catch (reason) { setError((reason as Error).message); }
  }

  const rows = records.map((record) => [
    record.title,
    record.subtitle || "—",
    record.status,
    new Date(record.updated_at).toLocaleString()
  ]);

  return <ModuleFrame title={title} description={description} projectLabel={projectLabel} action={selectedProjectId ? "Add record" : undefined} onAction={() => setShowForm(true)}>
    {error && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
    <Panel title={`${title} records`} icon={Database}>
      {loading ? <p className="p-8 text-center text-xs text-slate-500">Loading database records…</p> : !selectedProjectId ? <p className="p-8 text-center text-xs text-slate-500">Select a project to load this module.</p> : <div className="overflow-x-auto">
        <DataTable columns={["Record", "Description", "Status", "Updated"]} rows={rows} empty="No records have been added to this module yet." />
      </div>}
    </Panel>
    {records.length > 0 && <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">{records.map((record) => <article key={record.id} className="rounded-md border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate text-sm font-bold text-slate-800">{record.title}</h2><p className="mt-1 text-xs text-slate-500">{record.subtitle || "No description"}</p></div><button type="button" aria-label={`Delete ${record.title}`} onClick={() => void removeRecord(record.id)} className="grid size-8 shrink-0 place-items-center rounded text-red-600 hover:bg-red-50"><Trash2 size={15} /></button></div><div className="mt-3 flex items-center justify-between gap-2 text-[10px] text-slate-500"><span>{record.status}</span><time>{new Date(record.updated_at).toLocaleString()}</time></div>{Object.keys(record.details).length > 0 && <dl className="mt-3 grid gap-1 border-t border-slate-100 pt-3">{Object.entries(record.details).map(([key, value]) => <div key={key} className="flex justify-between gap-3 text-[10px]"><dt className="text-slate-500">{key}</dt><dd className="max-w-[65%] truncate font-semibold text-slate-700">{String(value)}</dd></div>)}</dl>}</article>)}</div>}
    {showForm && <div className="fixed inset-0 z-30 grid place-items-center bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowForm(false); }}><form onSubmit={createRecord} className="grid w-full max-w-lg gap-3 rounded-lg border border-slate-200 bg-white p-6 shadow-2xl"><div><p className="text-[9px] font-bold tracking-widest text-blue-700">{title.toUpperCase()}</p><h2 className="mt-1 font-display text-xl font-extrabold text-[#173b63]">Add database record</h2></div><label className="grid gap-1 text-xs font-semibold text-slate-700">Title<input autoFocus required value={recordTitle} onChange={(event) => setRecordTitle(event.target.value)} className="rounded border border-slate-300 px-3 py-2 text-sm font-normal" /></label><label className="grid gap-1 text-xs font-semibold text-slate-700">Description<input value={subtitle} onChange={(event) => setSubtitle(event.target.value)} className="rounded border border-slate-300 px-3 py-2 text-sm font-normal" /></label><label className="grid gap-1 text-xs font-semibold text-slate-700">Status<input required value={status} onChange={(event) => setStatus(event.target.value)} className="rounded border border-slate-300 px-3 py-2 text-sm font-normal" /></label><label className="grid gap-1 text-xs font-semibold text-slate-700">Details JSON<textarea rows={5} value={details} onChange={(event) => setDetails(event.target.value)} className="rounded border border-slate-300 px-3 py-2 font-mono text-xs font-normal" /></label><div className="flex justify-end gap-2"><button type="button" className={secondaryButtonClass} onClick={() => setShowForm(false)}>Cancel</button><button type="submit" className={primaryButtonClass}><Plus size={14} />Save record</button></div></form></div>}
  </ModuleFrame>;
}
