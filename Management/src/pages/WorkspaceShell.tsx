import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { AuthUser } from "../lib/auth";
import { Eye, Lock, X } from "lucide-react";
import { api, setPreviewJob, type Project, type ProjectAccess, type ProjectSummary, type PublicBranding, type WorkOrder as ApiWorkOrder, type WorkOrderStatus as ApiWorkOrderStatus } from "../lib/api";
import { Dashboard } from "./workspace/Dashboard";
import { WorkspaceRoute } from "./workspace/modules/routes";
import type { Can, ModuleName, ModulePageProps, OrderCommand, OrderStatus, WorkOrder } from "./workspace/modules/types";
import { Dialog, Req, inputClass, labelClass, remember } from "./workspace/modules/components";
import { WorkOrderDialog } from "./workspace/modules/WorkOrderDialog";
import { moduleFromPath, moduleRoutes, moduleTitles } from "./workspace/modules/moduleRoutes";
import { Sidebar, visibleModule } from "./Sidebar";
import { Navbar } from "./Navbar";

interface PreviewJob { key: string; name: string; permissions: string[] }

const openingQuery = new URLSearchParams(window.location.search);
const openingLink = { project: openingQuery.get("project"), tab: openingQuery.get("tab") };

const statusLabels: Record<ApiWorkOrderStatus, OrderStatus> = { ready: "Ready", in_progress: "In progress", blocked: "Blocked", completed: "Complete" };

function fromApiWorkOrder(order: ApiWorkOrder): WorkOrder {
  const unit = order.unit ? ` ${order.unit}` : "";
  return {
    id: order.id, code: order.code, activity: order.activity, location: order.location, crew: order.crew || "Unassigned",
    planned: order.planned_quantity === null ? "—" : `${order.planned_quantity}${unit}`, actual: `${order.actual_quantity}${unit}`,
    status: statusLabels[order.status], updatedAt: order.updated_at,
    plannedQuantity: order.planned_quantity === null ? null : Number(order.planned_quantity), actualQuantity: Number(order.actual_quantity), raw: order
  };
}

export function WorkspaceShell({ branding, session, onSignOut }: { branding: PublicBranding; session: AuthUser | null; onSignOut: () => void }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [activeModule, setActiveModule] = useState<ModuleName>("Dashboard");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => { try { return localStorage.getItem("cems.sidebarCollapsed") === "1"; } catch { return false; } });
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [summary, setSummary] = useState<ProjectSummary | null>(null);
  const [access, setAccess] = useState<ProjectAccess | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [settingsTab, setSettingsTab] = useState("Profile");
  const [settingsRequest, setSettingsRequest] = useState(0);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [orderDialog, setOrderDialog] = useState<{ order?: ApiWorkOrder } | null>(null);
  const [preview, setPreview] = useState<PreviewJob | null>(null);
  const [accessReady, setAccessReady] = useState(false);
  const projectMemoryKey = `cems.project.${session?.id ?? "guest"}`;

  useEffect(() => {
    setActiveModule(moduleFromPath(window.location.pathname));
    function handlePopState() {
      setActiveModule(moduleFromPath(window.location.pathname));
      setSearch("");
      setStatusFilter("All statuses");
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  function navigateModule(module: ModuleName) {
    setOrderDialog(null);
    setActiveModule(module);
    setSearch("");
    setStatusFilter("All statuses");
    const route = moduleRoutes[module];
    if (window.location.pathname !== route) window.history.pushState({ module }, "", route);
  }

  function flash(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3500);
  }

  const loadProject = useCallback(async (id: string) => {
    if (!id) { setOrders([]); setSummary(null); setAccess(null); return; }
    const allOrders = async () => {
      const items: ApiWorkOrder[] = [];
      let cursor: string | undefined;
      do {
        const next = await api.listWorkOrders(id, { limit: 100, cursor });
        items.push(...next.items);
        cursor = next.next_cursor ?? undefined;
      } while (cursor && items.length < 2000);
      return { items };
    };
    const [page, projectSummary, projectAccess] = await Promise.allSettled([allOrders(), api.getProjectSummary(id), api.getProjectAccess(id)]);
    setOrders(page.status === "fulfilled" ? page.value.items.map(fromApiWorkOrder) : []);
    setSummary(projectSummary.status === "fulfilled" ? projectSummary.value : null);
    setAccess(projectAccess.status === "fulfilled" ? projectAccess.value : null);
    const failed = [page, projectAccess].find((result) => result.status === "rejected") as PromiseRejectedResult | undefined;
    setApiError(failed ? (failed.reason as Error).message : null);
  }, []);

  useEffect(() => {
    const { project: linkedProject, tab: linkedTab } = openingLink;
    if (linkedTab && moduleFromPath(window.location.pathname) === "Materials & Procurement") remember("tab.materials", linkedTab);
    if (window.location.search) window.history.replaceState(window.history.state, "", window.location.pathname);
    api.listProjects().then(async (result) => {
      setProjects(result);
      const saved = localStorage.getItem(projectMemoryKey);
      const linked = result.find((project) => project.id === linkedProject);
      if (linked) localStorage.setItem(projectMemoryKey, linked.id);
      const initial = linked ?? result.find((project) => project.id === saved) ?? result.find((project) => project.status === "active") ?? result[0];
      if (initial) { setSelectedProjectId(initial.id); await loadProject(initial.id); }
    }).catch((error: Error) => setApiError(error.message)).finally(() => { setLoading(false); setAccessReady(true); });
  }, [loadProject, projectMemoryKey]);

  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const projectLabel = selectedProject?.name ?? "No project selected";
  const visibleOrders = useMemo(() => orders.filter((order) => {
    return `${order.code} ${order.activity} ${order.location} ${order.crew}`.toLowerCase().includes(search.toLowerCase());
  }), [orders, search]);

  const shownAccess = useMemo(() => access && preview && access.role_key === "company_admin"
    ? { ...access, role_key: preview.key, role_name: preview.name, permissions: preview.permissions }
    : access, [access, preview]);
  const permissions = useMemo(() => new Set(shownAccess?.permissions ?? []), [shownAccess]);
  const can: Can = useCallback((permission: string) => !selectedProjectId || !shownAccess ? false : shownAccess.role_key === "company_admin" || permissions.has(permission), [shownAccess, permissions, selectedProjectId]);

  function previewAs(job: PreviewJob | null) {
    setPreviewJob(job?.name ?? null);
    setPreview(job);
    if (job) { flash(`You now see the system as ${job.name}. Nothing can be saved until you stop the preview.`); navigateModule("Dashboard"); }
  }

  async function selectProject(id: string) {
    localStorage.setItem(projectMemoryKey, id);
    setSelectedProjectId(id);
    setOrders([]); setSummary(null); setAccess(null); setAccessReady(false);
    try { await loadProject(id); } finally { setAccessReady(true); }
  }

  async function refreshProject() {
    setLoading(true);
    try {
      const next = await api.listProjects(); setProjects(next);
      const id = next.some((project) => project.id === selectedProjectId) ? selectedProjectId : next[0]?.id ?? "";
      setSelectedProjectId(id);
      await loadProject(id);
    } catch (error) { setApiError((error as Error).message); }
    finally { setLoading(false); }
  }

  async function createProject(event: FormEvent) {
    event.preventDefault();
    try {
      const project = await api.createProject({ name: projectName });
      setProjects((current) => [project, ...current]);
      setProjectName(""); setShowProjectForm(false);
      await selectProject(project.id);
      flash("Project created. Give your team logins under Settings → Project team, then set up locations and WBS.");
    } catch (error) { setApiError((error as Error).message); }
  }

  async function updateProject(projectId: string, input: Partial<Pick<Project, "name" | "status">>) {
    const updated = await api.updateProject(projectId, input);
    setProjects((current) => current.map((project) => project.id === projectId ? updated : project));
  }

  function openCreateOrder() {
    if (!selectedProjectId) { setApiError("Select or create a project before creating a work order."); return; }
    setOrderDialog({});
    window.scrollTo({ top: 0 });
  }

  function savedOrder(order: ApiWorkOrder, created: boolean) {
    const mapped = fromApiWorkOrder(order);
    setOrders((current) => created ? [mapped, ...current] : current.map((item) => item.id === order.id ? mapped : item));
    setOrderDialog(null);
    flash(created ? `Work order ${order.code} created.` : `Work order ${order.code} saved.`);
    if (created && activeModule !== "Work Orders") navigateModule("Work Orders");
  }

  async function updateOrderQuantity(code: string, quantity: number) {
    const current = orders.find((order) => order.code === code);
    if (!selectedProjectId || !current?.id) { setApiError("Select a project before changing quantity."); return; }
    try { const updated = await api.updateWorkOrderQuantity(selectedProjectId, current.id, quantity); setOrders((all) => all.map((order) => order.code === code ? fromApiWorkOrder(updated) : order)); }
    catch (error) { setApiError((error as Error).message); }
  }

  async function commandOrder(code: string, command: OrderCommand) {
    const current = orders.find((order) => order.code === code);
    if (!selectedProjectId || !current?.id) { setApiError("Select a project before issuing a command."); return; }
    try {
      const updated = await api.commandWorkOrder(selectedProjectId, current.id, command);
      setOrders((all) => all.map((order) => order.code === code ? fromApiWorkOrder(updated) : order));
      setApiError(null);
    } catch (error) { setApiError((error as Error).message); }
  }

  const pageProps: ModulePageProps = {
    projectLabel, selectedProjectId, projects, orders: visibleOrders, search, onSearch: setSearch,
    statusFilter, onStatusFilter: setStatusFilter,
    onQuantity: updateOrderQuantity, onCommand: commandOrder,
    onCreateProject: () => setShowProjectForm(true), onCreateOrder: openCreateOrder,
    onEditOrder: (order) => { if (order.raw) { setOrderDialog({ order: order.raw }); window.scrollTo({ top: 0 }); } },
    onSelectProject: (projectId) => void selectProject(projectId),
    onUpdateProject: updateProject,
    onNavigate: navigateModule,
    onRefresh: () => void refreshProject(),
    can, access: shownAccess, summary, previewJob: preview?.name ?? null, onPreviewJob: previewAs,
    settingsTab, settingsRequest, userEmail: session?.email, user: session
  };

  const allowed = activeModule === "Settings" || activeModule === "Help & Support" || visibleModule(activeModule, can, Boolean(access));
  const firstOpen = (Object.keys(moduleRoutes) as ModuleName[]).find((module) => visibleModule(module, can, Boolean(access))) ?? "Projects";

  useEffect(() => {
    if (!accessReady || activeModule !== "Dashboard" || allowed) return;
    setActiveModule(firstOpen);
    window.history.replaceState({ module: firstOpen }, "", moduleRoutes[firstOpen]);
  }, [accessReady, activeModule, allowed, firstOpen]);

  return <div className={`min-h-screen bg-[#f5f6f8] text-slate-800 md:grid md:transition-[grid-template-columns] md:duration-200 ${sidebarCollapsed ? "md:grid-cols-[60px_minmax(0,1fr)]" : "md:grid-cols-[224px_minmax(0,1fr)]"}`}>
    <Sidebar
      branding={branding}
      activeModule={activeModule}
      ordersCount={orders.filter((order) => order.status !== "Complete").length}
      session={session}
      can={can}
      hasAccess={Boolean(access)}
      ready={accessReady}
      roleName={shownAccess?.role_name ?? null}
      summary={summary}
      onSelectModule={(module) => navigateModule(module)}
      onSignOut={onSignOut}
      collapsed={sidebarCollapsed}
      onToggle={() => setSidebarCollapsed((current) => { const next = !current; try { localStorage.setItem("cems.sidebarCollapsed", next ? "1" : "0"); } catch { return next; } return next; })}
    />
    <div className="min-w-0">
      <Navbar
        branding={branding}
        activeModule={activeModule}
        projectLabel={projectLabel}
        projects={projects}
        selectedProjectId={selectedProjectId}
        orders={orders}
        session={session}
        onSelectProject={(projectId) => void selectProject(projectId)}
        onNavigate={(module) => navigateModule(module)}
        onOpenProfile={() => { remember("tab.settings", "Profile"); setSettingsTab("Profile"); setSettingsRequest((count) => count + 1); navigateModule("Settings"); }}
        onOpenAccountSettings={() => { remember("tab.settings", "Project configuration"); setSettingsTab("Project configuration"); setSettingsRequest((count) => count + 1); navigateModule("Settings"); }}
        onSignOut={onSignOut}
      />
      <main id="workspace-main" className="mx-auto max-w-[1700px] px-3 py-4 sm:px-5 lg:px-6">
        {preview && <div role="status" className="sticky top-2 z-20 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-300 bg-violet-50 px-4 py-3 text-sm text-violet-900 shadow-sm">
          <span className="flex items-center gap-2"><Eye size={18} className="shrink-0" /><span>Seeing the system as <strong>{preview.name}</strong>. Menus, tabs and buttons are what this job gets. Lists still show everything you can see as admin. Nothing can be saved.</span></span>
          <button type="button" className="min-h-9 rounded-lg bg-violet-700 px-3 font-semibold text-white hover:bg-violet-800" onClick={() => { previewAs(null); remember("tab.settings", "Jobs"); setSettingsTab("Jobs"); setSettingsRequest((count) => count + 1); navigateModule("Settings"); }}>Stop preview</button>
        </div>}
        {(apiError || notice) && <div role="status" className={`mb-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${apiError ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{apiError ?? notice}<button type="button" aria-label="Dismiss" className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-black/5" onClick={() => { setApiError(null); setNotice(""); }}><X size={18} /></button></div>}
        {orderDialog && selectedProjectId
          ? <WorkOrderDialog key={orderDialog.order?.id ?? "new"} projectId={selectedProjectId} order={orderDialog.order} onClose={() => setOrderDialog(null)} onSaved={savedOrder} />
          : !accessReady
          ? <div aria-busy="true" className="grid gap-3"><span className="h-8 w-64 animate-pulse rounded-lg bg-slate-200" /><span className="h-40 animate-pulse rounded-xl bg-slate-200/70" /></div>
          : !allowed
          ? <div className="mx-auto mt-10 grid max-w-md justify-items-center gap-3 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <span className="grid size-14 place-items-center rounded-full bg-amber-50 text-amber-600"><Lock size={26} /></span>
            <h1 className="font-display text-xl font-extrabold text-[#173b63]">No access to this page</h1>
            <p className="text-sm text-slate-600">You do not have permission or access to open this page.</p>
            <button type="button" className="mt-1 min-h-10 rounded-lg bg-[#173b63] px-4 text-sm font-semibold text-white hover:bg-[#10304f]" onClick={() => navigateModule(firstOpen)}>Go to {moduleTitles[firstOpen]}</button>
          </div>
          : activeModule === "Dashboard" ? <Dashboard {...pageProps} /> : <WorkspaceRoute module={activeModule} {...pageProps} />}
      </main>
    </div>
    {showProjectForm && <Dialog title="Create a project" onClose={() => setShowProjectForm(false)} onSubmit={createProject} submitLabel="Create"><label className={labelClass}><span>Project name<Req /></span><input autoFocus required value={projectName} onChange={(event) => setProjectName(event.target.value)} placeholder="e.g. North district utilities" className={inputClass} /></label></Dialog>}
    {loading && <div className="fixed bottom-3 right-3 rounded border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 shadow">Loading project data…</div>}
  </div>;
}
