import { useState, type FormEvent } from "react";
import { ChevronDown, Pencil, Trash2 } from "lucide-react";
import type { EntityDefinition, EntityField, EntityKey } from "@cems/entities";
import type { EntityInput, EntityRecord } from "../../../lib/api";
import { DetailGrid, DetailPage, Dialog, FormTabs, Req, ViewCard, dangerButtonClass, inputClass, labelClass, recordInfo, secondaryButtonClass } from "../modules/components";
import { formatValue, isNumeric, recordLabel, StatusPill, type RefRows } from "./format";

export function RecordForm({ definition, record, refs, suggestions, onCancel, onSave, onDelete }: {
  definition: EntityDefinition;
  record: EntityRecord | null;
  refs: RefRows;
  suggestions?: Record<string, string[]>;
  onCancel: () => void;
  onSave: (input: EntityInput) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const fields = [...definition.fields].sort((a, b) => Number(b.key === definition.labelKey) - Number(a.key === definition.labelKey));
  const isMain = (field: EntityField) => field.key === definition.labelKey || field.required || field.type === "longtext";
  const main = fields.filter(isMain);
  const extra = fields.filter((field) => !isMain(field));
  const [status, setStatus] = useState(record?.status ?? definition.statuses[0].value);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(definition.fields.map((field) => [field.key, record?.[field.key] == null ? "" : String(record[field.key])])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input: EntityInput = { status };
    for (const field of definition.fields) {
      const value = values[field.key].trim();
      if (!value && !record) continue;
      input[field.key] = !value ? (field.type === "longtext" ? "" : null) : isNumeric(field) ? Number(value) : value;
    }
    setSaving(true);
    try { await onSave(input); }
    catch (reason) { setError((reason as Error).message); }
    finally { setSaving(false); }
  }

  async function remove() {
    if (!onDelete) return;
    try { await onDelete(); }
    catch (reason) { setError((reason as Error).message); }
  }

  const set = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }));

  function control(field: EntityField, index: number) {
    if (field.type === "longtext") return <textarea rows={3} maxLength={1000} value={values[field.key]} onChange={(event) => set(field.key, event.target.value)} className={inputClass} />;
    if (field.type === "select") return <select required={field.required} value={values[field.key]} onChange={(event) => set(field.key, event.target.value)} className={inputClass}><option value="">Choose…</option>{field.options?.map((option) => <option key={option} value={option}>{option === "RFI" ? "Question" : option}</option>)}</select>;
    if (field.type === "ref") return <select required={field.required} value={values[field.key]} onChange={(event) => set(field.key, event.target.value)} className={inputClass}>
      <option value="">{field.required ? "Choose…" : "None"}</option>
      {(refs[field.ref as EntityKey] ?? []).map((row) => <option key={row.id} value={row.id}>{recordLabel(field.ref as EntityKey, row)}</option>)}
    </select>;
    if (suggestions?.[field.key]?.length) return <SuggestInput required={field.required} autoFocus={index === 0} maxLength={field.max ?? 200} value={values[field.key]} options={suggestions[field.key]} onChange={(value) => set(field.key, value)} />;
    return <input autoFocus={index === 0} required={field.required} type={isNumeric(field) ? "number" : field.type === "date" ? "date" : "text"} inputMode={isNumeric(field) ? "decimal" : undefined} min={isNumeric(field) ? 0 : undefined} max={field.type === "number" ? field.max : undefined}
      step={field.type === "money" ? "0.01" : isNumeric(field) ? "any" : undefined} maxLength={field.type === "text" ? field.max ?? 200 : undefined}
      value={values[field.key]} onChange={(event) => set(field.key, event.target.value)} className={inputClass} />;
  }
  const fieldLabel = (field: EntityField, index: number) => <label key={field.key} className={`${labelClass} ${field.type === "longtext" || index === 0 ? "sm:col-span-2" : ""}`}>
    <span>{field.label}{field.required && <Req />}</span>
    {control(field, index)}
  </label>;
  const statusField = <label className={labelClass}>Status<select value={status} onChange={(event) => setStatus(event.target.value)} className={inputClass}>{definition.statuses.map((item) => <option key={item.value}>{item.value}</option>)}</select></label>;
  const links = extra.filter((field) => field.type === "ref");
  const others = extra.filter((field) => field.type !== "ref");
  const grid = (items: EntityField[], first = false) => items.length > 0 && <div className="grid gap-4 sm:grid-cols-2">{items.map((field, index) => fieldLabel(field, first ? index : -1))}</div>;

  return <Dialog inline title={record ? `Edit ${definition.recordLabel}` : `New ${definition.recordLabel}`} onClose={onCancel} onSubmit={submit} submitLabel={record ? "Save changes" : `Save ${definition.recordLabel}`} busy={saving} error={error}>
    <FormTabs tabs={[
      { label: "Details", required: main.some((field) => field.required), content: <div className="grid gap-4 sm:grid-cols-2">{main.map(fieldLabel)}{statusField}</div> },
      { label: "Links", hint: `Connect this ${definition.recordLabel} to the rest of the project.`, content: grid(links) },
      { label: "Other details", content: grid(others) }
    ]} />
    {record && onDelete && <div className="max-w-3xl border-t border-slate-100 pt-4">
      <button type="button" onClick={() => void remove()} className={dangerButtonClass}><Trash2 size={16} />Delete this {definition.recordLabel}</button>
    </div>}
  </Dialog>;
}

export function RecordView({ definition, record, refs, title, onBack, onEdit, onDelete }: {
  definition: EntityDefinition;
  record: EntityRecord;
  refs: RefRows;
  title: string;
  onBack: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const fields = definition.fields.filter((field) => field.key !== definition.labelKey);
  const item = (field: EntityField) => ({ label: field.label, value: formatValue(field, record[field.key], refs) });
  const notes = fields.filter((field) => field.type === "longtext");
  const main = fields.filter((field) => field.required && field.type !== "longtext");
  const links = fields.filter((field) => !field.required && field.type === "ref");
  const others = fields.filter((field) => !field.required && field.type !== "ref" && field.type !== "longtext");
  const info = recordInfo(record);
  return <DetailPage backLabel="Back to list" onBack={onBack} title={title} subtitle={definition.recordLabel} status={<StatusPill definition={definition} status={record.status} />}
    actions={<>
      {onEdit && <button type="button" className={secondaryButtonClass} onClick={onEdit}><Pencil size={16} />Edit</button>}
      {onDelete && <button type="button" className={dangerButtonClass} onClick={onDelete}><Trash2 size={16} />Delete</button>}
    </>}>
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="grid content-start gap-5 lg:col-span-2">
        <ViewCard title="Details"><DetailGrid columns={2} items={[...main, ...others].map(item)} /></ViewCard>
        {notes.map((field) => <ViewCard key={field.key} title={field.label}>{record[field.key] ? <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{String(record[field.key])}</p> : <p className="text-sm text-slate-400">Nothing written yet.</p>}</ViewCard>)}
      </div>
      <div className="grid content-start gap-5">
        {links.length > 0 && <ViewCard title="Linked to"><DetailGrid columns={1} items={links.map(item)} /></ViewCard>}
        {info.length > 0 && <ViewCard title="Record"><DetailGrid columns={1} items={info} /></ViewCard>}
      </div>
    </div>
  </DetailPage>;
}

function SuggestInput({ value, options, onChange, required, autoFocus, maxLength }: { value: string; options: string[]; onChange: (value: string) => void; required?: boolean; autoFocus?: boolean; maxLength?: number }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const term = value.trim().toLowerCase();
  const matches = typed && term ? options.filter((option) => option.toLowerCase().includes(term)) : options;
  return <span className="relative block">
    <input autoFocus={autoFocus} required={required} maxLength={maxLength} value={value} placeholder="Pick from the list or type a name"
      onFocus={() => { setTyped(false); setOpen(true); }} onBlur={() => setOpen(false)}
      onChange={(event) => { onChange(event.target.value); setTyped(true); setOpen(true); }}
      onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
      className={`${inputClass} pr-10`} />
    <button type="button" tabIndex={-1} aria-label="Show list" onMouseDown={(event) => { event.preventDefault(); setTyped(false); setOpen((current) => !current); }} className="absolute inset-y-0 right-0 grid w-10 place-items-center text-slate-500"><ChevronDown size={18} /></button>
    {open && <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 text-sm font-normal shadow-lg">
      {matches.length === 0 ? <li className="px-3 py-2 text-sm text-slate-600">Not in the list. It will be saved as typed.</li>
        : matches.map((option) => <li key={option}><button type="button" onMouseDown={(event) => { event.preventDefault(); onChange(option); setOpen(false); }} className={`block min-h-10 w-full px-3 py-2 text-left hover:bg-blue-50 ${option === value ? "font-semibold text-blue-700" : "text-slate-700"}`}>{option}</button></li>)}
    </ul>}
  </span>;
}
