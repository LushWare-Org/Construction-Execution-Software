import { useCallback, useEffect, useState, type FormEvent, type ReactNode, type SetStateAction } from "react";
import { cache } from "../../../lib/cache";
import { ArrowLeft, ArrowUpRight, Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Info, MapPin, Plus, Search, Trash2, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Can, OrderCommand, WorkOrder } from "./types";

const memoryPrefix = "cems.";
export const remember = (key: string, value: string) => sessionStorage.setItem(memoryPrefix + key, value);
export const recall = (key: string) => sessionStorage.getItem(memoryPrefix + key);
export function takeRemembered(key: string) {
  const value = recall(key);
  sessionStorage.removeItem(memoryPrefix + key);
  return value;
}
export function forgetRemembered() {
  for (const key of Object.keys(sessionStorage)) if (key.startsWith(memoryPrefix)) sessionStorage.removeItem(key);
}
export function useRemembered<T extends string = string>(key: string, initial: NoInfer<T>) {
  const [value, setValue] = useState<T>(() => (recall(key) as T | null) ?? initial);
  const update = useCallback((next: T) => { remember(key, next); setValue(next); }, [key]);
  return [value, update] as const;
}

export const panelClass = "overflow-hidden rounded-md border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.03]";
export const primaryButtonClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded bg-[#176fc7] px-4 text-sm font-bold text-white transition hover:bg-[#125ba4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryButtonClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
export const dangerButtonClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50";
export const linkButtonClass = "text-xs font-bold text-blue-700 hover:text-blue-900 disabled:opacity-40";
export const inputClass = "w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-800 disabled:bg-slate-50 disabled:text-slate-500";
export const labelClass = "grid gap-1 text-xs font-semibold text-slate-700";
export const thClass = "whitespace-nowrap bg-slate-50 px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-slate-500";
export const tdClass = "px-3 py-2 text-sm text-slate-700";
const tableHeadClass = "bg-slate-50 px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-slate-500";
const tableCellClass = "border-t border-slate-100 px-3 py-2 text-sm text-slate-600";

const moneyFormatter = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numberFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
export const money = (value: unknown) => moneyFormatter.format(Number(value ?? 0) || 0);
export const num = (value: unknown) => numberFormatter.format(Number(value ?? 0) || 0);
export const pct = (value: number | null | undefined) => value === null || value === undefined || !Number.isFinite(value) ? "—" : `${Math.round(value * 100)}%`;
export const day = (value: unknown) => {
  if (!value) return "—";
  const text = String(value).slice(0, 10);
  const date = new Date(`${text}T00:00:00`);
  return Number.isNaN(date.getTime()) ? text : date.toLocaleDateString();
};
export const today = () => new Date().toISOString().slice(0, 10);
export const text = (value: unknown, fallback = "—") => value === null || value === undefined || value === "" ? fallback : String(value);

const greenStatuses = ["Ready", "Complete", "Completed", "On Track", "Available", "Confirmed", "Allocated", "Accepted", "On site", "Operating", "Active", "Approved", "Posted", "Delivered", "Passed", "Closed", "Converted", "Resolved", "Answered"];
const redStatuses = ["Blocked", "Open", "Delayed", "Rejected", "Not Started", "Service due", "Failed", "Cancelled", "Under repair"];
const amberStatuses = ["In progress", "In Progress", "Pending", "At risk", "Response due", "Review", "Submitted", "Requested", "Ordered", "In transit", "Re-inspection", "Idle"];

export function statusClass(status: string) {
  if (greenStatuses.includes(status)) return "bg-emerald-50 text-emerald-700 ring-emerald-600/15";
  if (redStatuses.includes(status)) return "bg-rose-50 text-rose-700 ring-rose-600/15";
  if (amberStatuses.includes(status)) return "bg-amber-50 text-amber-700 ring-amber-600/15";
  return "bg-slate-100 text-slate-600 ring-slate-500/10";
}

export function Panel({ title, icon: Icon, action, onAction, primaryAction = false, children }: { title: string; icon: LucideIcon; action?: string; onAction?: () => void; primaryAction?: boolean; children: ReactNode }) {
  return <section className={panelClass}><div className="flex min-h-10 items-center justify-between gap-2 bg-gradient-to-r from-[#193d68] to-[#15365e] px-4 py-2 text-white"><h2 className="flex min-w-0 items-center gap-2 font-display text-sm font-extrabold"><Icon size={17} className="shrink-0" /><span className="truncate">{title}</span></h2>{action && <button type="button" onClick={onAction} className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-1.5 text-xs font-bold ${primaryAction ? "bg-blue-500 text-white" : "text-blue-100 hover:bg-white/10"}`}>{primaryAction && <Plus size={13} />}{action}{!primaryAction && <ArrowUpRight size={13} />}</button>}</div>{children}</section>;
}

export const PAGE_SIZES = [10, 15, 25, 50, 100];
const DEFAULT_PAGE_SIZE = 15;

export function usePage<T>(items: T[], resetKey?: unknown) {
  const [page, setPage] = useState(1);
  const [savedSize, saveSize] = useRemembered("pageSize", String(DEFAULT_PAGE_SIZE));
  const pageSize = PAGE_SIZES.includes(Number(savedSize)) ? Number(savedSize) : DEFAULT_PAGE_SIZE;
  useEffect(() => { setPage(1); }, [resetKey]);
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pages);
  const setPageSize = (size: number) => { saveSize(String(size)); setPage(1); };
  return { page: current, pages, setPage, pageSize, setPageSize, total: items.length, rows: items.slice((current - 1) * pageSize, current * pageSize) };
}

function pageNumbers(page: number, pages: number): Array<number | "…"> {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index + 1);
  const middle = [page - 1, page, page + 1].filter((item) => item > 1 && item < pages);
  return [1, ...(middle[0] > 2 ? ["…" as const] : []), ...middle, ...(middle[middle.length - 1] < pages - 1 ? ["…" as const] : []), pages];
}

export function Pagination({ page, pages, total, setPage, pageSize, setPageSize }: { page: number; pages: number; total: number; setPage: (page: number) => void; pageSize: number; setPageSize: (size: number) => void }) {
  const [jump, setJump] = useState("");
  if (total === 0) return null;
  const buttonClass = "inline-grid h-8 min-w-8 place-items-center rounded px-2 text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent";
  const go = (target: number) => setPage(Math.min(pages, Math.max(1, target)));
  function submitJump(event: FormEvent) {
    event.preventDefault();
    const target = Number(jump);
    if (Number.isInteger(target) && target >= 1) go(target);
    setJump("");
  }
  return <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-100 px-4 py-2.5">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
      <span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}</span>
      <label className="inline-flex items-center gap-1.5">Rows per page
        <select value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))} className="h-8 rounded border border-slate-300 bg-white px-1.5 text-xs font-semibold text-slate-700">
          {PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
    </div>
    <div className="flex flex-wrap items-center gap-1">
      <button type="button" aria-label="First page" title="First page" disabled={page === 1} onClick={() => go(1)} className={buttonClass}><ChevronsLeft size={15} /></button>
      <button type="button" aria-label="Previous page" title="Previous page" disabled={page === 1} onClick={() => go(page - 1)} className={buttonClass}><ChevronLeft size={15} /></button>
      {pageNumbers(page, pages).map((item, index) => item === "…"
        ? <span key={`gap-${index}`} className="px-1 text-xs text-slate-400">…</span>
        : <button type="button" key={item} aria-current={item === page ? "page" : undefined} onClick={() => go(item)} className={`${buttonClass} ${item === page ? "!bg-[#176fc7] !text-white" : ""}`}>{item}</button>)}
      <button type="button" aria-label="Next page" title="Next page" disabled={page === pages} onClick={() => go(page + 1)} className={buttonClass}><ChevronRight size={15} /></button>
      <button type="button" aria-label="Last page" title="Last page" disabled={page === pages} onClick={() => go(pages)} className={buttonClass}><ChevronsRight size={15} /></button>
      {pages > 7 && <form onSubmit={submitJump} className="ml-2 inline-flex items-center gap-1.5 text-xs text-slate-500">
        <label className="inline-flex items-center gap-1.5">Go to
          <input type="number" min={1} max={pages} value={jump} onChange={(event) => setJump(event.target.value)} placeholder={String(page)} aria-label={`Go to page, 1 to ${pages}`} className="h-8 w-14 rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-700" />
        </label>
        <button type="submit" className="h-8 rounded border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Go</button>
      </form>}
    </div>
  </nav>;
}

export function DataTable({ columns, rows: allRows, empty = "No records found.", onRowClick }: { columns: string[]; rows: string[][]; empty?: string; onRowClick?: (index: number) => void }) {
  const { rows, ...paging } = usePage(allRows);
  return <><div className="overflow-x-auto"><table className="w-full min-w-[600px] border-collapse text-left"><thead><tr>{columns.map((column) => <th className={tableHeadClass} key={column}>{column}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr className={`hover:bg-slate-50 ${onRowClick ? "cursor-pointer" : ""}`} key={`${row[0]}-${rowIndex}`} onClick={onRowClick ? () => onRowClick(allRows.indexOf(row)) : undefined}>{row.map((cell, index) => <td className={tableCellClass} key={`${row[0]}-${index}`}>{index === row.length - 1 && statusClass(cell) !== statusClass("") ? <Pill>{cell}</Pill> : cell}</td>)}</tr>)}</tbody></table>{rows.length === 0 && <p className="p-8 text-center text-xs text-slate-500">{empty}</p>}</div><Pagination {...paging} /></>;
}

export function ProgressBar({ value, planned }: { value: number; planned?: number }) {
  const width = Math.max(0, Math.min(100, Math.round(value * 100)));
  const behind = planned !== undefined && value + 0.05 < planned;
  return <div className="flex min-w-28 items-center gap-2"><div className="relative h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
    <span className={`absolute inset-y-0 left-0 ${behind ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${width}%` }} />
    {planned !== undefined && <span className="absolute inset-y-0 w-0.5 bg-slate-700" style={{ left: `${Math.min(100, Math.round(planned * 100))}%` }} title={`Planned ${Math.round(planned * 100)}%`} />}
  </div><span className="w-9 text-right text-[11px] font-bold text-slate-600">{width}%</span></div>;
}

const orderActions: Record<WorkOrder["status"], Array<{ command: OrderCommand; label: string; tone: string; permission: string }>> = {
  Ready: [{ command: "start", label: "Start", tone: "text-blue-700", permission: "work_orders.edit" }, { command: "hold", label: "Hold", tone: "text-amber-700", permission: "work_orders.edit" }],
  "In progress": [{ command: "complete", label: "Complete", tone: "text-emerald-700", permission: "work_orders.edit" }, { command: "hold", label: "Hold", tone: "text-amber-700", permission: "work_orders.edit" }],
  Blocked: [{ command: "start", label: "Resume", tone: "text-blue-700", permission: "work_orders.edit" }, { command: "release", label: "Back to ready", tone: "text-slate-700", permission: "work_orders.edit" }],
  Complete: [{ command: "reopen", label: "Reopen", tone: "text-slate-700", permission: "work_orders.approve" }]
};

export function WorkOrderTable({ orders: allOrders, can, onCommand, onEdit, compact = false, extra }: { orders: WorkOrder[]; can: Can; onCommand?: (code: string, command: OrderCommand) => void; onEdit?: (order: WorkOrder) => void; compact?: boolean; extra?: (order: WorkOrder) => ReactNode }) {
  const { rows: orders, ...paging } = usePage(allOrders);
  return <><div className="overflow-x-auto"><table className="w-full min-w-[820px] border-collapse text-left"><thead><tr>{["Work order", "Location", "Crew", "Progress (from approved daily logs)", "Status", ...(compact ? [] : ["Actions"])].map((heading) => <th className={tableHeadClass} key={heading}>{heading}</th>)}</tr></thead><tbody>{orders.map((order) => {
    const planned = order.plannedQuantity ?? null;
    const actual = order.actualQuantity ?? 0;
    return <tr key={order.code} className="hover:bg-slate-50">
      <td className={`${tableCellClass} min-w-56`}><strong className="block text-[10px] text-blue-700">{order.code}</strong><span className="mt-0.5 block text-[11px] text-slate-700">{order.activity}</span>{extra?.(order)}</td>
      <td className={tableCellClass}><span className="inline-flex items-center gap-1"><MapPin size={12} className="text-slate-400" />{order.location}</span></td>
      <td className={tableCellClass}>{order.crew}</td>
      <td className={tableCellClass}>{planned ? <div className="grid gap-1"><ProgressBar value={order.status === "Complete" ? 1 : actual / planned} /><small className="text-[10px] text-slate-500">{order.actual} of {order.planned}</small></div> : <small className="text-[10px] text-slate-500">{order.actual} done · no planned quantity</small>}</td>
      <td className={tableCellClass}><Pill>{order.status}</Pill></td>
      {!compact && <td className={tableCellClass}><div className="flex flex-wrap gap-1">
        {orderActions[order.status].filter((action) => can(action.permission)).map((action) => <button key={action.command} type="button" onClick={() => onCommand?.(order.code, action.command)} className={`rounded border border-slate-200 px-2 py-1 text-[10px] font-bold ${action.tone} hover:bg-white`}>{action.label}</button>)}
        {onEdit && can("work_orders.edit") && order.status !== "Complete" && <button type="button" onClick={() => onEdit(order)} className="rounded border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-600 hover:bg-white">Edit</button>}
      </div></td>}
    </tr>;
  })}</tbody></table>{orders.length === 0 && <p className="p-8 text-center text-xs text-slate-500">No work orders match this view.</p>}</div><Pagination {...paging} /></>;
}

export function MetricCompact({ label, value, icon: Icon, tone, onClick }: { label: string; value: string; icon: LucideIcon; tone?: "red" | "green" | "amber"; onClick?: () => void }) {
  const toneClass = tone === "red" ? "bg-rose-50 text-rose-700" : tone === "green" ? "bg-emerald-50 text-emerald-700" : tone === "amber" ? "bg-amber-50 text-amber-700" : "bg-blue-50 text-blue-700";
  const className = `flex items-center gap-3 rounded-md border border-slate-200 bg-white px-3 py-2.5 text-left shadow-sm ${onClick ? "transition hover:border-blue-300 hover:shadow" : ""}`;
  const content = <><span className={`grid size-9 shrink-0 place-items-center rounded ${toneClass}`}><Icon size={18} /></span><span className="min-w-0"><small className="block truncate text-xs font-semibold text-slate-500">{label}</small><strong className={`font-display text-xl font-extrabold ${tone === "red" ? "text-rose-700" : "text-[#173b63]"}`}>{value}</strong></span></>;
  return onClick ? <button type="button" onClick={onClick} className={className}>{content}</button> : <article className={className}>{content}</article>;
}

export function Pill({ children, tone }: { children: ReactNode; tone?: string }) { const toneClass = tone === "red" ? "bg-rose-50 text-rose-700" : tone === "amber" ? "bg-amber-50 text-amber-700" : tone === "blue" ? "bg-blue-50 text-blue-700" : tone === "green" ? "bg-emerald-50 text-emerald-700" : statusClass(String(children)); return <span className={`inline-flex w-max items-center whitespace-nowrap rounded px-2 py-1 text-xs font-bold ring-1 ring-inset ${toneClass}`}>{children}</span>; }

export function TabBar({ tabs, active, onChange, counts }: { tabs: string[]; active: string; onChange: (tab: string) => void; counts?: Record<string, number | undefined> }) {
  return <div className="flex overflow-x-auto border-b border-slate-200 px-2">{tabs.map((tab) => <button type="button" key={tab} onClick={() => onChange(tab)} className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-bold ${active === tab ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{tab}{counts?.[tab] ? <span className="rounded-full bg-amber-100 px-1.5 text-[10px] text-amber-800">{counts[tab]}</span> : null}</button>)}</div>;
}

export function SearchToolbar({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) { return <label className="flex h-9 min-w-[240px] flex-1 items-center gap-2 rounded border border-slate-200 px-3 text-slate-400"><Search size={16} /><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="w-full text-sm text-slate-700 outline-none placeholder:text-slate-400" /></label>; }
export function TableToolbar({ search, onSearch, placeholder, filterValue, onFilterChange, filterOptions, filterLabel }: { search: string; onSearch: (value: string) => void; placeholder: string; filterValue?: string; onFilterChange?: (value: string) => void; filterOptions?: Option[]; filterLabel?: string }) {
  return <div className="flex flex-wrap items-center gap-2">
    <SearchToolbar value={search} onChange={onSearch} placeholder={placeholder} />
    {filterOptions && onFilterChange && <Select value={filterValue ?? ""} onChange={onFilterChange} options={filterOptions} placeholder={filterLabel ?? "All"} className="h-9 min-w-36 rounded border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-600" />}
  </div>;
}
export function ContextItem({ label, value }: { label: string; value: string }) { return <div className="min-w-0"><small className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</small><strong className="mt-1 block truncate text-sm text-slate-700">{value}</strong></div>; }
export function CostRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) { return <div className={`flex items-center justify-between gap-2 border-b border-slate-100 py-2 text-[10px] ${strong ? "font-bold text-slate-800" : "text-slate-500"}`}><span>{label}</span><strong className="text-slate-800">{value}</strong></div>; }

export function ModuleFrame({ title, description, action, onAction, children }: { title: string; description?: string; projectLabel: string; action?: string; onAction?: () => void; connected?: boolean; children: ReactNode }) {
  return <div className="space-y-3"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h1 className="font-display text-xl font-extrabold text-[#173b63] sm:text-2xl">{title}</h1>{description && <p className="mt-0.5 max-w-3xl text-xs text-slate-500">{description}</p>}</div>{action && onAction && <button type="button" className={primaryButtonClass} onClick={onAction}><Plus size={16} />{action}</button>}</div>{children}</div>;
}

export function Notice({ error, notice, onClose }: { error?: string | null; notice?: string | null; onClose?: () => void }) {
  if (!error && !notice) return null;
  return <div role={error ? "alert" : "status"} className={`flex items-start justify-between gap-3 rounded border px-3 py-2 text-xs ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}><span className="whitespace-pre-line">{error || notice}</span>{onClose && <button type="button" aria-label="Dismiss" onClick={onClose}><X size={14} /></button>}</div>;
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="flex items-start gap-2 rounded border border-blue-100 bg-blue-50/60 px-3 py-2 text-xs text-blue-900"><Info size={14} className="mt-0.5 shrink-0" /><span>{children}</span></p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="p-8 text-center text-xs text-slate-500">{children}</p>;
}

export function Dialog({ title, eyebrow = "PROJECT OPERATIONS", onClose, onSubmit, submitLabel = "Save", busy = false, wide = false, inline = false, error, children }: { title: string; eyebrow?: string; onClose: () => void; onSubmit: (event: FormEvent) => void; submitLabel?: string; busy?: boolean; wide?: boolean; inline?: boolean; error?: string | null; children: ReactNode }) {
  const actions = <div className="flex justify-end gap-2"><button type="button" className={secondaryButtonClass} onClick={onClose}>Cancel</button><button type="submit" disabled={busy} className={primaryButtonClass}><Check size={14} />{busy ? "Saving…" : submitLabel}</button></div>;
  if (inline) return <form onSubmit={onSubmit} className="grid gap-4 rounded-md border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <button type="button" onClick={onClose} className={`${linkButtonClass} inline-flex items-center gap-1`}><ArrowLeft size={12} />Back</button>
        <h2 className="mt-2 font-display text-xl font-extrabold text-[#173b63]">{title}</h2>
      </div>
      {actions}
    </div>
    {error && <Notice error={error} />}
    {children}
    <div className="border-t border-slate-100 pt-3">{actions}</div>
  </form>;
  return <div className="fixed inset-0 z-30 grid place-items-center overflow-y-auto bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form onSubmit={onSubmit} className={`relative grid w-full gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-2xl ${wide ? "max-w-4xl" : "max-w-lg"}`}>
      <button type="button" aria-label="Close dialog" onClick={onClose} className="absolute right-3 top-3 grid size-8 place-items-center rounded text-slate-500 hover:bg-slate-100"><X size={17} /></button>
      <div><p className="text-[9px] font-bold tracking-widest text-blue-700">{eyebrow}</p><h2 className="mt-1 font-display text-xl font-extrabold text-[#173b63]">{title}</h2></div>
      {error && <Notice error={error} />}
      {children}
      <div className="flex justify-end gap-2"><button type="button" className={secondaryButtonClass} onClick={onClose}>Cancel</button><button type="submit" disabled={busy} className={primaryButtonClass}><Check size={14} />{busy ? "Saving…" : submitLabel}</button></div>
    </form>
  </div>;
}

export interface Option { value: string; label: string }

export function Select({ value, onChange, options, placeholder, required, disabled, className }: { value: string; onChange: (value: string) => void; options: Option[]; placeholder?: string; required?: boolean; disabled?: boolean; className?: string }) {
  return <select required={required} disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)} className={className ?? inputClass}>
    {placeholder !== undefined && <option value="">{placeholder}</option>}
    {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>;
}

export interface GridColumn<T> {
  key: keyof T & string;
  label: string;
  type?: "number" | "text" | "select";
  options?: Option[];
  placeholder?: string;
  width?: string;
  onChange?: (row: T, value: string) => Partial<T>;
}

export function LineGrid<T extends Record<string, unknown>>({ title, rows, columns, blank, onChange, readOnly, empty, footer, actions }: { title: string; rows: T[]; columns: GridColumn<T>[]; blank: () => T; onChange: (rows: T[]) => void; readOnly?: boolean; empty?: string; footer?: ReactNode; actions?: ReactNode }) {
  function update(index: number, column: GridColumn<T>, raw: string) {
    const value = column.type === "number" ? (raw === "" ? 0 : Number(raw)) : raw === "" ? null : raw;
    onChange(rows.map((row, rowIndex) => rowIndex === index ? { ...row, [column.key]: value, ...(column.onChange?.(row, raw) ?? {}) } : row));
  }
  return <section className="rounded-md border border-slate-200">
    <header className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2"><strong className="text-xs font-bold uppercase tracking-wide text-slate-600">{title} <span className="ml-1 font-normal normal-case text-slate-400">({rows.length})</span></strong>{!readOnly && <span className="flex items-center gap-4">{actions}<button type="button" onClick={() => onChange([...rows, blank()])} className="inline-flex items-center gap-1 text-xs font-bold text-blue-700"><Plus size={13} />Add line</button></span>}</header>
    {rows.length === 0 ? <p className="px-3 py-4 text-center text-xs text-slate-400">{empty ?? "No lines yet."}</p> : <div className="overflow-x-auto"><table className="w-full min-w-[640px] border-collapse text-left">
      <thead><tr>{columns.map((column) => <th key={column.key} className="px-2 py-1.5 text-[10px] font-bold uppercase text-slate-500" style={{ width: column.width }}>{column.label}</th>)}{!readOnly && <th className="w-8" />}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index} className="border-t border-slate-100">
        {columns.map((column) => {
          const value = row[column.key];
          if (readOnly) {
            const shown = column.type === "select" ? column.options?.find((option) => option.value === value)?.label : value;
            return <td key={column.key} className="px-2 py-1.5 text-xs text-slate-700">{text(shown)}</td>;
          }
          return <td key={column.key} className="px-1 py-1">{column.type === "select"
            ? <Select value={String(value ?? "")} onChange={(next) => update(index, column, next)} options={column.options ?? []} placeholder={column.placeholder ?? "Select…"} className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs" />
            : <input type={column.type === "number" ? "number" : "text"} min={column.type === "number" ? 0 : undefined} step="any" value={value === null || value === undefined ? "" : String(value)} placeholder={column.placeholder} onChange={(event) => update(index, column, event.target.value)} className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs" />}</td>;
        })}
        {!readOnly && <td className="px-1"><button type="button" aria-label="Remove line" onClick={() => onChange(rows.filter((_, rowIndex) => rowIndex !== index))} className="grid size-7 place-items-center rounded text-red-600 hover:bg-red-50"><Trash2 size={14} /></button></td>}
      </tr>)}</tbody>
    </table></div>}
    {footer}
  </section>;
}

export function useLoader<T>(load: () => Promise<T>, deps: unknown[], initial: T) {
  const key = `loader:${load.toString()}|${JSON.stringify(deps)}`;
  const [data, setDataState] = useState<T>(() => cache.get<{ value: T }>(key)?.value ?? initial);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => !cache.get(key));
  const run = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try { const value = await load(); cache.set(key, { value }); setDataState(value); setError(null); }
    catch (reason) { setError((reason as Error).message); }
    finally { setLoading(false); }
  }, [key]);
  useEffect(() => {
    const hit = cache.get<{ value: T }>(key);
    if (!hit) { setDataState(initial); void run(); return; }
    setDataState(hit.value);
    setLoading(false);
    if (!cache.isFresh(key)) void run(true);
  }, [run]);
  const setData = useCallback((next: SetStateAction<T>) => setDataState((current) => {
    const value = typeof next === "function" ? (next as (previous: T) => T)(current) : next;
    cache.set(key, { value });
    return value;
  }), [key]);
  const reload = useCallback(() => run(), [run]);
  return { data, setData, error, setError, loading, reload };
}

export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function run<T>(action: () => Promise<T>, success?: string): Promise<T | undefined> {
    setBusy(true); setError(null);
    try { const result = await action(); setNotice(success ?? null); return result; }
    catch (reason) { setNotice(null); setError((reason as Error).message); return undefined; }
    finally { setBusy(false); }
  }
  return { error, notice, busy, run, setError, setNotice, clear: () => { setError(null); setNotice(null); } };
}

export function downloadCsv(filename: string, header: string[], rows: unknown[][]) {
  const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const blob = new Blob([[header, ...rows].map((row) => row.map(escape).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename; link.click();
  URL.revokeObjectURL(url);
}
