import { useEffect, useRef, useState } from "react";
import type { AuthUser } from "../lib/auth";
import { Activity, Bell, Check, ChevronDown, Construction, LogOut, Settings, UserRound } from "lucide-react";
import type { Project, PublicBranding } from "../lib/api";
import type { ModuleName, WorkOrder } from "./workspace/modules/types";

export function Navbar({
  branding,
  activeModule,
  projectLabel,
  projects,
  selectedProjectId,
  orders,
  session,
  onSelectProject,
  onNavigate,
  onOpenProfile,
  onOpenAccountSettings,
  onSignOut
}: {
  branding: PublicBranding;
  activeModule: ModuleName;
  projectLabel: string;
  projects: Project[];
  selectedProjectId: string;
  orders: WorkOrder[];
  session: AuthUser | null;
  onSelectProject: (projectId: string) => void;
  onNavigate: (module: ModuleName) => void;
  onOpenProfile: () => void;
  onOpenAccountSettings: () => void;
  onSignOut: () => void;
}) {
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProjects, setShowProjects] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const navbarRef = useRef<HTMLElement>(null);

  useEffect(() => {
    function closeMenus(event: MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent && event.key === "Escape") {
        setShowNotifications(false);
        setShowProjects(false);
        setShowAccount(false);
        return;
      }
      if (event instanceof MouseEvent && navbarRef.current && !navbarRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
        setShowProjects(false);
        setShowAccount(false);
      }
    }
    document.addEventListener("mousedown", closeMenus);
    document.addEventListener("keydown", closeMenus);
    return () => {
      document.removeEventListener("mousedown", closeMenus);
      document.removeEventListener("keydown", closeMenus);
    };
  }, []);

  const alerts = orders
    .filter((order) => order.status === "Blocked")
    .slice(0, 3)
    .map((order) => ({ title: order.code, detail: order.activity, tone: "red" }));

  return (
    <header ref={navbarRef} className="sticky top-0 z-20 flex min-h-16 items-center justify-between gap-3 border-b border-white/10 bg-gradient-to-r from-[#193d68] to-[#102c4d] px-4 text-white shadow-sm sm:px-5">
      <div className="hidden min-w-0 items-center gap-3 md:flex">
        <span className="font-display text-sm font-extrabold">{branding.name}</span>
        <span className="h-5 w-px bg-white/30" />
        <span className="truncate text-sm font-semibold text-blue-50">{activeModule}</span>
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
        <div className="relative hidden sm:block">
          <button
            type="button"
            aria-label="Select active project"
            aria-expanded={showProjects}
            onClick={() => { setShowProjects((show) => !show); setShowNotifications(false); setShowAccount(false); }}
            className="flex h-11 min-w-56 items-center gap-2 rounded-lg border border-slate-200/90 bg-white px-3 text-[#173b63] shadow-sm transition hover:border-blue-300"
          >
            <Construction size={16} className="shrink-0 text-blue-700" />
            <span className="grid min-w-0 flex-1 gap-0 text-left">
              <small className="text-[8px] font-bold uppercase tracking-wider text-slate-400">Project</small>
              <strong className="truncate text-xs font-bold text-slate-800">{projectLabel}</strong>
            </span>
            <ChevronDown size={14} className={`shrink-0 text-slate-400 transition ${showProjects ? "rotate-180" : ""}`} />
          </button>

          {showProjects && (
            <div className="absolute right-0 top-13 z-40 min-w-72 rounded-lg border border-slate-200 bg-white p-2 text-slate-800 shadow-2xl">
              <p className="px-2 pb-2 pt-1 text-[9px] font-bold uppercase tracking-wider text-slate-400">Active project</p>
              <button
                type="button"
                onClick={() => { onSelectProject(""); setShowProjects(false); }}
                className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-xs hover:bg-slate-50"
              >
                <span><strong className="block">{projectLabel}</strong><small className="mt-0.5 block text-[9px] text-slate-400">Current selection</small></span>
                {(!selectedProjectId || !projects.length) && <Check size={15} className="text-blue-600" />}
              </button>
              {projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => { onSelectProject(project.id); setShowProjects(false); }}
                  className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-xs hover:bg-slate-50"
                >
                  <span><strong className="block">{project.name}</strong><small className="mt-0.5 block text-[9px] text-slate-400">Construction project</small></span>
                  {selectedProjectId === project.id && <Check size={15} className="text-blue-600" />}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            aria-label="Notifications"
            onClick={() => { setShowNotifications((show) => !show); setShowProjects(false); setShowAccount(false); }}
            className="relative grid size-10 place-items-center rounded-md border border-white/10 text-white transition hover:bg-white/10"
          >
            <Bell size={18} />
            {alerts.length > 0 && <span className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-red-500 text-[8px] font-bold">{alerts.length}</span>}
          </button>

          {showNotifications && (
            <div className="absolute right-0 top-12 z-30 w-80 rounded-lg border border-slate-200 bg-white p-3 text-slate-800 shadow-xl">
              <p className="mb-2 px-1 font-display text-sm font-extrabold">Blocked work orders</p>
              {alerts.length === 0 && <p className="border-t border-slate-100 px-1 py-3 text-xs text-slate-500">No blocked work orders.</p>}
              {alerts.map((alert) => (
                <div key={alert.title} className="flex gap-3 border-t border-slate-100 px-1 py-3">
                  <span className={`mt-1 size-2 shrink-0 rounded-full ${alert.tone === "red" ? "bg-red-500" : alert.tone === "amber" ? "bg-amber-500" : "bg-blue-500"}`} />
                  <span>
                    <strong className="block text-xs">{alert.title}</strong>
                    <small className="mt-0.5 block text-[10px] text-slate-500">{alert.detail}</small>
                  </span>
                </div>
              ))}
              <button
                type="button"
                className="mt-1 flex w-full items-center justify-between border-t border-slate-100 pt-3 text-xs font-bold text-blue-700"
                onClick={() => { onNavigate("Work Orders"); setShowNotifications(false); }}
              >
                Open work orders <Activity size={14} />
              </button>
            </div>
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            aria-label="Account menu"
            aria-expanded={showAccount}
            onClick={() => { setShowAccount((show) => !show); setShowProjects(false); setShowNotifications(false); }}
            className="flex min-h-10 items-center gap-2 rounded-md px-1 text-left transition hover:bg-white/10"
          >
            <span className="grid size-9 place-items-center rounded-full bg-blue-500 text-xs font-bold">
              {session?.email?.slice(0, 2).toUpperCase() ?? "PM"}
            </span>
            <span className="hidden max-w-36 sm:block">
              <strong className="block truncate text-xs">{session?.email ?? "Project Manager"}</strong>
              <small className="block text-[9px] text-blue-100/70">Account</small>
            </span>
            <ChevronDown size={14} className={`hidden text-blue-100 transition sm:block ${showAccount ? "rotate-180" : ""}`} />
          </button>

          {showAccount && (
            <div className="absolute right-0 top-12 z-40 w-64 rounded-lg border border-slate-200 bg-white p-2 text-slate-800 shadow-2xl">
              <div className="border-b border-slate-100 px-3 py-2.5">
                <p className="truncate text-xs font-bold">{session?.email ?? "Project Manager"}</p>
                <p className="mt-1 text-[9px] text-slate-400">Project workspace account</p>
              </div>
              <button type="button" onClick={() => { onOpenAccountSettings(); setShowAccount(false); }} className="mt-1 flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left text-xs hover:bg-slate-50"><Settings size={15} className="text-slate-500" />Account settings</button>
              <button type="button" onClick={() => { onOpenProfile(); setShowAccount(false); }} className="flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left text-xs hover:bg-slate-50"><UserRound size={15} className="text-slate-500" />Profile</button>
              <button type="button" onClick={onSignOut} className="flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left text-xs text-red-600 hover:bg-red-50"><LogOut size={15} />Sign out</button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
