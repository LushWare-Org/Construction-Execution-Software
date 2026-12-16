import { Fragment } from "react";
import type { AuthUser } from "../lib/auth";
import type { ProjectSummary, PublicBranding } from "../lib/api";
import {
  Activity, CalendarDays, ChartNoAxesCombined, CircleDollarSign, ClipboardCheck,
  ClipboardList, FileText, FolderKanban, HardHat, HelpCircle, LogOut,
  Home, Network, Package, PanelLeftClose, PanelLeftOpen, Settings, ShieldCheck, Truck, UsersRound, Workflow
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Can, ModuleName } from "./workspace/modules/types";

type NavGroup = "Plan" | "Execute" | "Resources" | "Control" | "Setup";
interface NavItem { label: ModuleName; icon: LucideIcon; group?: NavGroup; needs?: string[] }

const navItems: NavItem[] = [
  { label: "Dashboard", icon: Home },
  { label: "Projects", icon: FolderKanban, group: "Plan" },
  { label: "WBS & Work Packages", icon: Network, group: "Plan", needs: ["wbs_nodes.view"] },
  { label: "Planning & Schedule", icon: CalendarDays, group: "Plan", needs: ["schedule_activities.view"] },
  { label: "Work Orders", icon: ClipboardList, group: "Execute", needs: ["work_orders.view"] },
  { label: "Daily Logs", icon: ClipboardCheck, group: "Execute", needs: ["daily_logs.view"] },
  { label: "Quality & Inspections", icon: ShieldCheck, group: "Execute", needs: ["inspections.view"] },
  { label: "Site Coordination", icon: Activity, group: "Execute", needs: ["site_issues.view"] },
  { label: "Materials & Procurement", icon: Package, group: "Resources", needs: ["boq.view", "requisitions.view", "stock.view", "purchase_orders.view"] },
  { label: "Workforce", icon: UsersRound, group: "Resources", needs: ["timesheets.view"] },
  { label: "Equipment", icon: Truck, group: "Resources", needs: ["project_assignments.view", "equipment.view"] },
  { label: "Cost Control", icon: CircleDollarSign, group: "Control", needs: ["cost_items.view"] },
  { label: "Progress & Performance", icon: ChartNoAxesCombined, group: "Control", needs: ["work_orders.view"] },
  { label: "Reports", icon: FileText, group: "Control", needs: ["projects.view"] },
  { label: "Company & Project Setup", icon: Workflow, group: "Setup", needs: ["company_resources.view", "project_assignments.view"] }
];

export function visibleModule(module: ModuleName, can: Can, hasAccess: boolean) {
  if (!hasAccess) return true;
  const item = navItems.find((entry) => entry.label === module);
  return !item?.needs || item.needs.some((permission) => can(permission));
}

const itemClass = (active: boolean, collapsed = false) =>
  `group relative flex h-9 min-h-[26px] w-full shrink items-center rounded-lg text-left text-[13px] transition ${collapsed ? "md:justify-center md:px-0 gap-3 px-3" : "gap-3 px-3"} ${active ? "bg-blue-500 font-bold text-white shadow-sm shadow-black/20" : "text-blue-50/85 hover:bg-white/10 hover:text-white"}`;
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

  return (
    <aside className="flex min-w-0 flex-col bg-gradient-to-b from-[#173b63] to-[#102c4d] text-white md:sticky md:top-0 md:h-screen">
      <div className={`flex min-h-14 shrink-0 items-center border-b border-white/10 py-2 ${collapsed ? "gap-3 px-4 md:flex-col md:justify-center md:gap-1.5 md:px-2" : "gap-3 px-4"}`}>
        <button type="button" onClick={() => onSelectModule("Dashboard")} title={collapsed ? branding.name : undefined} className="flex min-w-0 flex-1 items-center gap-3 text-left text-white md:flex-none">
          <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-white/10 ring-1 ring-white/10">
            {branding.logo_url ? <img src={branding.logo_url} alt="" className="size-full object-contain" /> : <HardHat size={24} />}
          </span>
          <span className={`min-w-0 ${labelClass(collapsed)}`}>
            <strong className="block truncate font-display text-xl leading-none">{branding.name}</strong>
            <small className="mt-1 block text-[8px] font-semibold tracking-widest text-blue-100/75">CONSTRUCTION EXECUTION</small>
          </span>
        </button>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand menu" : "Collapse menu"}
          title={collapsed ? "Expand menu" : "Collapse menu"}
          className={`grid size-8 shrink-0 place-items-center rounded-md text-blue-100/80 transition hover:bg-white/10 hover:text-white ${collapsed ? "" : "ml-auto"}`}
        >
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
      </div>

      <nav aria-label="Main navigation" className={`min-h-0 flex-1 flex-col overflow-y-auto py-2 [scrollbar-color:rgba(255,255,255,.2)_transparent] [scrollbar-width:thin] ${collapsed ? "hidden px-3 md:flex md:px-2" : "flex px-3"}`}>
        {navItems.filter((item) => visibleModule(item.label, can, hasAccess)).map(({ label, icon: Icon, group }, index, shown) => {
          const active = activeModule === label;
          const badge = badges[label];
          const startsGroup = group && group !== shown[index - 1]?.group;
          const showBadge = badge && badge.value > 0;
          return (
            <Fragment key={label}>
              {startsGroup && (group === "Setup" || collapsed
                ? <span aria-hidden className="flex h-5 min-h-2 shrink items-center px-3 md:px-1"><span className="w-full border-t border-white/10" /></span>
                : <span className="flex h-8 min-h-4 shrink items-end px-3 pb-1 text-[10.5px] font-semibold uppercase leading-none tracking-wider text-blue-100/55">{group}</span>)}
              <button type="button" onClick={() => onSelectModule(label)} aria-current={active ? "page" : undefined} title={collapsed ? label : undefined} className={itemClass(active, collapsed)}>
                {active && <span className="absolute inset-y-1.5 left-0 w-1 rounded-r bg-white" />}
                <Icon size={collapsed ? 18 : 16} className={`shrink-0 ${active ? "" : "text-blue-200/80 group-hover:text-white"}`} />
                <span className={`min-w-0 flex-1 whitespace-nowrap ${labelClass(collapsed)}`}>{label}</span>
                {showBadge && collapsed && <span className={`absolute right-1.5 top-1 hidden size-2 rounded-full md:block ${badge.alert ? "bg-amber-400" : "bg-blue-200"}`} />}
                {showBadge && (
                  <span className={`-mr-2 ml-auto inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none tabular-nums ${collapsed ? "md:hidden" : ""} ${badge.alert ? "bg-amber-400 text-amber-950 ring-2 ring-amber-400/25" : active ? "bg-white/20 text-white" : "bg-white/10 text-blue-100"}`}>{badge.value > 99 ? "99+" : badge.value}</span>
                )}
              </button>
            </Fragment>
          );
        })}
      </nav>

      <div className={`hidden shrink-0 border-t border-white/10 py-2 md:block ${collapsed ? "px-2" : "px-3"}`}>
        <div className={`grid gap-1 ${collapsed ? "grid-cols-1" : "grid-cols-2"}`}>
          <button type="button" onClick={() => onSelectModule("Settings")} title="Settings" className={`${itemClass(activeModule === "Settings", collapsed)} ${collapsed ? "" : "!gap-2 !px-2.5"}`}><Settings size={16} className="shrink-0" /><span className={labelClass(collapsed)}>Settings</span></button>
          <button type="button" onClick={() => onSelectModule("Help & Support")} title="Help & Support" className={`${itemClass(activeModule === "Help & Support", collapsed)} ${collapsed ? "" : "!gap-2 !px-2.5"}`}><HelpCircle size={16} className="shrink-0" /><span className={labelClass(collapsed)}>Help</span></button>
        </div>
        <button type="button" onClick={onSignOut} title={collapsed ? `${session?.email ?? ""} · Sign out` : undefined} className={`mt-2 flex min-h-11 w-full items-center border-t border-white/10 pt-2 text-left text-xs text-blue-50/85 hover:text-white ${collapsed ? "justify-center px-0" : "gap-2.5 px-3"}`}>
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-blue-500 text-[10px] font-bold text-white">{session?.email?.slice(0, 2).toUpperCase() ?? "PM"}</span>
          {!collapsed && <>
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-xs">{session?.email ?? "Project Manager"}</strong>
              <small className="block truncate text-[11px] text-blue-100/60">{roleName ? `${roleName} · Sign out` : "Sign out"}</small>
            </span>
            <LogOut size={15} />
          </>}
        </button>
      </div>
    </aside>
  );
}
