import { Fragment, useEffect, useState, type FormEvent } from "react";
import { ChevronDown, ChevronRight, Clock, GitBranch, Package, ShieldAlert } from "lucide-react";
import { api, type MaterialAlert, type ReadinessBlocker, type SequencePlan, type SequenceTemplate } from "../../../lib/api";
import { Dialog, Pill, day, inputClass, labelClass } from "./components";

export interface ReadinessRow {
  id: string;
  activity_code: string;
  title: string;
  status: string;
  start_date: string;
  finish_date: string;
  readiness: string;
  blockers: ReadinessBlocker[];
  ready_from: string | null;
  sequence_no: string | null;
  sequence_rank: number;
  after: string[];
}

const readinessTone = (value: string) => value === "Ready to start" || value === "Done" ? "green" : value.startsWith("Waiting") || value === "On hold" ? "amber" : value === "Cancelled" ? undefined : "blue";

export const materialAlertTone: Record<MaterialAlert, string | undefined> = {
  "Too late": "red", Overdue: "red", "Order now": "red", "Delivery late": "amber", "Order soon": "amber", "No date": "amber", "Not due yet": undefined, Requested: "blue", "On order": "blue", Covered: "green"
};
export const materialAlertHelp: Record<MaterialAlert, string> = {
  "Too late": "Even if ordered today, it arrives after it is needed",
  Overdue: "The last day to send the purchase order has passed — order today, or delivery will be late",
  "Order now": "The day to raise the request has come — raise it now so there is time for approval and prices",
  "Delivery late": "Ordered, but the delivery date is after it is needed",
  "Order soon": "The request must be raised within 7 days",
  "No date": "Short, but no need-by date — link an activity or set a date",
  "Not due yet": "Short, but there is still time before the request date",
  Requested: "Asked for in a request or purchase order that is not approved yet",
  "On order": "Covered by an open purchase order that arrives in time",
  Covered: "Covered by stock on hand"
};
export const needsOrdering = (line: { short_qty: number; status: MaterialAlert }) => line.short_qty > 0 && line.status !== "Not due yet";

export const readinessLabels: Record<string, string> = { "Waiting for predecessor": "Waiting for earlier work", "Waiting for approval": "Waiting for a check", "In execution": "Under way" };
const blockerIcon ={ predecessor: GitBranch, gap: Clock, material: Package, approval: ShieldAlert };
const blockerLabel = { predecessor: "Work before", gap: "Waiting time", material: "Material", approval: "Approval" };

export function ReadinessToggle({ row, open, onToggle }: { row: ReadinessRow; open: boolean; onToggle: () => void }) {
  const label = readinessLabels[row.readiness] ?? row.readiness;
  if (row.blockers.length === 0) return <Pill tone={readinessTone(row.readiness)}>{label}</Pill>;
  return <button type="button" aria-expanded={open} title={open ? "Hide why" : "Show why"} onClick={(event) => { event.stopPropagation(); onToggle(); }} className="inline-flex min-h-9 items-center gap-1 text-left">
    <Pill tone={readinessTone(row.readiness)}>{label} · {row.blockers.length}</Pill>
    {open ? <ChevronDown size={16} className="text-slate-500" /> : <ChevronRight size={16} className="text-slate-500" />}
  </button>;
}

export function BlockerList({ row }: { row: ReadinessRow }) {
  return <div className="grid gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-3">
    <p className="text-sm font-semibold text-amber-900">Why {row.activity_code} cannot start yet</p>
    <ul className="grid gap-1.5">{row.blockers.map((blocker) => {
      const Icon = blockerIcon[blocker.kind];
      return <li key={blocker.text} className="flex items-start gap-2 text-sm text-slate-700">
        <Icon size={16} className="mt-0.5 shrink-0 text-amber-700" />
        <span><strong className="font-semibold text-slate-600">{blockerLabel[blocker.kind]}:</strong> {blocker.text}</span>
      </li>;
    })}</ul>
    {row.ready_from && <p className="text-sm font-semibold text-slate-700">Can start from {day(row.ready_from)} if nothing else changes.</p>}
  </div>;
}

export function StepCell({ row }: { row: ReadinessRow }) {
  if (!row.sequence_no) return <span className="text-xs text-slate-500" title="Not linked to other activities in this package">—</span>;
  return <span className="whitespace-nowrap"><strong className="text-slate-800">{row.sequence_no}</strong>{row.after.length > 0 && <small className="block text-xs text-slate-500">after {row.after.join(", ")}</small>}</span>;
}

export function useExpanded() {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  return { isOpen: (id: string) => open.has(id), toggle };
}

export function ActivitySequence({ activities }: { activities: ReadinessRow[] }) {
  const expanded = useExpanded();
  const firstLoose = activities.findIndex((row) => !row.sequence_no);
  return <ol className="grid gap-1 border-l-2 border-slate-200 py-1 pl-3">
    {activities.map((row, index) => <Fragment key={row.id}>
      {index === firstLoose && index > 0 && <li className="pt-1 text-xs font-bold text-slate-500">Not sequenced</li>}
      <li className={`grid gap-1 ${row.status === "Cancelled" ? "opacity-60" : ""}`}>
        <div className="grid grid-cols-[44px_1fr_auto] items-center gap-2 sm:grid-cols-[44px_1fr_170px_auto]">
          <StepCell row={row} />
          <span className="min-w-0 truncate text-xs"><strong className="text-blue-700">{row.activity_code}</strong> <span className={row.status === "Cancelled" ? "line-through" : ""}>{row.title}</span></span>
          <span className="hidden text-xs text-slate-500 sm:block">{day(row.start_date)} → {day(row.finish_date)}</span>
          <ReadinessToggle row={row} open={expanded.isOpen(row.id)} onToggle={() => expanded.toggle(row.id)} />
        </div>
        {expanded.isOpen(row.id) && <div className="ml-[52px]"><BlockerList row={row} /></div>}
      </li>
    </Fragment>)}
  </ol>;
}

const fieldClass = inputClass;
const fieldLabel = labelClass;
const linkStatus = { new: { label: "Will link", tone: "green" }, exists: { label: "Already linked", tone: undefined }, loop: { label: "Skipped: would make a loop", tone: "amber" } } as const;

export function ApplySequenceDialog({ projectId, packageId, packages, defaultStart, onClose, onApplied }: {
  projectId: string;
  packageId?: string;
  packages?: Array<{ id: string; label: string }>;
  defaultStart?: string | null;
  onClose: () => void;
  onApplied: (plan: SequencePlan) => void;
}) {
  const [templates, setTemplates] = useState<SequenceTemplate[] | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [target, setTarget] = useState(packageId ?? "");
  const [start, setStart] = useState(defaultStart ?? new Date().toISOString().slice(0, 10));
  const [preview, setPreview] = useState<SequencePlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.listSequenceTemplates().then((list) => { if (!cancelled) { setTemplates(list); if (list.length === 1) setTemplateId(list[0].id); } }).catch((reason: Error) => { if (!cancelled) { setTemplates([]); setError(reason.message); } });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setPreview(null);
    if (!templateId || !target || !start) return;
    let cancelled = false;
    api.applySequence(projectId, target, { template_id: templateId, start_date: start, dry_run: true })
      .then((plan) => { if (!cancelled) { setPreview(plan); setError(null); } })
      .catch((reason: Error) => { if (!cancelled) setError(reason.message); });
    return () => { cancelled = true; };
  }, [projectId, templateId, target, start]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!preview) { setError("Choose a sequence and a work package first."); return; }
    if (preview.create === 0 && preview.new_links === 0 && !preview.steps.some((step) => step.hold)) { setError("Nothing to add: every step and link is already in this package."); return; }
    setBusy(true);
    try { onApplied(await api.applySequence(projectId, target, { template_id: templateId, start_date: start })); }
    catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }

  return <Dialog inline title="Apply a standard work sequence" onClose={onClose} onSubmit={submit} busy={busy} submitLabel="Apply sequence" error={error}>
    <p className="max-w-3xl text-sm text-slate-600">A sequence is a saved list of steps in the usual order, for example formwork → rebar → inspection → concrete. Applying it adds the missing activities and links them in that order.</p>
    {templates?.length === 0 ? <p className="text-sm text-slate-600">No sequences yet. A company administrator can add them in Settings → Work templates.</p> : <>
      <div className="grid max-w-4xl gap-4 sm:grid-cols-3">
        <label className={fieldLabel}>Sequence<select required value={templateId} onChange={(event) => setTemplateId(event.target.value)} className={fieldClass}>
          <option value="">{templates ? "Choose…" : "Loading…"}</option>{templates?.map((template) => <option key={template.id} value={template.id}>{template.name} ({template.steps.length} steps)</option>)}
        </select></label>
        {!packageId && <label className={fieldLabel}>Work package<select required value={target} onChange={(event) => setTarget(event.target.value)} className={fieldClass}>
          <option value="">Choose…</option>{packages?.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>}
        <label className={fieldLabel}>First step starts<input required type="date" value={start} onChange={(event) => setStart(event.target.value)} className={fieldClass} /></label>
      </div>
      {preview && <div className="grid max-w-4xl gap-2">
        <p className="text-sm text-slate-700">In <strong>{preview.package}</strong>: {preview.create} new activit{preview.create === 1 ? "y" : "ies"}, {preview.reuse} already there (matched by name, dates kept), {preview.new_links} new link{preview.new_links === 1 ? "" : "s"}.</p>
        <ol className="grid gap-1 rounded border border-slate-200 p-2 text-sm">{preview.steps.map((step) => {
          const link = preview.links.find((item) => item.to === step.index);
          return <li key={step.index} className="grid gap-0.5 border-b border-slate-100 py-1.5 last:border-0">
            {link && <span className="text-xs text-slate-500">{link.link_type === "SS" ? "after previous starts" : "after previous finishes"}{link.lag_days > 0 ? `, wait ${link.lag_days} working day${link.lag_days === 1 ? "" : "s"}` : ""} · <Pill tone={linkStatus[link.status].tone}>{linkStatus[link.status].label}</Pill></span>}
            <span className="flex flex-wrap items-center gap-2">
              <span className="w-6 text-xs font-bold text-slate-500">{step.index + 1}</span>
              <span className="font-semibold text-slate-800">{step.existing_label ?? step.title}</span>
              <Pill tone={step.existing_id ? undefined : "blue"}>{step.existing_id ? "Existing" : "New"}</Pill>
              <span className="text-xs text-slate-500">{day(step.start)} → {day(step.finish)}</span>
              {step.hold && <span className="inline-flex items-center gap-1 text-xs text-amber-700"><ShieldAlert size={12} />Hold: {step.hold}</span>}
            </span>
          </li>;
        })}</ol>
        <p className="text-sm text-slate-600">Nothing is deleted or moved. You can change dates, links and checks afterwards in Schedule.</p>
      </div>}
    </>}
  </Dialog>;
}
