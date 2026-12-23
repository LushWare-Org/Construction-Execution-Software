import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type SetStateAction } from "react";
import { cache } from "../../../lib/cache";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowUpRight, Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Download, Eye, Info, MapPin, Pencil, Plus, Search, Trash2, X } from "lucide-react";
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

export const panelClass = "overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.03]";
export const primaryButtonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#173b63] px-4 text-sm font-semibold text-white transition hover:bg-[#0f2a48] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryButtonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
export const dangerButtonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50";
export const linkButtonClass = "text-sm font-semibold text-blue-700 hover:text-blue-900 hover:underline disabled:opacity-40";
export const inputClass = "min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-800 disabled:bg-slate-50 disabled:text-slate-500";
export const labelClass = "grid content-start gap-1.5 text-sm font-semibold text-slate-700";
export const thClass = "whitespace-nowrap bg-slate-50 px-4 py-3 text-left text-xs font-semibold text-slate-600";
export const tdClass = "px-4 py-3 text-sm text-slate-700";
const tableHeadClass = "bg-slate-50 px-4 py-3 text-left text-xs font-semibold text-slate-600";
const tableCellClass = "border-t border-slate-100 px-4 py-3 text-sm text-slate-700";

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

export function Panel({ title, icon: Icon, action, onAction, primaryAction = false, download, downloadLabel = "Download for Excel", className = "", children }: { title: string; icon: LucideIcon; action?: string; onAction?: () => void; primaryAction?: boolean; download?: string; downloadLabel?: string; className?: string; children: ReactNode }) {
  return <section className={`${panelClass} ${className}`}><div className="flex min-h-12 flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-[#193d68] to-[#15365e] px-4 py-2.5 text-white"><h2 className="flex min-w-0 items-center gap-2 font-display text-base font-bold"><Icon size={17} className="shrink-0 text-white/80" /><span className="truncate">{title}</span></h2>{(action || download) && <div className="flex shrink-0 flex-wrap items-center gap-2">{download && <a href={download} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/30 bg-[#2b5d94] px-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#3a6ea8]"><Download size={15} />{downloadLabel}</a>}{action && <button type="button" onClick={onAction} className={primaryAction ? "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3.5 text-sm font-semibold text-[#173b63] transition hover:bg-blue-50" : "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/30 bg-[#2b5d94] px-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#3a6ea8]"}>{primaryAction && <Plus size={16} />}{action}{!primaryAction && <ArrowUpRight size={15} />}</button>}</div>}</div>{children}</section>;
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
  const buttonClass = "inline-grid h-9 min-w-9 place-items-center rounded-lg px-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent";
  const go = (target: number) => setPage(Math.min(pages, Math.max(1, target)));
  function submitJump(event: FormEvent) {
    event.preventDefault();
    const target = Number(jump);
    if (Number.isInteger(target) && target >= 1) go(target);
    setJump("");
  }
  return <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-100 px-5 py-3">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
      <span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}</span>
      <label className="inline-flex items-center gap-1.5">Rows per page
        <select value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))} className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold text-slate-700">
          {PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
    </div>
    <div className="flex flex-wrap items-center gap-1">
      <button type="button" aria-label="First page" title="First page" disabled={page === 1} onClick={() => go(1)} className={buttonClass}><ChevronsLeft size={15} /></button>
      <button type="button" aria-label="Previous page" title="Previous page" disabled={page === 1} onClick={() => go(page - 1)} className={buttonClass}><ChevronLeft size={15} /></button>
      {pageNumbers(page, pages).map((item, index) => item === "…"
        ? <span key={`gap-${index}`} className="px-1 text-sm text-slate-500">…</span>
        : <button type="button" key={item} aria-current={item === page ? "page" : undefined} onClick={() => go(item)} className={`${buttonClass} ${item === page ? "!bg-[#173b63] !text-white" : ""}`}>{item}</button>)}
      <button type="button" aria-label="Next page" title="Next page" disabled={page === pages} onClick={() => go(page + 1)} className={buttonClass}><ChevronRight size={15} /></button>
      <button type="button" aria-label="Last page" title="Last page" disabled={page === pages} onClick={() => go(pages)} className={buttonClass}><ChevronsRight size={15} /></button>
      {pages > 7 && <form onSubmit={submitJump} className="ml-2 inline-flex items-center gap-1.5 text-sm text-slate-600">
        <label className="inline-flex items-center gap-1.5">Go to
          <input type="number" min={1} max={pages} value={jump} onChange={(event) => setJump(event.target.value)} placeholder={String(page)} aria-label={`Go to page, 1 to ${pages}`} className="h-10 w-16 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-700" />
        </label>
        <button type="submit" className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">Go</button>
      </form>}
    </div>
  </nav>;
}

export function DataTable({ columns, rows: allRows, empty = "No records found.", onRowClick }: { columns: string[]; rows: string[][]; empty?: string; onRowClick?: (index: number) => void }) {
  const { rows, ...paging } = usePage(allRows);
  return <><div className="overflow-x-auto"><table className="w-full min-w-[600px] border-collapse text-left"><thead><tr>{columns.map((column) => <th className={tableHeadClass} key={column}>{column}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr className={`hover:bg-slate-50 ${onRowClick ? "cursor-pointer" : ""}`} key={`${row[0]}-${rowIndex}`} onClick={onRowClick ? () => onRowClick(allRows.indexOf(row)) : undefined}>{row.map((cell, index) => <td className={tableCellClass} key={`${row[0]}-${index}`}>{index === row.length - 1 && statusClass(cell) !== statusClass("") ? <Pill>{cell}</Pill> : cell}</td>)}</tr>)}</tbody></table>{rows.length === 0 && <p className="p-10 text-center text-sm text-slate-600">{empty}</p>}</div><Pagination {...paging} /></>;
}

export function ProgressBar({ value, planned }: { value: number; planned?: number }) {
  const width = Math.max(0, Math.min(100, Math.round(value * 100)));
  const behind = planned !== undefined && value + 0.05 < planned;
  return <div className="flex min-w-28 items-center gap-2"><div className="relative h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
    <span className={`absolute inset-y-0 left-0 ${behind ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${width}%` }} />
    {planned !== undefined && <span className="absolute inset-y-0 w-0.5 bg-slate-700" style={{ left: `${Math.min(100, Math.round(planned * 100))}%` }} title={`Planned ${Math.round(planned * 100)}%`} />}
  </div><span className="w-11 text-right text-xs font-semibold text-slate-700">{width}%</span></div>;
}

export const orderActions: Record<WorkOrder["status"], Array<{ command: OrderCommand; label: string; tone: string; permission: string }>> = {
  Ready: [{ command: "start", label: "Start", tone: "text-blue-700", permission: "work_orders.edit" }, { command: "hold", label: "Put on hold", tone: "text-amber-700", permission: "work_orders.edit" }],
  "In progress": [{ command: "complete", label: "Mark complete", tone: "text-emerald-700", permission: "work_orders.edit" }, { command: "hold", label: "Put on hold", tone: "text-amber-700", permission: "work_orders.edit" }],
  Blocked: [{ command: "start", label: "Resume", tone: "text-blue-700", permission: "work_orders.edit" }, { command: "release", label: "Back to ready", tone: "text-slate-700", permission: "work_orders.edit" }],
  Complete: [{ command: "reopen", label: "Reopen", tone: "text-slate-700", permission: "work_orders.approve" }]
};

export function WorkOrderTable({ orders: allOrders, can, onCommand, onEdit, onOpen, compact = false, extra }: { orders: WorkOrder[]; can: Can; onCommand?: (code: string, command: OrderCommand) => void; onEdit?: (order: WorkOrder) => void; onOpen?: (order: WorkOrder) => void; compact?: boolean; extra?: (order: WorkOrder) => ReactNode }) {
  const { rows: orders, ...paging } = usePage(allOrders);
  const progress = (order: WorkOrder) => {
    const planned = order.plannedQuantity ?? null;
    return planned ? <div className="grid gap-1"><ProgressBar value={order.status === "Complete" ? 1 : (order.actualQuantity ?? 0) / planned} /><small className="whitespace-nowrap text-xs text-slate-600">{order.actual} of {order.planned} done</small></div> : <small className="text-xs text-slate-600">{order.actual} done · no target quantity</small>;
  };
  const buttons = (order: WorkOrder, full = false) => <>
    {onOpen && <button type="button" title="View" aria-label="View" onClick={() => onOpen(order)} className={iconButtonClass}><Eye size={16} /></button>}
    {onEdit && can("work_orders.edit") && order.status !== "Complete" && <button type="button" title="Edit" aria-label="Edit" onClick={() => onEdit(order)} className={iconButtonClass}><Pencil size={15} /></button>}
    {orderActions[order.status].filter((action) => can(action.permission)).map((action) => <button key={action.command} type="button" onClick={() => onCommand?.(order.code, action.command)} className={`min-h-9 rounded-lg border border-slate-300 px-2.5 text-sm font-semibold ${action.tone} hover:bg-slate-50 ${full ? "flex-1" : ""}`}>{action.label}</button>)}
  </>;
  return <>
    <ul className="divide-y divide-slate-100 md:hidden">{orders.map((order) => <li key={order.code} className="grid gap-3 p-4">
      <button type="button" disabled={!onOpen} onClick={() => onOpen?.(order)} className="flex items-start justify-between gap-3 text-left"><span className="min-w-0"><strong className="block text-xs text-slate-600">{order.code}</strong><span className="block text-base font-semibold text-slate-900">{order.activity}</span></span><Pill>{order.status}</Pill></button>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600"><span className="inline-flex items-center gap-1"><MapPin size={14} />{order.location}</span><span>Crew: {order.crew}</span></p>
      {progress(order)}
      {extra?.(order)}
      {!compact && <div className="flex flex-wrap gap-2">{buttons(order, true)}</div>}
    </li>)}</ul>
    <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[820px] border-collapse text-left"><thead><tr>{["Work order", "Location", "Crew", "Progress", "Status", ...(compact ? [] : ["Actions"])].map((heading, index) => <th className={`${tableHeadClass} ${heading === "Actions" ? "text-right" : ""}`} key={index}>{heading}</th>)}</tr></thead><tbody>{orders.map((order) => <tr key={order.code} onClick={onOpen ? () => onOpen(order) : undefined} className={`hover:bg-slate-50 ${onOpen ? "cursor-pointer" : ""}`}>
      <td className={`${tableCellClass} min-w-56`}><strong className="block text-xs text-slate-600">{order.code}</strong><span className="mt-0.5 block text-sm font-semibold text-slate-900">{order.activity}</span><div onClick={(event) => event.stopPropagation()}>{extra?.(order)}</div></td>
      <td className={`${tableCellClass} whitespace-nowrap`}><span className="inline-flex items-center gap-1"><MapPin size={14} className="text-slate-500" />{order.location}</span></td>
      <td className={`${tableCellClass} whitespace-nowrap`}>{order.crew}</td>
      <td className={tableCellClass}>{progress(order)}</td>
      <td className={tableCellClass}><Pill>{order.status}</Pill></td>
      {!compact && <td className={tableCellClass} onClick={(event) => event.stopPropagation()}><div className="flex justify-end gap-1.5 whitespace-nowrap">{buttons(order)}</div></td>}
    </tr>)}</tbody></table></div>
    {orders.length === 0 && <p className="p-10 text-center text-sm text-slate-600">No work orders match this view.</p>}
    <Pagination {...paging} />
  </>;
}

export function MetricCompact({ label, value, icon: Icon, tone, onClick }: { label: string; value: string; icon: LucideIcon; tone?: "red" | "green" | "amber"; onClick?: () => void }) {
  const toneClass = tone === "red" ? "bg-rose-50 text-rose-700" : tone === "green" ? "bg-emerald-50 text-emerald-700" : tone === "amber" ? "bg-amber-50 text-amber-700" : "bg-blue-50 text-blue-700";
  const className = `flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-sm ${onClick ? "transition hover:border-blue-300 hover:shadow" : ""}`;
  const content = <><span className={`grid size-9 shrink-0 place-items-center rounded-lg ${toneClass}`}><Icon size={17} /></span><span className="min-w-0"><small className="block text-xs font-medium leading-snug text-slate-600">{label}</small><strong className={`font-display text-xl font-bold ${tone === "red" ? "text-rose-700" : "text-[#173b63]"}`}>{value}</strong></span></>;
  return onClick ? <button type="button" onClick={onClick} className={className}>{content}</button> : <article className={className}>{content}</article>;
}

export function Pill({ children, tone }: { children: ReactNode; tone?: string }) { const toneClass = tone === "red" ? "bg-rose-50 text-rose-700" : tone === "amber" ? "bg-amber-50 text-amber-700" : tone === "blue" ? "bg-blue-50 text-blue-700" : tone === "green" ? "bg-emerald-50 text-emerald-700" : statusClass(String(children)); return <span className={`inline-flex w-max items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${toneClass}`}>{children}</span>; }

export function TabBar({ tabs, active, onChange, counts }: { tabs: string[]; active: string; onChange: (tab: string) => void; counts?: Record<string, number | undefined> }) {
  return <div role="tablist" className="flex overflow-x-auto border-b border-slate-200 px-3">{tabs.map((tab) => <button type="button" role="tab" aria-selected={active === tab} key={tab} onClick={() => onChange(tab)} className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap border-b-[3px] px-3.5 text-sm font-semibold ${active === tab ? "border-[#173b63] text-[#173b63]" : "border-transparent text-slate-600 hover:text-slate-900"}`}>{tab}{counts?.[tab] ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{counts[tab]}</span> : null}</button>)}</div>;
}

export function SearchToolbar({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) { return <label className="flex h-10 min-w-[240px] flex-1 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-slate-500"><Search size={18} /><span className="sr-only">Search</span><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="w-full bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-500" /></label>; }
export function TableToolbar({ search, onSearch, placeholder, filterValue, onFilterChange, filterOptions, filterLabel }: { search: string; onSearch: (value: string) => void; placeholder: string; filterValue?: string; onFilterChange?: (value: string) => void; filterOptions?: Option[]; filterLabel?: string }) {
  return <div className="flex flex-wrap items-center gap-2">
    <SearchToolbar value={search} onChange={onSearch} placeholder={placeholder} />
    {filterOptions && onFilterChange && <Select value={filterValue ?? ""} onChange={onFilterChange} options={filterOptions} placeholder={filterLabel ?? "All"} className="h-10 min-w-40 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700" />}
  </div>;
}
export function ContextItem({ label, value }: { label: string; value: string }) { return <div className="min-w-0"><small className="block text-xs font-medium text-slate-600">{label}</small><strong className="mt-1 block truncate text-sm text-slate-800">{value}</strong></div>; }
export function CostRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) { return <div className={`flex items-center justify-between gap-3 border-b border-slate-100 py-2.5 text-sm ${strong ? "font-bold text-slate-900" : "text-slate-600"}`}><span>{label}</span><strong className="text-slate-900">{value}</strong></div>; }

export function ModuleFrame({ title, description, action, onAction, download, downloadLabel = "Download for Excel", children }: { title: string; description?: string; projectLabel: string; action?: string; onAction?: () => void; download?: string; downloadLabel?: string; connected?: boolean; children: ReactNode }) {
  return <div className="space-y-5"><div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0"><h1 className="font-display text-2xl font-bold text-[#173b63]">{title}</h1>{description && <p className="mt-1 max-w-3xl text-sm text-slate-600">{description}</p>}</div>{((action && onAction) || download) && <div className="flex flex-wrap gap-2">{download && <a href={download} className={secondaryButtonClass}><Download size={16} />{downloadLabel}</a>}{action && onAction && <button type="button" className={primaryButtonClass} onClick={onAction}><Plus size={18} />{action}</button>}</div>}</div>{children}</div>;
}

export function Notice({ error, notice, onClose }: { error?: string | null; notice?: string | null; onClose?: () => void }) {
  if (!error && !notice) return null;
  return <div role={error ? "alert" : "status"} className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}><span className="whitespace-pre-line">{error || notice}</span>{onClose && <button type="button" aria-label="Dismiss" onClick={onClose} className="grid size-8 shrink-0 place-items-center rounded hover:bg-black/5"><X size={16} /></button>}</div>;
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="flex items-start gap-2.5 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3 text-sm text-blue-900"><Info size={18} className="mt-0.5 shrink-0" /><span>{children}</span></p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="p-10 text-center text-sm text-slate-600">{children}</p>;
}

export function Dialog({ title, onClose, onSubmit, submitLabel = "Save", busy = false, wide = false, inline = false, error, children }: { title: string; eyebrow?: string; onClose: () => void; onSubmit: (event: FormEvent) => void; submitLabel?: string; busy?: boolean; wide?: boolean; inline?: boolean; error?: string | null; children: ReactNode }) {
  useEffect(() => { if (inline) window.scrollTo({ top: 0 }); }, [inline]);
  const actions = <div className="flex flex-wrap justify-end gap-2"><button type="button" className={secondaryButtonClass} onClick={onClose}>Cancel</button><button type="submit" disabled={busy} className={primaryButtonClass}><Check size={18} />{busy ? "Saving…" : submitLabel}</button></div>;
  if (inline) return <form onSubmit={onSubmit} className="grid gap-5 rounded-xl border border-slate-200 bg-white px-6 pt-5 shadow-sm">
    <div>
      <button type="button" onClick={onClose} className={`${linkButtonClass} inline-flex min-h-9 items-center gap-1.5`}><ArrowLeft size={16} />Back</button>
      <h2 className="mt-1 font-display text-2xl font-bold text-[#173b63]">{title}</h2>
    </div>
    {error && <Notice error={error} />}
    {children}
    <div className="sticky bottom-0 z-10 -mx-6 rounded-b-xl border-t border-slate-200 bg-white/95 px-6 py-3 backdrop-blur">{actions}</div>
  </form>;
  return <div className="fixed inset-0 z-30 grid place-items-center overflow-y-auto bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    <form role="dialog" aria-modal="true" aria-label={title} onSubmit={onSubmit} className={`relative grid w-full gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-7 ${wide ? "max-w-4xl" : "max-w-lg"}`}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute right-4 top-4 grid size-10 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X size={20} /></button>
      <h2 className="pr-12 font-display text-2xl font-bold text-[#173b63]">{title}</h2>
      {error && <Notice error={error} />}
      {children}
      <div className="border-t border-slate-100 pt-4">{actions}</div>
    </form>
  </div>;
}

export function FilterChips({ options, value, onChange, label = "Show" }: { options: Array<{ value: string; label: string; count?: number }>; value: string; onChange: (value: string) => void; label?: string }) {
  return <div role="group" aria-label={label} className="flex flex-wrap gap-2">{options.map((option) => {
    const on = option.value === value;
    return <button key={option.value} type="button" aria-pressed={on} onClick={() => onChange(option.value)} className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition ${on ? "border-[#173b63] bg-[#173b63] text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>{option.label}{option.count !== undefined && <span className={`rounded-full px-2 text-xs ${on ? "bg-white/20" : "bg-slate-100 text-slate-700"}`}>{option.count}</span>}</button>;
  })}</div>;
}

export function MoreOptions({ label = "More options", children, defaultOpen = false }: { label?: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return <div className="grid gap-3">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex min-h-10 w-max items-center gap-1.5 text-sm font-semibold text-blue-700 hover:underline">{open ? <ChevronLeft size={16} className="rotate-90" /> : <ChevronRight size={16} />}{open ? `Hide ${label.toLowerCase()}` : label}</button>
    {open && <div className="grid gap-4 rounded-xl bg-slate-50 p-4">{children}</div>}
  </div>;
}

export function Req() {
  return <span aria-hidden="true" className="ml-0.5 text-rose-600">*</span>;
}

export function FieldGroup({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return <fieldset className="grid gap-4 rounded-xl border border-slate-200 p-4">
    <legend className="px-1.5 text-sm font-bold text-slate-800">{title}</legend>
    {hint && <p className="-mt-2 text-sm text-slate-600">{hint}</p>}
    {children}
  </fieldset>;
}

export interface FormTab { label: string; content: ReactNode; required?: boolean; hint?: string; count?: number; alert?: boolean }

export function FormTabs({ tabs, wide = false, steps = true, active: controlled, onChange }: { tabs: FormTab[]; wide?: boolean; steps?: boolean; active?: string; onChange?: (label: string) => void }) {
  const shown = tabs.filter((tab) => tab.content);
  const [own, setOwn] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const jumped = useRef(false);
  const named = controlled === undefined ? -1 : shown.findIndex((tab) => tab.label === controlled);
  const active = named >= 0 ? named : own;
  const setActive = (index: number) => { setOwn(index); onChange?.(shown[index]?.label ?? ""); };
  const current = Math.min(active, shown.length - 1);
  const panel = (index: number) => box.current?.querySelector<HTMLElement>(`[data-tab="${index}"]`);
  const go = (index: number) => { setActive(index); box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); };
  function next() {
    const invalid = Array.from(panel(current)?.querySelectorAll<HTMLInputElement>("input, select, textarea") ?? []).find((field) => !field.checkValidity());
    if (invalid) { invalid.reportValidity(); return; }
    go(current + 1);
  }
  function onInvalid(event: FormEvent<HTMLDivElement>) {
    if (jumped.current) return;
    const index = Number((event.target as HTMLElement).closest<HTMLElement>("[data-tab]")?.dataset.tab ?? current);
    if (index === current) return;
    jumped.current = true;
    setActive(index);
    const field = event.target as HTMLInputElement;
    requestAnimationFrame(() => { field.reportValidity(); jumped.current = false; });
  }
  return <div ref={box} className={`grid scroll-mt-4 gap-4 ${wide ? "" : "max-w-4xl"}`} onInvalidCapture={onInvalid}>
    <div role="tablist" className="flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_#e2e8f0]">{shown.map((tab, index) => {
      const on = index === current;
      return <button key={tab.label} type="button" role="tab" aria-selected={on} onClick={() => go(index)} className={`inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition ${on ? "border-[#173b63] text-[#173b63]" : "border-transparent text-slate-600 hover:text-slate-900"}`}>
        {steps && <span className={`grid size-5 place-items-center rounded-full text-[11px] font-bold ${on ? "bg-[#173b63] text-white" : "bg-slate-200 text-slate-700"}`}>{index + 1}</span>}
        {tab.label}{tab.required && <Req />}{tab.count !== undefined && <span className={`rounded-full px-1.5 text-xs ${tab.alert && tab.count > 0 ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-600"}`}>{tab.count}</span>}
      </button>;
    })}</div>
    {shown.map((tab, index) => <div key={index} data-tab={index} role="tabpanel" hidden={index !== current} className="grid gap-4">
      {tab.hint && <p className="text-sm text-slate-600">{tab.hint}</p>}
      {tab.content}
    </div>)}
    {steps && shown.length > 1 && <div className="flex items-center justify-between gap-3">
      {current > 0 ? <button type="button" onClick={() => go(current - 1)} className={secondaryButtonClass}><ChevronLeft size={16} />Back</button> : shown.some((tab) => tab.required) ? <span className="text-xs text-slate-500"><Req /> needed to save</span> : <span />}
      {current < shown.length - 1 && <button type="button" onClick={next} className={secondaryButtonClass}>Next: {shown[current + 1].label}<ChevronRight size={16} /></button>}
    </div>}
  </div>;
}

export function HelpTip({ children, label = "What does this mean?" }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  return <span className="inline-flex flex-col align-middle">
    <button type="button" aria-label={label} aria-expanded={open} onClick={(event) => { event.preventDefault(); setOpen(!open); }} className="grid size-6 place-items-center rounded-full border border-slate-300 bg-white text-xs font-bold text-slate-600 hover:border-blue-400 hover:text-blue-700">?</button>
    {open && <span role="note" className="mt-1.5 block max-w-sm rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-sm font-normal text-blue-900">{children}</span>}
  </span>;
}

export function SuccessBanner({ message, actionLabel, onAction, onClose }: { message: string; actionLabel?: string; onAction?: () => void; onClose?: () => void }) {
  return <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4">
    <span className="flex items-center gap-2 text-sm font-semibold text-emerald-900"><Check size={18} className="shrink-0" />{message}</span>
    <span className="flex items-center gap-2">
      {actionLabel && onAction && <button type="button" onClick={onAction} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800">{actionLabel}<ChevronRight size={16} /></button>}
      {onClose && <button type="button" aria-label="Dismiss" onClick={onClose} className="grid size-10 place-items-center rounded-lg text-emerald-900 hover:bg-emerald-100"><X size={18} /></button>}
    </span>
  </div>;
}

export function DetailPage({ backLabel, onBack, title, subtitle, status, actions, children }: { backLabel: string; onBack: () => void; title: ReactNode; subtitle?: ReactNode; status?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <div className="grid gap-5">
    <button type="button" onClick={onBack} className={`${linkButtonClass} inline-flex min-h-10 w-max items-center gap-1.5`}><ArrowLeft size={16} />{backLabel}</button>
    <div className="-mt-3 flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
      <div className="min-w-0">
        {subtitle && <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{subtitle}</p>}
        <h1 className="mt-0.5 font-display text-2xl font-bold text-[#173b63]">{title}</h1>
        {status && <div className="mt-2 flex flex-wrap items-center gap-2">{status}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
    {children}
  </div>;
}

export function StepForm({ steps, step, title, onBack, onCancel, onSubmit, nextLabel, busy = false, error, children }: { steps: string[]; step: number; title: string; onBack: () => void; onCancel: () => void; onSubmit: (event: FormEvent) => void; nextLabel?: string; busy?: boolean; error?: string | null; children: ReactNode }) {
  const last = step === steps.length - 1;
  return <form onSubmit={onSubmit} className="mx-auto grid w-full max-w-3xl gap-5">
    <ol aria-label="Steps" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>{steps.map((name, index) => <li key={name} aria-current={index === step ? "step" : undefined} className="grid gap-2">
      <span className={`h-1.5 rounded-full ${index < step ? "bg-emerald-600" : index === step ? "bg-[#173b63]" : "bg-slate-200"}`} />
      <span className={`text-sm ${index === step ? "font-bold text-slate-900" : index < step ? "font-medium text-slate-700" : "text-slate-600"}`}>{index < step ? "Done: " : `Step ${index + 1}: `}{name}</span>
    </li>)}</ol>
    <section className="grid gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
      <h2 className="font-display text-xl font-bold text-slate-900">{title}</h2>
      {error && <Notice error={error} />}
      {children}
      <div className="flex flex-wrap justify-between gap-3 border-t border-slate-100 pt-5">
        <button type="button" onClick={step === 0 ? onCancel : onBack} className={secondaryButtonClass}>{step === 0 ? "Cancel" : "Back"}</button>
        <button type="submit" disabled={busy} className={primaryButtonClass}>{busy ? "Saving…" : nextLabel ?? (last ? "Save" : `Next: ${steps[step + 1]}`)}{!last && !busy && <ChevronRight size={18} />}</button>
      </div>
    </section>
  </form>;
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
  function cell(row: T, index: number, column: GridColumn<T>) {
    const value = row[column.key];
    if (readOnly) return text(column.type === "select" ? column.options?.find((option) => option.value === value)?.label : value);
    return column.type === "select"
      ? <Select value={String(value ?? "")} onChange={(next) => update(index, column, next)} options={column.options ?? []} placeholder={column.placeholder ?? "Select…"} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal" />
      : <input type={column.type === "number" ? "number" : "text"} inputMode={column.type === "number" ? "decimal" : undefined} min={column.type === "number" ? 0 : undefined} step="any" value={value === null || value === undefined ? "" : String(value)} placeholder={column.placeholder} onChange={(event) => update(index, column, event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal" />;
  }
  const remove = (index: number) => onChange(rows.filter((_, rowIndex) => rowIndex !== index));
  return <section className="rounded-xl border border-slate-200">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3"><strong className="text-sm font-semibold text-slate-800">{title} <span className="ml-1 font-normal text-slate-600">({rows.length})</span></strong>{!readOnly && <span className="flex flex-wrap items-center gap-4">{actions}<button type="button" onClick={() => onChange([...rows, blank()])} className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-blue-700"><Plus size={16} />Add line</button></span>}</header>
    {rows.length === 0 ? <p className="px-4 py-6 text-center text-sm text-slate-600">{empty ?? "No lines yet."}</p> : <>
      <div className="divide-y divide-slate-100 sm:hidden">{rows.map((row, index) => <div key={index} className="grid gap-3 p-4">
        {columns.map((column) => readOnly
          ? <div key={column.key} className="flex justify-between gap-3 text-sm"><span className="text-slate-600">{column.label}</span><strong className="text-right font-semibold text-slate-800">{cell(row, index, column)}</strong></div>
          : <label key={column.key} className={labelClass}>{column.label}{cell(row, index, column)}</label>)}
        {!readOnly && <button type="button" onClick={() => remove(index)} className={`${dangerButtonClass} w-full`}><Trash2 size={16} />Remove this line</button>}
      </div>)}</div>
      <div className="hidden overflow-x-auto sm:block"><table className="w-full min-w-[640px] border-collapse text-left">
        <thead><tr>{columns.map((column) => <th key={column.key} className="px-3 py-2 text-xs font-semibold text-slate-600" style={{ width: column.width }}>{column.label}</th>)}{!readOnly && <th className="w-10" />}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index} className="border-t border-slate-100">
          {columns.map((column) => <td key={column.key} className={readOnly ? "px-3 py-2 text-sm text-slate-700" : "px-1.5 py-1.5"}>{cell(row, index, column)}</td>)}
          {!readOnly && <td className="px-1"><button type="button" aria-label="Remove line" onClick={() => remove(index)} className="grid size-10 place-items-center rounded-lg text-red-600 hover:bg-red-50"><Trash2 size={16} /></button></td>}
        </tr>)}</tbody>
      </table></div>
    </>}
    {footer}
  </section>;
}

export interface Column<T = Record<string, unknown>> { label: string; render: (row: T) => ReactNode; right?: boolean }

export const rowButton = (tone: "blue" | "green" | "red" | "slate" = "blue") => `inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-semibold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
  tone === "green" ? "bg-emerald-700 hover:bg-emerald-800" : tone === "red" ? "bg-red-700 hover:bg-red-800" : tone === "slate" ? "bg-slate-600 hover:bg-slate-700" : "bg-[#173b63] hover:bg-[#0f2a48]"}`;

const blankValue = (value: ReactNode) => value === null || value === undefined || value === "" || value === "—" || value === false;

export function DetailGrid({ items, columns = 3 }: { items: Array<{ label: string; value: ReactNode; wide?: boolean }>; columns?: 1 | 2 | 3 }) {
  const grid = columns === 1 ? "" : columns === 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 xl:grid-cols-3";
  return <dl className={`grid gap-x-8 gap-y-5 ${grid}`}>
    {items.map((item) => <div key={item.label} className={`min-w-0 ${item.wide ? "sm:col-span-full" : ""}`}>
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{item.label}</dt>
      <dd className="mt-1 break-words text-sm font-medium text-slate-900">{blankValue(item.value) ? <span className="font-normal text-slate-400">Not set</span> : item.value}</dd>
    </div>)}
  </dl>;
}

export function ViewCard({ title, icon: Icon, action, className = "", children }: { title: string; icon?: LucideIcon; action?: ReactNode; className?: string; children: ReactNode }) {
  return <section className={`min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}>
    <header className="flex min-h-12 items-center justify-between gap-3 border-b border-slate-100 px-5 py-2.5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800">{Icon && <Icon size={16} className="text-slate-500" />}{title}</h2>
      {action}
    </header>
    <div className="p-5">{children}</div>
  </section>;
}

export function recordInfo(row: object) {
  const value = row as Record<string, unknown>;
  const when = (key: string) => value[key] ? new Date(String(value[key])).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : null;
  return [
    { label: "Added", value: when("created_at") },
    { label: "Added by", value: (value.created_by_name ?? value.requested_by_name ?? null) as ReactNode },
    { label: "Last changed", value: when("updated_at") }
  ].filter((item) => item.value);
}

export function ViewOverlay({ children }: { children: ReactNode }) {
  useEffect(() => { window.scrollTo({ top: 0 }); }, []);
  const host = document.getElementById("workspace-main");
  const body = <div data-row-view className="grid gap-5">{children}</div>;
  return host ? createPortal(body, host) : body;
}

export const iconButtonClass = "grid size-9 shrink-0 place-items-center rounded-lg border border-slate-300 text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700";

export function RowActions({ onView, onEdit, children }: { onView: () => void; onEdit?: () => void; children?: ReactNode }) {
  return <div className="flex flex-wrap justify-end gap-2 md:flex-nowrap md:whitespace-nowrap" onClick={(event) => event.stopPropagation()}>
    <button type="button" className={iconButtonClass} title="View" aria-label="View" onClick={onView}><Eye size={16} /></button>
    {onEdit && <button type="button" className={iconButtonClass} title="Edit" aria-label="Edit" onClick={onEdit}><Pencil size={15} /></button>}
    {children}
  </div>;
}

export function RowsTable<T extends object>({ rows, columns, actions, expand, expandLabel = "Lines", onEdit, canEdit, title, tabs, empty = "Nothing here yet.", footer }: {
  rows: T[];
  columns: Column<T>[];
  actions?: (row: T) => ReactNode;
  expand?: (row: T) => ReactNode;
  expandLabel?: string;
  onEdit?: (row: T) => void;
  canEdit?: (row: T) => boolean;
  title?: (row: T) => ReactNode;
  tabs?: (row: T) => FormTab[];
  empty?: string;
  footer?: ReactNode;
}) {
  const [viewing, setViewing] = useState<string | null>(null);
  const { rows: pageRows, ...paging } = usePage(rows);
  const keyOf = (row: T) => { const id = (row as { id?: unknown }).id; return id === undefined || id === null ? `#${rows.indexOf(row)}` : String(id); };
  const current = viewing === null ? undefined : rows.find((row) => keyOf(row) === viewing);
  const editable = (row: T) => Boolean(onEdit) && (canEdit?.(row) ?? true);
  const edit = (row: T) => { setViewing(null); onEdit?.(row); };
  if (current) {
    const statusColumn = columns.find((column) => column.label === "Status");
    const fields = columns.filter((column, index) => column.label && column !== statusColumn && (title || index > 0));
    const info = recordInfo(current);
    return <ViewOverlay>
      <DetailPage backLabel="Back to list" onBack={() => setViewing(null)} title={title ? title(current) : columns[0]?.render(current)}
        status={statusColumn?.render(current)}
        actions={<div className="flex flex-wrap gap-2" onClickCapture={() => setViewing(null)}>{editable(current) && <button type="button" className={secondaryButtonClass} onClick={() => onEdit?.(current)}><Pencil size={16} />Edit</button>}{actions?.(current)}</div>}>
        <div className="grid gap-5 lg:grid-cols-3">
          <ViewCard title="Details" className={info.length ? "lg:col-span-2" : "lg:col-span-3"}><DetailGrid columns={info.length ? 2 : 3} items={fields.map((column) => ({ label: column.label, value: column.render(current) }))} /></ViewCard>
          {info.length > 0 && <ViewCard title="Record"><DetailGrid columns={1} items={info} /></ViewCard>}
        </div>
        {expand && <ViewCard title={expandLabel}><div className="-m-2 overflow-x-auto">{expand(current)}</div></ViewCard>}
        {tabs?.(current).filter((tab) => tab.content).map((tab) => <ViewCard key={tab.label} title={tab.label}>{tab.content}</ViewCard>)}
      </DetailPage>
    </ViewOverlay>;
  }
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  const view = (row: T) => setViewing(keyOf(row));
  const buttons = (row: T) => <RowActions onView={() => view(row)} onEdit={editable(row) ? () => edit(row) : undefined}>{actions?.(row)}</RowActions>;
  return <>
    <ul className="divide-y divide-slate-100 border-t border-slate-100 md:hidden">{pageRows.map((row) => <li key={keyOf(row)} className="grid gap-3 p-4">
      <button type="button" onClick={() => view(row)} className="grid gap-1.5 text-left">{columns.map((column, place) => place === 0
        ? <div key={column.label} className="text-base font-semibold text-slate-900">{column.render(row)}</div>
        : <div key={column.label} className="flex items-start justify-between gap-4 text-sm"><span className="shrink-0 text-slate-600">{column.label}</span><span className="min-w-0 text-right text-slate-800">{column.render(row)}</span></div>)}</button>
      {buttons(row)}
    </li>)}</ul>
    <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[760px] border-collapse text-left">
      <thead><tr>{columns.map((column) => <th key={column.label} className={`${thClass} ${column.right ? "text-right" : ""}`}>{column.label}</th>)}<th className={`${thClass} text-right`}>Actions</th></tr></thead>
      <tbody>{pageRows.map((row) => <tr key={keyOf(row)} onClick={() => view(row)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
        {columns.map((column) => <td key={column.label} className={`${tdClass} ${column.right ? "text-right tabular-nums" : ""}`}>{column.render(row)}</td>)}
        <td className={tdClass}>{buttons(row)}</td>
      </tr>)}</tbody>
      {footer}
    </table></div>
    <Pagination {...paging} />
  </>;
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
  const blob = new Blob(["﻿", [header, ...rows].map((row) => row.map(escape).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename; link.click();
  URL.revokeObjectURL(url);
}
