import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, MapPin, Plus, Search } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { OrderStatus, WorkOrder } from "./types";

export const panelClass = "overflow-hidden rounded-md border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.03]";
export const primaryButtonClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded bg-[#176fc7] px-4 text-sm font-bold text-white transition hover:bg-[#125ba4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500";
export const secondaryButtonClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50";
const tableHeadClass = "bg-slate-50 px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-slate-500";
const tableCellClass = "border-t border-slate-100 px-3 py-2 text-sm text-slate-600";

export function statusClass(status: string) {
  if (["Ready", "Complete", "Completed", "On Track", "Available", "Confirmed", "Allocated", "Accepted", "On site", "Operating", "Active"].includes(status)) return "bg-emerald-50 text-emerald-700 ring-emerald-600/15";
  if (["Blocked", "Open", "Delayed", "Rejected", "Not Started", "Service due"].includes(status)) return "bg-rose-50 text-rose-700 ring-rose-600/15";
  if (["In progress", "In Progress", "Pending", "At risk", "Response due", "Review"].includes(status)) return "bg-amber-50 text-amber-700 ring-amber-600/15";
  return "bg-slate-100 text-slate-600 ring-slate-500/10";
}

export function Panel({ title, icon: Icon, action, onAction, primaryAction = false, children }: { title: string; icon: LucideIcon; action?: string; onAction?: () => void; primaryAction?: boolean; children: ReactNode }) {
  return <section className={panelClass}><div className="flex min-h-10 items-center justify-between gap-2 bg-gradient-to-r from-[#193d68] to-[#15365e] px-4 py-2 text-white"><h2 className="flex min-w-0 items-center gap-2 font-display text-sm font-extrabold"><Icon size={17} className="shrink-0" /><span className="truncate">{title}</span></h2>{action && <button onClick={onAction} className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-1.5 text-xs font-bold ${primaryAction ? "bg-blue-500 text-white" : "text-blue-100 hover:bg-white/10"}`}>{primaryAction && <Plus size={13} />}{action}{!primaryAction && <ArrowUpRight size={13} />}</button>}</div>{children}</section>;
}

export const PAGE_SIZE = 15;

export function usePage<T>(items: T[], resetKey?: unknown) {
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [resetKey]);
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  return { page: current, pages, setPage, total: items.length, rows: items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE) };
}

function pageNumbers(page: number, pages: number): Array<number | "…"> {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index + 1);
  const middle = [page - 1, page, page + 1].filter((item) => item > 1 && item < pages);
  return [1, ...(middle[0] > 2 ? ["…" as const] : []), ...middle, ...(middle[middle.length - 1] < pages - 1 ? ["…" as const] : []), pages];
}

export function Pagination({ page, pages, total, setPage }: { page: number; pages: number; total: number; setPage: (page: number) => void }) {
  if (pages <= 1) return null;
  const buttonClass = "inline-grid h-8 min-w-8 place-items-center rounded px-2 text-xs font-bold disabled:opacity-40";
  return <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5">
    <small className="text-xs text-slate-500">Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}</small>
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)} className={`${buttonClass} text-slate-600 hover:bg-slate-100`}><ChevronLeft size={15} /></button>
      {pageNumbers(page, pages).map((item, index) => item === "…"
        ? <span key={`gap-${index}`} className="px-1 text-xs text-slate-400">…</span>
        : <button type="button" key={item} aria-current={item === page ? "page" : undefined} onClick={() => setPage(item)} className={`${buttonClass} ${item === page ? "bg-[#176fc7] text-white" : "text-slate-600 hover:bg-slate-100"}`}>{item}</button>)}
      <button type="button" aria-label="Next page" disabled={page === pages} onClick={() => setPage(page + 1)} className={`${buttonClass} text-slate-600 hover:bg-slate-100`}><ChevronRight size={15} /></button>
    </div>
  </nav>;
}

export function DataTable({ columns, rows: allRows, empty = "No records found." }: { columns: string[]; rows: string[][]; empty?: string }) {
  const { rows, ...paging } = usePage(allRows);
  return <><div className="overflow-x-auto"><table className="w-full min-w-[600px] border-collapse text-left"><thead><tr>{columns.map((column) => <th className={tableHeadClass} key={column}>{column}</th>)}</tr></thead><tbody>{rows.map((row) => <tr className="hover:bg-slate-50" key={row[0]}>{row.map((cell, index) => <td className={tableCellClass} key={`${row[0]}-${index}`}>{index === row.length - 1 && ["Active", "active", "On Track", "In progress", "In Progress", "Pending", "Ready", "Complete", "Completed", "Blocked", "Open", "On hold", "Delayed", "Available", "Allocated", "Confirmed", "Accepted", "Rejected", "Not Started", "Upcoming", "Response due", "Answered", "Review", "Service due"].includes(cell) ? <Pill>{cell}</Pill> : cell}</td>)}</tr>)}</tbody></table>{rows.length === 0 && <p className="p-8 text-center text-xs text-slate-500">{empty}</p>}</div><Pagination {...paging} /></>;
}

export function WorkOrderTable({ orders: allOrders, onStatus, onQuantity, onCommand }: { orders: WorkOrder[]; onStatus: (code: string, status: OrderStatus) => void; onQuantity?: (code: string, quantity: number) => void; onCommand?: (code: string, command: "release" | "start" | "hold" | "complete" | "close" | "reopen") => void }) {
  const { rows: orders, ...paging } = usePage(allOrders);
  return <><div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left"><thead><tr>{["Work order", "Location", "Crew", "Planned qty", "Actual qty", "Status", "Actions"].map((heading) => <th className={tableHeadClass} key={heading}>{heading}</th>)}</tr></thead><tbody>{orders.map((order) => <tr key={order.code} className="hover:bg-slate-50"><td className={`${tableCellClass} min-w-56`}><strong className="block text-[10px] text-blue-700">{order.code}</strong><span className="mt-0.5 block text-[11px] text-slate-700">{order.activity}</span></td><td className={tableCellClass}><span className="inline-flex items-center gap-1"><MapPin size={12} className="text-slate-400" />{order.location}</span></td><td className={tableCellClass}>{order.crew}</td><td className={tableCellClass}>{order.planned}</td><td className={tableCellClass}><button type="button" onClick={() => { const value = window.prompt(`Actual quantity for ${order.code}`, order.actual.replace(/[^0-9.-]/g, "")); if (value !== null && value.trim() !== "" && Number.isFinite(Number(value))) onQuantity?.(order.code, Number(value)); }} className="font-bold text-blue-700 underline decoration-blue-200 underline-offset-2">{order.actual}</button></td><td className={tableCellClass}><select value={order.status} onChange={(event) => onStatus(order.code, event.target.value as OrderStatus)} aria-label={`Status for ${order.code}`} className={`rounded px-2 py-1 text-[10px] font-bold ring-1 ring-inset ${statusClass(order.status)}`}><option>Ready</option><option>In progress</option><option>Blocked</option><option>Complete</option></select></td><td className={tableCellClass}><div className="flex flex-wrap gap-1"><button type="button" onClick={() => onCommand?.(order.code, "start")} className="rounded border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-700">Start</button><button type="button" onClick={() => onCommand?.(order.code, "hold")} className="rounded border border-slate-200 px-2 py-1 text-[10px] font-bold text-amber-700">Hold</button><button type="button" onClick={() => onCommand?.(order.code, "complete")} className="rounded border border-slate-200 px-2 py-1 text-[10px] font-bold text-emerald-700">Complete</button></div></td></tr>)}</tbody></table>{orders.length === 0 && <p className="p-8 text-center text-xs text-slate-500">No work orders match this view.</p>}</div><Pagination {...paging} /></>;
}

export function MetricCard({ label, value, detail, icon: Icon, color, trend }: { label: string; value: string; detail: string; icon: LucideIcon; color: string; trend: string }) {
  const colorClass = color === "red" ? "bg-rose-50 text-rose-600" : color === "green" ? "bg-emerald-50 text-emerald-600" : "bg-blue-50 text-blue-600";
  return <article className="flex min-h-24 items-center gap-2.5 rounded-md border border-slate-200 bg-white px-3 py-3 shadow-sm shadow-slate-900/[0.03]"><span className={`grid size-9 shrink-0 place-items-center rounded ${colorClass}`}><Icon size={19} /></span><div className="min-w-0"><p className="truncate text-[9px] font-bold text-slate-500">{label}</p><strong className={`mt-1 block truncate font-display text-lg font-extrabold ${color === "red" ? "text-rose-600" : "text-[#173b63]"}`}>{value}</strong><p className="mt-1 truncate text-[9px] text-slate-500"><span className={trend.startsWith("+") ? "font-bold text-emerald-600" : trend === "Over" || trend.startsWith("−") ? "font-bold text-rose-600" : "font-bold text-blue-600"}>{trend}</span><span className="ml-1">{detail}</span></p></div></article>;
}

export function MetricCompact({ label, value, icon: Icon }: { label: string; value: string; icon: LucideIcon }) { return <article className="flex items-center gap-3 rounded-md border border-slate-200 bg-white px-3 py-2.5 shadow-sm"><span className="grid size-9 place-items-center rounded bg-blue-50 text-blue-700"><Icon size={18} /></span><span><small className="block text-xs font-semibold text-slate-500">{label}</small><strong className="font-display text-xl font-extrabold text-[#173b63]">{value}</strong></span></article>; }
export function Pill({ children, tone }: { children: ReactNode; tone?: string }) { const toneClass = tone === "red" ? "bg-rose-50 text-rose-700" : tone === "amber" ? "bg-amber-50 text-amber-700" : tone === "blue" ? "bg-blue-50 text-blue-700" : statusClass(String(children)); return <span className={`inline-flex w-max items-center rounded px-2 py-1 text-xs font-bold ring-1 ring-inset ${toneClass}`}>{children}</span>; }
export function TabBar({ tabs, active, onChange }: { tabs: string[]; active: string; onChange: (tab: string) => void }) { return <div className="flex overflow-x-auto border-b border-slate-200 px-2">{tabs.map((tab) => <button key={tab} onClick={() => onChange(tab)} className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-bold ${active === tab ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{tab}</button>)}</div>; }
export function SearchToolbar({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) { return <label className="flex h-9 min-w-[240px] flex-1 items-center gap-2 rounded border border-slate-200 px-3 text-slate-400"><Search size={16} /><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="w-full text-sm text-slate-700 outline-none placeholder:text-slate-400" /></label>; }
export function ContextItem({ label, value }: { label: string; value: string }) { return <div className="min-w-0"><small className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</small><strong className="mt-1 block truncate text-sm text-slate-700">{value}</strong></div>; }
export function CostRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) { return <div className={`flex items-center justify-between gap-2 border-b border-slate-100 py-2 text-[10px] ${strong ? "font-bold text-slate-800" : "text-slate-500"}`}><span>{label}</span><strong className="text-slate-800">{value}</strong></div>; }
export function ModuleFrame({ title, action, onAction, children }: { title: string; description: string; projectLabel: string; action?: string; onAction?: () => void; connected?: boolean; children: ReactNode }) {
  return <div className="space-y-3"><div className="flex items-center justify-between gap-3"><h1 className="font-display text-xl font-extrabold text-[#173b63] sm:text-2xl">{title}</h1>{action && <button className={primaryButtonClass} onClick={onAction}><Plus size={16} />{action}</button>}</div>{children}</div>;
}
