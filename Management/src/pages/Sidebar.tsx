import type { AuthUser } from "../lib/auth";
import type { PublicBranding } from "../lib/api";
import {
  Activity, CalendarDays, ChartNoAxesCombined, CircleDollarSign, ClipboardCheck,
  ClipboardList, FileText, FolderKanban, HardHat, HelpCircle, LogOut,
  Home, Network, Package, Settings, ShieldCheck, Truck, UsersRound
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ModuleName } from "./workspace/modules/types";

const navItems: { label: ModuleName; icon: LucideIcon }[] = [
  { label: "Dashboard", icon: Home },
  { label: "Projects", icon: FolderKanban },
  { label: "Company & Project Setup", icon: Network },
  { label: "WBS & Work Packages", icon: Network },
  { label: "Planning & Schedule", icon: CalendarDays },
  { label: "Work Orders", icon: ClipboardList },
  { label: "Daily Logs", icon: ClipboardCheck },
  { label: "Materials & Procurement", icon: Package },
  { label: "Workforce", icon: UsersRound },
  { label: "Equipment", icon: Truck },
  { label: "Cost Control", icon: CircleDollarSign },
  { label: "Quality & Inspections", icon: ShieldCheck },
  { label: "Site Coordination", icon: Activity },
  { label: "Progress & Performance", icon: ChartNoAxesCombined },
  { label: "Reports", icon: FileText }
];

export function Sidebar({
  branding,
  activeModule,
  ordersCount,
  session,
  onSelectModule,
  onSignOut
}: {
  branding: PublicBranding;
  activeModule: ModuleName;
  ordersCount: number;
  session: AuthUser | null;
  onSelectModule: (module: ModuleName) => void;
  onSignOut: () => void;
}) {
  return (
    <aside className="flex min-w-0 flex-col bg-gradient-to-b from-[#173b63] to-[#102c4d] text-white md:sticky md:top-0 md:h-screen">
      <button
        type="button"
        onClick={() => onSelectModule("Dashboard")}
        className="flex min-h-16 items-center gap-3 border-b border-white/10 px-4 text-left text-white"
      >
        <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-white/10">
          {branding.logo_url ? <img src={branding.logo_url} alt="" className="size-full object-contain" /> : <HardHat size={24} />}
        </span>
        <span>
          <strong className="block font-display text-xl leading-none">{branding.name}</strong>
          <small className="mt-1 block text-[8px] font-semibold tracking-widest text-blue-100/75">
            CONSTRUCTION EXECUTION
          </small>
        </span>
      </button>


      <nav aria-label="Main navigation" className="flex flex-1 flex-col gap-0.5 overflow-hidden px-2 py-2">
        {navItems.map(({ label, icon: Icon }) => (
          <button
            key={label}
            type="button"
            onClick={() => onSelectModule(label)}
            className={`flex min-h-9 items-center gap-2.5 rounded px-3 text-left text-xs transition ${activeModule === label ? "bg-blue-500 font-bold text-white shadow" : "text-blue-50/85 hover:bg-white/10 hover:text-white"}`}
          >
            <Icon size={16} className="shrink-0" />
            <span className="min-w-0 flex-1 whitespace-nowrap">{label}</span>
            {label === "Work Orders" && ordersCount > 0 && (
              <span className="ml-auto rounded-full bg-white/15 px-1.5 py-0.5 text-[9px]">{ordersCount}</span>
            )}
          </button>
        ))}
      </nav>

      <div className="hidden border-t border-white/10 p-2 md:block">
        <button type="button" onClick={() => onSelectModule("Settings")} className="flex min-h-9 w-full items-center gap-2 rounded px-3 text-left text-xs text-blue-50/85 hover:bg-white/10"><Settings size={16} />Settings</button>
        <button type="button" onClick={() => onSelectModule("Help & Support")} className="flex min-h-9 w-full items-center gap-2 rounded px-3 text-left text-xs text-blue-50/85 hover:bg-white/10"><HelpCircle size={16} />Help & Support</button>
        <button type="button" onClick={onSignOut} className="mt-1 flex min-h-11 w-full items-center gap-2 border-t border-white/10 px-3 pt-2 text-left text-xs text-blue-50/85 hover:text-white"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-blue-500 text-[9px] font-bold text-white">{session?.email?.slice(0, 2).toUpperCase() ?? "PM"}</span><span className="min-w-0 flex-1"><strong className="block truncate text-[10px]">{session?.email ?? "Project Manager"}</strong><small className="block text-[9px] text-blue-100/60">Sign out</small></span><LogOut size={15} /></button>
      </div>
    </aside>
  );
}
