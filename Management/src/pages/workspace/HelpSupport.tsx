import { useState } from "react";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, LifeBuoy } from "lucide-react";
import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import { FilterChips, ModuleFrame, SearchToolbar, linkButtonClass, primaryButtonClass, secondaryButtonClass } from "./modules/components";
import { guides, type Guide } from "./modules/helpContent";
import { RoleTour, goTo, roleKeyOf } from "./modules/help";
import { moduleTitles } from "./modules/moduleRoutes";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [{ entity: "support_requests", columns: ["category", "priority", "contact"] }];

export function HelpSupport(props: ModulePageProps) {
  const { can, access, onNavigate } = props;
  const [asking, setAsking] = useState(false);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const roleKey = roleKeyOf(access, can);
  const allowed = guides.filter((guide) => !guide.needs || can(guide.needs));
  const mine = allowed.filter((guide) => guide.roles?.includes(roleKey));
  const pages = [...new Set(allowed.map((guide) => guide.module))];
  const [filter, setFilter] = useState(mine.length ? "mine" : "all");
  const words = search.trim().toLowerCase();
  const shown = words
    ? allowed.filter((guide) => `${guide.title} ${guide.steps.join(" ")} ${moduleTitles[guide.module]}`.toLowerCase().includes(words))
    : filter === "mine" ? mine : filter === "all" ? allowed : allowed.filter((guide) => guide.module === filter);
  const chips = [
    ...(mine.length ? [{ value: "mine", label: "For your job", count: mine.length }] : []),
    { value: "all", label: "All", count: allowed.length },
    ...pages.map((module) => ({ value: module, label: moduleTitles[module], count: allowed.filter((guide) => guide.module === module).length }))
  ];

  if (asking) return <EntityPage {...props} title="Ask for help" description="Send a question or a problem to your system administrator." sections={sections}>
    <button type="button" onClick={() => setAsking(false)} className={`${linkButtonClass} inline-flex w-max items-center gap-1.5`}><ArrowLeft size={16} />Back to help</button>
  </EntityPage>;

  return <ModuleFrame title="Help" description="Short step-by-step guides for everyday jobs." projectLabel={props.projectLabel} action="Ask for help" onAction={() => setAsking(true)}>
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid gap-3">
        <SearchToolbar value={search} onChange={setSearch} placeholder="What do you want to do? e.g. order materials" />
        {!words && <FilterChips label="Guides for" value={filter} onChange={(value) => { setFilter(value); setOpen(null); }} options={chips} />}
        {words && <p className="text-sm text-slate-600">{shown.length} {shown.length === 1 ? "guide" : "guides"} found for “{search.trim()}”.</p>}
        {shown.length === 0 ? <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No guide matches. Try other words, or <button type="button" onClick={() => setAsking(true)} className="font-semibold text-blue-700 hover:underline">ask for help</button>.
        </div> : <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">{shown.map((guide) => {
          const isOpen = open === guide.title || (words !== "" && shown.length === 1);
          return <li key={guide.title}>
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : guide.title)} className={`flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left hover:bg-slate-50 ${isOpen ? "bg-slate-50" : ""}`}>
              {isOpen ? <ChevronDown size={17} className="shrink-0 text-slate-500" /> : <ChevronRight size={17} className="shrink-0 text-slate-500" />}
              <span className="flex-1 font-semibold text-slate-900">{guide.title}</span>
              {filter !== guide.module && <span className="hidden shrink-0 text-xs text-slate-500 sm:inline">{moduleTitles[guide.module]}</span>}
            </button>
            {isOpen && <div className="grid gap-3 bg-slate-50 px-4 pb-4 pl-11">
              <ol className="grid list-decimal gap-1.5 pl-5 text-sm text-slate-700">{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
              <button type="button" onClick={() => goTo(onNavigate, guide.module, guide.memory)} className={`${primaryButtonClass} w-max`}>Go to {moduleTitles[guide.module]}<ArrowRight size={16} /></button>
            </div>}
          </li>;
        })}</ul>}
      </div>
      <aside className="grid gap-3 lg:sticky lg:top-4">
        <RoleTour compact roleKey={roleKey} roleName={access?.role_name} onNavigate={onNavigate} />
        <div className="grid gap-2 rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-2 font-semibold text-slate-900"><LifeBuoy size={17} className="text-slate-500" />Still stuck?</p>
          <p className="text-sm text-slate-600">Send your question to the system administrator.</p>
          <button type="button" onClick={() => setAsking(true)} className={`${secondaryButtonClass} w-max`}>Ask for help</button>
        </div>
      </aside>
    </div>
  </ModuleFrame>;
}
