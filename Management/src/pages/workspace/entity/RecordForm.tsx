import { useState, type FormEvent } from "react";
import { ChevronDown, Plus } from "lucide-react";
import type { EntityDefinition, EntityKey } from "@cems/entities";
import type { EntityInput, EntityRecord } from "../../../lib/api";
import { primaryButtonClass, secondaryButtonClass } from "../modules/components";
import { isNumeric, recordLabel, type RefRows } from "./format";

const inputClass = "rounded border border-slate-300 bg-white px-3 py-2 text-sm font-normal";

export function RecordForm({ definition, record, refs, suggestions, onCancel, onSave }: {
  definition: EntityDefinition;
  record: EntityRecord | null;
  refs: RefRows;
  suggestions?: Record<string, string[]>;
  onCancel: () => void;
  onSave: (input: EntityInput) => Promise<void>;
}) {
  const fields = [...definition.fields].sort((a, b) => Number(b.key === definition.labelKey) - Number(a.key === definition.labelKey));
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

  const set = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }));

  return <div className="fixed inset-0 z-30 grid place-items-center overflow-y-auto bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
    <form onSubmit={submit} className="grid w-full max-w-2xl gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-2xl">
      <div><p className="text-[9px] font-bold tracking-widest text-blue-700">{definition.title.toUpperCase()}</p><h2 className="mt-1 font-display text-xl font-extrabold text-[#173b63]">{record ? `Edit ${definition.recordLabel}` : `Add ${definition.recordLabel}`}</h2></div>
      {error && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((field, index) => <label key={field.key} className={`grid gap-1 text-xs font-semibold text-slate-700 ${field.type === "longtext" || index === 0 ? "sm:col-span-2" : ""}`}>
          {field.label}{field.required && " *"}
          {field.type === "longtext" ? <textarea rows={2} maxLength={1000} value={values[field.key]} onChange={(event) => set(field.key, event.target.value)} className={inputClass} />
            : field.type === "select" ? <select required={field.required} value={values[field.key]} onChange={(event) => set(field.key, event.target.value)} className={inputClass}><option value="">Select…</option>{field.options?.map((option) => <option key={option} value={option}>{option === "RFI" ? "RFI (Request for Information)" : option}</option>)}</select>
            : field.type === "ref" ? <select required={field.required} value={values[field.key]} onChange={(event) => set(field.key, event.target.value)} className={inputClass}>
              <option value="">{field.required ? "Select…" : "None"}</option>
              {(refs[field.ref as EntityKey] ?? []).map((row) => <option key={row.id} value={row.id}>{recordLabel(field.ref as EntityKey, row)}</option>)}
            </select>
            : suggestions?.[field.key]?.length ? <SuggestInput required={field.required} autoFocus={index === 0} maxLength={field.max ?? 200} value={values[field.key]} options={suggestions[field.key]} onChange={(value) => set(field.key, value)} />
            : <input autoFocus={index === 0} required={field.required} type={isNumeric(field) ? "number" : field.type === "date" ? "date" : "text"} min={isNumeric(field) ? 0 : undefined} max={field.type === "number" ? field.max : undefined}
              step={field.type === "money" ? "0.01" : isNumeric(field) ? "any" : undefined} maxLength={field.type === "text" ? field.max ?? 200 : undefined}
              value={values[field.key]} onChange={(event) => set(field.key, event.target.value)} className={inputClass} />}
        </label>)}
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Status *<select value={status} onChange={(event) => setStatus(event.target.value)} className={inputClass}>{definition.statuses.map((item) => <option key={item.value}>{item.value}</option>)}</select></label>
      </div>
      <div className="flex justify-end gap-2"><button type="button" className={secondaryButtonClass} onClick={onCancel}>Cancel</button><button type="submit" disabled={saving} className={`${primaryButtonClass} disabled:opacity-60`}><Plus size={14} />{saving ? "Saving…" : "Save"}</button></div>
    </form>
  </div>;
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
      className={`${inputClass} w-full pr-8`} />
    <button type="button" tabIndex={-1} aria-label="Show list" onMouseDown={(event) => { event.preventDefault(); setTyped(false); setOpen((current) => !current); }} className="absolute inset-y-0 right-0 grid w-8 place-items-center text-slate-500"><ChevronDown size={15} /></button>
    {open && <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded border border-slate-200 bg-white py-1 text-sm font-normal shadow-lg">
      {matches.length === 0 ? <li className="px-3 py-2 text-xs text-slate-500">Not in the list. It will be saved as typed.</li>
        : matches.map((option) => <li key={option}><button type="button" onMouseDown={(event) => { event.preventDefault(); onChange(option); setOpen(false); }} className={`block w-full px-3 py-1.5 text-left hover:bg-blue-50 ${option === value ? "font-semibold text-blue-700" : "text-slate-700"}`}>{option}</button></li>)}
    </ul>}
  </span>;
}
