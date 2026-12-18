import type { AuthUser } from "../lib/auth";
import type { ProjectSummary, PublicBranding } from "../lib/api";
import {
  Activity, CalendarDays, ChartNoAxesCombined, CircleDollarSign, ClipboardCheck,
  ClipboardList, FileText, FolderKanban, HardHat, HelpCircle, LogOut,
  Home, Network, Package, PanelLeftClose, PanelLeftOpen, Settings, ShieldCheck, Truck, UsersRound, Workflow
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Can, ModuleName } from "./workspace/modules/types";
import { moduleTitles } from "./workspace/modules/moduleRoutes";

interface NavItem { label: ModuleName; icon: LucideIcon; needs?: string[] }
interface NavGroup { name: string; hint: string; items: NavItem[] }

const navGroups: NavGroup[] = [
  { name: "Home", hint: "", items: [{ label: "Dashboard", icon: Home }] },
  { name: "Site", hint: "Daily work on site", items: [
    { label: "Work Orders", icon: ClipboardList, needs: ["work_orders.view"] },
    { label: "Daily Logs", icon: ClipboardCheck, needs: ["daily_logs.view"] },
    { label: "Quality & Inspections", icon: ShieldCheck, needs: ["inspections.view"] },
    { label: "Site Coordination", icon: Activity, needs: ["site_issues.view"] }
  ] },
  { name: "Plan", hint: "What to build and when", items: [
    { label: "Planning & Schedule", icon: CalendarDays, needs: ["schedule_activities.view"] },
    { label: "WBS & Work Packages", icon: Network, needs: ["wbs_nodes.view"] },
    { label: "Projects", icon: FolderKanban }
  ] },
  { name: "Materials", hint: "Order, receive, stock", items: [
    { label: "Materials & Procurement", icon: Package, needs: ["boq.view", "requisitions.view", "stock.view", "purchase_orders.view"] }
  ] },
  { name: "Money", hint: "Costs, labour, equipment", items: [
    { label: "Cost Control", icon: CircleDollarSign, needs: ["cost_items.view"] },
    { label: "Workforce", icon: UsersRound, needs: ["timesheets.view"] },
    { label: "Equipment", icon: Truck, needs: ["project_assignments.view", "equipment.view"] }
  ] },
  { name: "Reports", hint: "How the job is going", items: [
    { label: "Progress & Performance", icon: ChartNoAxesCombined, needs: ["work_orders.view"] },
    { label: "Reports", icon: FileText, needs: ["projects.view"] }
  ] }
];

const setupItem: NavItem = { label: "Company & Project Setup", icon: Workflow, needs: ["company_resources.view", "project_assignments.view"] };
const navItems = [...navGroups.flatMap((group) => group.items), setupItem];

export function visibleModule(module: ModuleName, can: Can, hasAccess: boolean) {
  if (!hasAccess) return true;
  const item = navItems.find((entry) => entry.label === module);
  return !item?.needs || item.needs.some((permission) => can(permission));
}

const itemClass = (active: boolean, collapsed = false) =>
  `group relative flex h-8 w-full shrink-0 items-center rounded-md text-left text-[13px] transition ${collapsed ? "md:justify-center md:px-0 gap-2.5 px-2.5" : "gap-2.5 px-2.5"} ${active ? "bg-white font-semibold text-[#173b63] shadow-sm" : "text-blue-50/90 hover:bg-white/10 hover:text-white"}`;
const labelClass = (collapsed: boolean) => collapsed ? "md:sr-only" : "";

export function Sidebar({
  branding,
  activeModule,
  ordersCount,
  session,
  can,
  hasAccess,
  roleName,
  summary,
  onSelectModule,
  onSignOut,
  collapsed,
  onToggle
}: {
  collapsed: boolean;
  onToggle: () => void;
  branding: PublicBranding;
  activeModule: ModuleName;
  ordersCount: number;
  session: AuthUser | null;
  can: Can;
  hasAccess: boolean;
  roleName: string | null;
  summary: ProjectSummary | null;
  onSelectModule: (module: ModuleName) => void;
  onSignOut: () => void;
}) {
  const approvals = summary?.approvals;
  const badges: Partial<Record<ModuleName, { value: number; alert: boolean }>> = {
    "Work Orders": { value: ordersCount, alert: false },
    "Daily Logs": { value: can("daily_logs.approve") ? approvals?.daily_logs ?? 0 : approvals?.rejected_logs ?? 0, alert: true },
    "Materials & Procurement": { value: (can("requisitions.approve") ? approvals?.requisitions ?? 0 : 0) + (can("purchase_orders.approve") ? approvals?.purchase_orders ?? 0 : 0) + (can("goods_receipts.approve") ? approvals?.goods_receipts ?? 0 : 0), alert: true },
    Workforce: { value: can("timesheets.approve") ? approvals?.timesheets ?? 0 : 0, alert: true }
  };
  const groups = navGroups
    .map((group) => ({ ...group, items: group.items.filter((item) => visibleModule(item.label, can, hasAccess)) }))
    .filter((group) => group.items.length > 0);
  const showSetup = visibleModule(setupItem.label, can, hasAccess);

  function navButton({ label, icon: Icon }: NavItem) {
    const active = activeModule === label;
    const badge = badges[label];
    const showBadge = badge && badge.value > 0;
    const title = moduleTitles[label];
    return (
      <button key={label} type="button" onClick={() => onSelectModule(label)} aria-current={active ? "page" : undefined} title={collapsed ? title : undefined} className={itemClass(active, collapsed)}>
        <Icon size={16} className={`shrink-0 ${active ? "text-[#173b63]" : "text-blue-200/80 group-hover:text-white"}`} />
        <span className={`min-w-0 flex-1 truncate ${labelClass(collapsed)}`}>{title}</span>
        {showBadge && collapsed && <span className={`absolute right-1.5 top-1 hidden size-2 rounded-full md:block ${badge.alert ? "bg-amber-400" : "bg-blue-200"}`} />}
        {showBadge && (
          <span className={`ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-bold tabular-nums ${collapsed ? "md:hidden" : ""} ${badge.alert ? "bg-amber-400 text-amber-950" : active ? "bg-[#173b63]/10 text-[#173b63]" : "bg-white/15 text-blue-50"}`}>{badge.value > 99 ? "99+" : badge.value}</span>
        )}
      </button>
    );
  }

  return (
    <aside className="flex min-w-0 flex-col bg-[#173b63] text-white md:sticky md:top-0 md:h-screen">
      <div className={`flex h-14 shrink-0 items-center border-b border-white/10 ${collapsed ? "gap-2 px-3 md:flex-col md:justify-center md:gap-1 md:px-2" : "gap-2.5 px-3"}`}>
        <button type="button" onClick={() => onSelectModule("Dashboard")} title={collapsed ? branding.name : undefined} className="flex min-w-0 flex-1 items-center gap-2.5 text-left text-white md:flex-none">
          <span className={`grid shrink-0 place-items-center overflow-hidden rounded-lg bg-white/10 ring-1 ring-white/10 ${collapsed ? "size-7" : "size-8"}`}>
            {branding.logo_url ? <img src={branding.logo_url} alt="" className="size-full object-contain" /> : <HardHat size={18} />}
          </span>
          <strong className={`min-w-0 truncate font-display text-base leading-tight ${labelClass(collapsed)}`}>{branding.name}</strong>
        </button>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Show menu names" : "Hide menu names"}
          title={collapsed ? "Show menu names" : "Hide menu names"}
          className={`grid size-8 shrink-0 place-items-center rounded-md text-blue-100/80 transition hover:bg-white/10 hover:text-white ${collapsed ? "" : "ml-auto"}`}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      <nav aria-label="Main menu" className={`min-h-0 flex-1 flex-col overflow-y-auto py-2 [scrollbar-color:rgba(255,255,255,.2)_transparent] [scrollbar-width:thin] ${collapsed ? "hidden px-2 md:flex" : "flex px-2.5"}`}>
        {groups.map((group, index) => (
          <div key={group.name} className="grid gap-px">
            {index > 0 && (collapsed
              ? <span aria-hidden className="my-1 hidden border-t border-white/10 md:block" />
              : <p className="px-2.5 pb-0.5 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-blue-100/55">{group.name}</p>)}
            {group.items.map(navButton)}
          </div>
        ))}
        <div className="mt-2 grid gap-px border-t border-white/10 pt-2">
          {showSetup && navButton(setupItem)}
          <button type="button" onClick={() => onSelectModule("Settings")} title={collapsed ? "Settings" : undefined} className={itemClass(activeModule === "Settings", collapsed)}><Settings size={16} className="shrink-0" /><span className={labelClass(collapsed)}>Settings</span></button>
          <button type="button" onClick={() => onSelectModule("Help & Support")} title={collapsed ? "Help" : undefined} className={itemClass(activeModule === "Help & Support", collapsed)}><HelpCircle size={16} className="shrink-0" /><span className={labelClass(collapsed)}>Help</span></button>
          <button type="button" onClick={onSignOut} title={`${session?.email ?? ""}${roleName ? ` · ${roleName}` : ""} · Sign out`} className={itemClass(false, collapsed)}><LogOut size={16} className="shrink-0" /><span className={`min-w-0 flex-1 truncate ${labelClass(collapsed)}`}>Sign out</span></button>
        </div>
      </nav>
    </aside>
  );
}
