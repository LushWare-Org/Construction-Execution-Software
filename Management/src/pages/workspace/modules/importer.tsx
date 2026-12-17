import { useState, type FormEvent, type ReactNode } from "react";
import { CheckCircle2, Download, FileSpreadsheet, XCircle } from "lucide-react";
import { Dialog, Hint, Pill, downloadCsv, inputClass, labelClass, primaryButtonClass, secondaryButtonClass, tdClass, thClass } from "./components";

export interface ImportField { key: string; label: string; required?: boolean; example?: string; help?: string }
export type ImportRow = Record<string, string>;

const squash = (value: string) => value.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]/g, "");

function splitLine(line: string, separator: string) {
  if (separator === "\t") return line.split("\t").map((cell) => cell.trim());
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === "\"" && line[index + 1] === "\"") { cell += "\""; index += 1; }
      else if (char === "\"") quoted = false;
      else cell += char;
    } else if (char === "\"") quoted = true;
    else if (char === separator) { cells.push(cell.trim()); cell = ""; }
    else cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

export function parseSheet(raw: string, fields: ImportField[]): ImportRow[] {
  const lines = raw.replace(/^﻿/, "").split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) return [];
  const separator = lines[0].includes("\t") ? "\t" : lines[0].split(";").length > lines[0].split(",").length ? ";" : ",";
  const first = splitLine(lines[0], separator);
  const byName = new Map(fields.flatMap((field) => [[squash(field.label), field.key], [squash(field.key), field.key]]));
  const headed = first.filter((cell) => byName.has(squash(cell))).length;
  const keys = headed > 0 ? first.map((cell) => byName.get(squash(cell)) ?? "") : fields.map((field) => field.key);
  return lines.slice(headed > 0 ? 1 : 0).map((line) => {
    const cells = splitLine(line, separator);
    const row: ImportRow = {};
    keys.forEach((key, index) => { if (key) row[key] = cells[index] ?? ""; });
    return row;
  }).filter((row) => Object.values(row).some((value) => value !== ""));
}

export function toDate(value: string | undefined): string | null | undefined {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(raw)) {
    const [y, m, d] = raw.slice(0, 10).split("-").map(Number);
    return valid(y, m, d);
  }
  if (/^\d{5}$/.test(raw)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Number(raw) * 86400000);
    return date.toISOString().slice(0, 10);
  }
  const parts = raw.split(/[/.\-\s]+/).map(Number);
  if (parts.length === 3 && parts.every(Number.isFinite)) {
    let [a, b, y] = parts;
    if (y < 100) y += 2000;
    if (b > 12 && a <= 12) [a, b] = [b, a];
    return valid(y, b, a);
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? undefined : `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
}

function valid(y: number, m: number, d: number) {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : undefined;
}

export function toNumber(value: string | undefined): number | null | undefined {
  const raw = (value ?? "").replace(/[,\s]/g, "").replace(/^[^\d\-.]+/, "");
  if (!raw) return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : undefined;
}

export const yes = (value: string | undefined) => /^(y|yes|true|1|x|✓)$/i.test((value ?? "").trim());

export function findBy<T extends Record<string, unknown>>(rows: T[], value: string | undefined, ...keys: string[]) {
  const wanted = (value ?? "").trim().toLowerCase();
  if (!wanted) return undefined;
  return rows.find((row) => keys.some((key) => String(row[key] ?? "").trim().toLowerCase() === wanted))
    ?? rows.find((row) => keys.length > 1 && `${String(row[keys[0]] ?? "")} ${String(row[keys[1]] ?? "")}`.toLowerCase().includes(wanted));
}

type Stage = "paste" | "check" | "done";
interface Result { row: ImportRow; line: number; error?: string }

export function ImportPage({ title, intro, fields, fileName, check, save, onClose, onDone }: {
  title: string;
  intro?: ReactNode;
  fields: ImportField[];
  fileName: string;
  check?: (row: ImportRow) => string | null;
  save: (row: ImportRow) => Promise<unknown>;
  onClose: () => void;
  onDone: (added: number) => void;
}) {
  const [stage, setStage] = useState<Stage>("paste");
  const [raw, setRaw] = useState("");
  const [rows, setRows] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Result[]>([]);

  function problems(row: ImportRow) {
    const missing = fields.filter((field) => field.required && !(row[field.key] ?? "").trim()).map((field) => field.label);
    if (missing.length) return `Missing ${missing.join(", ")}`;
    return check?.(row) ?? undefined;
  }

  function template() {
    downloadCsv(fileName, fields.map((field) => field.label), [fields.map((field) => field.example ?? "")]);
  }

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (!/\.(csv|tsv|txt)$/i.test(file.name)) { setError("Please choose a CSV file. In Excel use File → Save As → CSV, or copy the rows and paste them in the box."); return; }
    setRaw(await file.text());
    setError(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (stage === "paste") {
      const parsed = parseSheet(raw, fields);
      if (parsed.length === 0) { setError("No rows found. Copy the rows from Excel, including the heading row, and paste them in the box."); return; }
      setRows(parsed.map((row, index) => ({ row, line: index + 1, error: problems(row) ?? undefined })));
      setStage("check");
      return;
    }
    const good = rows.filter((item) => !item.error);
    if (good.length === 0) { setError("Every row has a problem. Fix them in Excel and paste again."); return; }
    setBusy(true);
    setDone(0);
    const finished: Result[] = [];
    for (const item of good) {
      try { await save(item.row); finished.push(item); }
      catch (reason) { finished.push({ ...item, error: (reason as Error).message }); }
      setDone((count) => count + 1);
    }
    setBusy(false);
    setResults([...finished, ...rows.filter((item) => item.error)].sort((a, b) => a.line - b.line));
    setStage("done");
  }

  const preview = (list: Result[]) => <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[640px] text-left">
    <thead><tr><th className={thClass}>Row</th>{fields.map((field) => <th key={field.key} className={thClass}>{field.label}</th>)}<th className={thClass}>Result</th></tr></thead>
    <tbody>{list.map((item) => <tr key={item.line} className={`border-t border-slate-100 ${item.error ? "bg-rose-50/50" : ""}`}>
      <td className={`${tdClass} text-slate-500`}>{item.line}</td>
      {fields.map((field) => <td key={field.key} className={tdClass}>{item.row[field.key] || <span className="text-slate-400">—</span>}</td>)}
      <td className={tdClass}>{item.error ? <span className="inline-flex items-start gap-1 text-rose-700"><XCircle size={16} className="mt-0.5 shrink-0" />{item.error}</span> : <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 size={16} />{stage === "done" ? "Added" : "OK"}</span>}</td>
    </tr>)}</tbody>
  </table></div>;

  if (stage === "done") {
    const added = results.filter((item) => !item.error).length;
    const failed = results.length - added;
    return <section className="grid gap-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="font-display text-2xl font-bold text-[#173b63]">{title}</h2>
      <div className={`flex items-center gap-3 rounded-xl border px-5 py-4 text-base font-semibold ${failed ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
        {failed ? <XCircle size={22} /> : <CheckCircle2 size={22} />}
        {added} added.{failed ? ` ${failed} not added — see the reasons below, fix them and import just those rows again.` : ""}
      </div>
      {preview(results)}
      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
        {failed > 0 && <button type="button" className={secondaryButtonClass} onClick={() => { setRaw(""); setStage("paste"); }}>Import more rows</button>}
        <button type="button" className={primaryButtonClass} onClick={() => onDone(added)}>Finish</button>
      </div>
    </section>;
  }

  const good = rows.filter((item) => !item.error).length;
  const label = stage === "paste" ? "Check the rows" : busy ? `Adding ${done} of ${good}…` : `Add ${good} row${good === 1 ? "" : "s"}`;
  return <Dialog inline wide title={title} onClose={stage === "check" && !busy ? () => setStage("paste") : onClose} onSubmit={submit} submitLabel={label} busy={busy} error={error}>
    {stage === "paste" ? <div className="grid gap-5">
      {intro && <p className="text-base text-slate-700">{intro}</p>}
      <ol className="grid gap-4 sm:grid-cols-3">
        <li className="grid content-start gap-2 rounded-xl border border-slate-200 p-4">
          <strong className="text-sm text-slate-900">1. Get the sheet</strong>
          <span className="text-sm text-slate-600">Download a blank sheet with the right headings, or use your own with the same headings.</span>
          <button type="button" onClick={template} className={`${secondaryButtonClass} w-max`}><Download size={16} />Blank sheet</button>
        </li>
        <li className="grid content-start gap-2 rounded-xl border border-slate-200 p-4">
          <strong className="text-sm text-slate-900">2. Fill it in Excel</strong>
          <span className="text-sm text-slate-600">One row per item. Keep the heading row at the top.</span>
        </li>
        <li className="grid content-start gap-2 rounded-xl border border-slate-200 p-4">
          <strong className="text-sm text-slate-900">3. Copy and paste</strong>
          <span className="text-sm text-slate-600">Select the rows in Excel with the headings, copy, and paste below. Nothing is saved until you check and confirm.</span>
        </li>
      </ol>
      <label className={labelClass}>Paste the rows here
        <textarea rows={10} value={raw} onChange={(event) => setRaw(event.target.value)} placeholder={fields.map((field) => field.label).join("\t")} className={`${inputClass} font-mono text-xs`} />
      </label>
      <label className="inline-flex w-max cursor-pointer items-center gap-2 text-sm font-semibold text-blue-700 hover:underline">
        <FileSpreadsheet size={18} />Or choose a CSV file
        <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={(event) => void readFile(event.target.files?.[0])} />
      </label>
      <details className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
        <summary className="cursor-pointer font-semibold text-slate-800">What goes in each column?</summary>
        <ul className="mt-3 grid gap-2">{fields.map((field) => <li key={field.key}><strong>{field.label}</strong>{field.required ? <Pill tone="amber">needed</Pill> : <span className="text-slate-500"> · optional</span>}{field.help ? ` — ${field.help}` : ""}{field.example ? <span className="text-slate-500"> e.g. {field.example}</span> : ""}</li>)}</ul>
      </details>
    </div> : <div className="grid gap-4">
      <Hint>{good} of {rows.length} row{rows.length === 1 ? "" : "s"} look fine.{rows.length - good ? ` ${rows.length - good} have a problem and will be skipped — fix them in Excel and paste them again later.` : ""} Press "Back" to change what you pasted.</Hint>
      {preview(rows)}
    </div>}
  </Dialog>;
}
