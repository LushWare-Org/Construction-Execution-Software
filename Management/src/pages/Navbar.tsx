import { useCallback, useEffect, useRef, useState } from "react";
import type { AuthUser } from "../lib/auth";
import { Activity, Bell, Check, ChevronDown, Construction, LogOut, Settings, UserRound } from "lucide-react";
import { api, type AppNotification, type Project, type PublicBranding } from "../lib/api";
import type { ModuleName, WorkOrder } from "./workspace/modules/types";
import { moduleTitles } from "./workspace/modules/moduleRoutes";
import { remember } from "./workspace/modules/components";

const notificationTargets: Record<string, ModuleName> = {
  daily_log: "Daily Logs", timesheet: "Workforce", requisition: "Materials & Procurement", purchase_order: "Materials & Procurement",
  goods_receipt: "Materials & Procurement", work_order: "Work Orders", inspection: "Quality & Inspections", site_issue: "Site Coordination",
  material_plan: "Materials & Procurement"
};

function timeAgo(value: string) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days < 7 ? `${days} day${days === 1 ? "" : "s"} ago` : new Date(value).toLocaleDateString();
}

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

  const blocked = orders.filter((order) => order.status === "Blocked");
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const unread = notifications.filter((item) => !item.read_at).length;
  const badge = unread + blocked.length;

  const loadNotifications = useCallback(async () => {
    try { setNotifications(await api.listNotifications()); setNotificationError(null); }
    catch (error) { setNotificationError((error as Error).message); }
  }, []);

  useEffect(() => {
    if (!session) return;
    void loadNotifications();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void loadNotifications(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [session, loadNotifications]);

  async function openNotification(item: AppNotification) {
    if (!item.read_at) {
      setNotifications((current) => current.map((row) => row.id === item.id ? { ...row, read_at: new Date().toISOString() } : row));
      void api.markNotificationRead(item.id).catch(() => undefined);
    }
    const target = item.entity_type ? notificationTargets[item.entity_type] : undefined;
    if (item.entity_type === "material_plan") remember("tab.materials", "Requirements");
    if (target) onNavigate(target);
    setShowNotifications(false);
  }

  async function markAllRead() {
    setNotifications((current) => current.map((row) => row.read_at ? row : { ...row, read_at: new Date().toISOString() }));
    await api.markAllNotificationsRead().catch(() => undefined);
  }

  return (
    <header ref={navbarRef} className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-white/10 bg-[#173b63] px-4 text-white shadow-sm sm:px-5">
      <div className="hidden min-w-0 items-center gap-3 md:flex">
        <span className="font-display text-sm font-extrabold">{branding.name}</span>
        <span className="h-5 w-px bg-white/30" />
        <span className="truncate text-sm font-semibold text-blue-50">{moduleTitles[activeModule]}</span>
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
              <small className="text-xs font-semibold text-slate-600">Project</small>
              <strong className="truncate text-xs font-bold text-slate-800">{projectLabel}</strong>
            </span>
            <ChevronDown size={14} className={`shrink-0 text-slate-500 transition ${showProjects ? "rotate-180" : ""}`} />
          </button>

          {showProjects && (
            <div className="absolute right-0 top-13 z-40 min-w-72 rounded-lg border border-slate-200 bg-white p-2 text-slate-800 shadow-2xl">
              <p className="px-2 pb-2 pt-1 text-xs font-bold text-slate-500">Active project</p>
              {projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => { onSelectProject(project.id); setShowProjects(false); }}
                  className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-xs hover:bg-slate-50"
                >
                  <span><strong className="block">{project.name}</strong></span>
                  {selectedProjectId === project.id && <Check size={15} className="text-blue-600" />}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            aria-label={badge > 0 ? `Notifications, ${badge} unread or blocked` : "Notifications"}
            title="Notifications"
            aria-expanded={showNotifications}
            onClick={() => { if (!showNotifications) void loadNotifications(); setShowNotifications((show) => !show); setShowProjects(false); setShowAccount(false); }}
            className="relative grid size-9 place-items-center rounded-md border border-white/10 text-white transition hover:border-white/20 hover:bg-white/10 focus-visible:outline-offset-1"
          >
            <Bell size={18} strokeWidth={1.8} />
            {badge > 0 && (
              <span
                className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-500 px-1 text-[10px] font-extrabold leading-none tabular-nums text-white ring-2 ring-[#15385f]"
              >
                {badge > 99 ? "99+" : badge}
              </span>
            )}
          </button>

          {showNotifications && (
            <div className="absolute right-0 top-12 z-30 w-[22rem] max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white text-slate-800 shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <p className="font-display text-sm font-extrabold">Notifications{unread > 0 && <span className="ml-1 text-xs font-semibold text-slate-500">({unread} new)</span>}</p>
                {unread > 0 && <button type="button" onClick={() => void markAllRead()} className="text-xs font-bold text-blue-700">Mark all as read</button>}
              </div>
              <div className="max-h-96 overflow-y-auto">
                {notificationError && <p className="px-4 py-3 text-xs text-red-700">{notificationError}</p>}
                {!notificationError && notifications.length === 0 && <p className="px-4 py-6 text-center text-xs text-slate-500">No notifications yet. You will be told here when a daily log or request needs you, or when yours is approved or sent back.</p>}
                {notifications.slice(0, 20).map((item) => (
                  <button key={item.id} type="button" onClick={() => void openNotification(item)} className={`flex w-full gap-3 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ${item.read_at ? "" : "bg-blue-50/60"}`}>
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${item.read_at ? "bg-slate-300" : "bg-blue-600"}`} />
                    <span className="min-w-0 flex-1">
                      <strong className={`block text-xs ${item.read_at ? "font-semibold text-slate-700" : "text-slate-900"}`}>{item.title}</strong>
                      {item.message && <small className="mt-0.5 block text-xs text-slate-500">{item.message}</small>}
                      <small className="mt-1 block text-xs text-slate-500">{timeAgo(item.created_at)}</small>
                    </span>
                  </button>
                ))}
                {blocked.length > 0 && <>
                  <p className="bg-slate-50 px-4 py-2 text-xs font-bold text-slate-500">Needs attention</p>
                  {blocked.slice(0, 5).map((order) => (
                    <button key={order.code} type="button" onClick={() => { onNavigate("Work Orders"); setShowNotifications(false); }} className="flex w-full gap-3 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50">
                      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-red-500" />
                      <span className="min-w-0"><strong className="block text-xs">{order.code} is blocked</strong><small className="mt-0.5 block truncate text-xs text-slate-500">{order.activity}</small></span>
                    </button>
                  ))}
                </>}
              </div>
              <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-blue-700" onClick={() => { onNavigate("Work Orders"); setShowNotifications(false); }}>
                Open work orders{blocked.length > 0 ? ` (${blocked.length} blocked)` : ""} <Activity size={14} />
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
              <small className="block text-xs text-blue-100/70">Account</small>
            </span>
            <ChevronDown size={14} className={`hidden text-blue-100 transition sm:block ${showAccount ? "rotate-180" : ""}`} />
          </button>

          {showAccount && (
            <div className="absolute right-0 top-12 z-40 w-64 rounded-lg border border-slate-200 bg-white p-2 text-slate-800 shadow-2xl">
              <div className="border-b border-slate-100 px-3 py-2.5">
                <p className="truncate text-xs font-bold">{session?.email ?? "Project Manager"}</p>
                <p className="mt-1 text-xs text-slate-500">Project workspace account</p>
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
