import { useState } from "react";
import { ArrowRight, BookOpen, ChevronDown, ChevronRight, LifeBuoy } from "lucide-react";
import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import { FilterChips, ModuleFrame, Panel, SearchToolbar, primaryButtonClass } from "./modules/components";
import { glossary, guides, type Guide } from "./modules/helpContent";
import { RoleTour, goTo, roleKeyOf } from "./modules/help";
import { moduleTitles } from "./modules/moduleRoutes";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [{ entity: "support_requests", columns: ["category", "priority", "contact"] }];
const views = [
  { value: "start", label: "Getting started" },
  { value: "guides", label: "How do I…" },
  { value: "words", label: "Words explained" },
  { value: "ask", label: "Ask for help" }
];

export function HelpSupport(props: ModulePageProps) {
  const { can, access, onNavigate } = props;
  const [view, setView] = useState("start");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const roleKey = roleKeyOf(access, can);
  const words = search.toLowerCase();
  const allowed = guides.filter((guide) => !guide.needs || can(guide.needs));
  const matches = (guide: Guide) => `${guide.title} ${guide.steps.join(" ")}`.toLowerCase().includes(words);
  const mine = allowed.filter((guide) => guide.roles?.includes(roleKey));
  const others = allowed.filter((guide) => !guide.roles?.includes(roleKey));
  const terms = glossary.filter((item) => `${item.term} ${item.also ?? ""} ${item.meaning}`.toLowerCase().includes(words)).sort((a, b) => a.term.localeCompare(b.term));
  const nav = <div className="grid gap-3">
    <FilterChips label="Help sections" value={view} onChange={(value) => { setView(value); setSearch(""); }} options={views} />
    {view !== "ask" && view !== "start" && <SearchToolbar value={search} onChange={setSearch} placeholder={view === "words" ? "Look up a word, e.g. BOQ" : "What do you want to do? e.g. order materials"} />}
  </div>;

  if (view === "ask") return <EntityPage {...props} title="Help" description="Send a question or a problem to your system administrator." sections={sections}>{nav}</EntityPage>;

  const guideCard = (guide: Guide) => {
    const isOpen = open === guide.title || Boolean(search);
    return <li key={guide.title} className="rounded-xl border border-slate-200 bg-white">
      <button type="button" aria-expanded={isOpen} onClick={() => setOpen(open === guide.title ? null : guide.title)} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
        {isOpen ? <ChevronDown size={18} className="shrink-0 text-slate-500" /> : <ChevronRight size={18} className="shrink-0 text-slate-500" />}
        <span className="flex-1 text-base font-semibold text-slate-900">{guide.title}</span>
        <span className="hidden text-xs text-slate-500 sm:inline">{moduleTitles[guide.module]}</span>
      </button>
      {isOpen && <div className="grid gap-3 border-t border-slate-100 px-4 pb-4 pt-3">
        <ol className="grid list-decimal gap-1.5 pl-6 text-sm text-slate-700">{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        <button type="button" onClick={() => goTo(onNavigate, guide.module, guide.memory)} className={`${primaryButtonClass} w-max`}>Go to {moduleTitles[guide.module]}<ArrowRight size={16} /></button>
      </div>}
    </li>;
  };

  return <ModuleFrame title="Help" description="Short guides for everyday jobs, and plain explanations of the words used in this system." projectLabel={props.projectLabel}>
    {nav}
    {view === "start" && <>
      <RoleTour roleKey={roleKey} roleName={access?.role_name} onNavigate={onNavigate} />
      <Panel title="Good to know" icon={BookOpen}>
        <ul className="grid gap-3 p-5 text-sm text-slate-700">
          <li><strong className="text-slate-900">My work today</strong>, at the top of the menu, lists everything waiting for you. Start there each day.</li>
          <li>Forms are split into numbered tabs. Fill in the first tab, marked <strong className="text-rose-600">*</strong>, then press <strong className="text-slate-900">Next</strong> to link the record to the schedule, work breakdown and costs. You can save at any time.</li>
          <li>Long lists can be pasted straight from Excel with <strong className="text-slate-900">"Add many from Excel"</strong>.</li>
          <li>You only see the pages and buttons your job needs. If something is missing, ask your project manager.</li>
          <li>Works on a phone too — open the same web address in the phone's browser.</li>
        </ul>
      </Panel>
    </>}
    {view === "guides" && <div className="grid gap-5">
      {!search && mine.length > 0 && <section className="grid gap-2"><h2 className="text-base font-bold text-slate-800">Most useful for your job</h2><ul className="grid gap-2">{mine.map(guideCard)}</ul></section>}
      <section className="grid gap-2">
        {!search && mine.length > 0 && <h2 className="text-base font-bold text-slate-800">Everything else</h2>}
        {(search ? allowed.filter(matches) : others).length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">No guide matches. Try other words, or use "Ask for help".</p>
          : <ul className="grid gap-2">{(search ? allowed.filter(matches) : others).map(guideCard)}</ul>}
      </section>
    </div>}
    {view === "words" && <Panel title={`Words explained (${terms.length})`} icon={LifeBuoy}>
      {terms.length === 0 ? <p className="p-6 text-sm text-slate-600">That word is not in the list yet. Use "Ask for help" and we will explain it.</p>
        : <dl className="divide-y divide-slate-100">{terms.map((item) => <div key={item.term} className="grid gap-1 px-5 py-4 sm:grid-cols-[220px_minmax(0,1fr)] sm:gap-4">
          <dt className="text-base font-bold text-slate-900">{item.term}{item.also && <span className="block text-xs font-normal text-slate-500">also: {item.also}</span>}</dt>
          <dd className="text-sm text-slate-700">{item.meaning}</dd>
        </div>)}</dl>}
    </Panel>}
  </ModuleFrame>;
}
