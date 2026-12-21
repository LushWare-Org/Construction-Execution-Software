import { ArrowRight, Sparkles, X } from "lucide-react";
import { remember } from "./components";
import { roleTours } from "./helpContent";
import type { ModulePageProps, ModuleName } from "./types";

export function roleKeyOf(access: ModulePageProps["access"], can: ModulePageProps["can"]) {
  if (access?.role_key && roleTours[access.role_key]) return access.role_key;
  if (can("company_resources.create")) return "company_admin";
  if (can("daily_logs.approve")) return "site_engineer";
  if (can("daily_logs.create")) return "foreman";
  return "viewer";
}

export function goTo(onNavigate: (module: ModuleName) => void, module: ModuleName, memory?: Array<[string, string]>) {
  for (const [key, value] of memory ?? []) remember(key, value);
  onNavigate(module);
}

export function RoleTour({ roleKey, roleName, onNavigate, onClose, compact = false }: { roleKey: string; roleName?: string | null; onNavigate: (module: ModuleName) => void; onClose?: () => void; compact?: boolean }) {
  const tour = roleTours[roleKey] ?? roleTours.viewer;
  return <section aria-label="Getting started" className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><Sparkles size={17} className="text-emerald-700" />Getting started{roleName ? ` as ${roleName}` : ""}</h2>
        <p className="text-sm text-slate-700">{tour.intro} Tap a step to go there.</p>
      </div>
      {onClose && <button type="button" onClick={onClose} className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-700 hover:bg-emerald-100"><X size={14} />Hide</button>}
    </div>
    <ol className={`mt-3 grid gap-2 ${compact ? "" : "sm:grid-cols-2 xl:grid-cols-3"}`}>{tour.steps.map((step, index) => <li key={step.text}>
      <button type="button" onClick={() => goTo(onNavigate, step.module, step.memory)} className="flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-left transition hover:border-emerald-400 hover:shadow-sm">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-emerald-700 text-xs font-bold text-white">{index + 1}</span>
        <span className="min-w-0 flex-1 text-sm font-semibold text-slate-900">{step.text}</span>
        <ArrowRight size={15} className="shrink-0 text-emerald-700" />
      </button>
    </li>)}</ol>
  </section>;
}
