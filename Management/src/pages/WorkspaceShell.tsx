import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import type { AuthUser } from "../lib/auth";
import { Check, X } from "lucide-react";
import { api, type Project, type ProjectSummary, type PublicBranding, type WorkOrder as ApiWorkOrder, type WorkOrderStatus as ApiWorkOrderStatus } from "../lib/api";
import { Dashboard } from "./workspace/Dashboard";
import { WorkspaceRoute } from "./workspace/modules/routes";
import type { ModuleName, ModulePageProps, OrderStatus, WorkOrder } from "./workspace/modules/types";
import { primaryButtonClass, secondaryButtonClass } from "./workspace/modules/components";
import { moduleFromPath, moduleRoutes } from "./workspace/modules/moduleRoutes";
import { Sidebar } from "./Sidebar";
import { Navbar } from "./Navbar";

const apiStatus = (status: OrderStatus): ApiWorkOrderStatus => status === "Complete" ? "completed" : status.toLowerCase().replaceAll(" ", "_") as ApiWorkOrderStatus;

function fromApiWorkOrder(order: ApiWorkOrder): WorkOrder {
  const labels: Record<ApiWorkOrderStatus, OrderStatus> = { ready: "Ready", in_progress: "In progress", blocked: "Blocked", completed: "Complete" };
  const unit = order.unit ? ` ${order.unit}` : "";
  return { id: order.id, code: order.code, activity: order.activity, location: order.location, crew: order.crew || "Unassigned", planned: order.planned_quantity === null ? "—" : `${order.planned_quantity}${unit}`, actual: `${order.actual_quantity}${unit}`, status: labels[order.status], updatedAt: order.updated_at };
}

export function WorkspaceShell({ branding, session, onSignOut }: { branding: PublicBranding; session: AuthUser | null; onSignOut: () => void }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [activeModule, setActiveModule] = useState<ModuleName>("Dashboard");
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [summary, setSummary] = useState<ProjectSummary | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [settingsTab, setSettingsTab] = useState("Profile");
  const [settingsRequest, setSettingsRequest] = useState(0);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [showOrderForm, setShowOrderForm] = useState(false);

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
    setActiveModule(module);
    setSearch("");
    setStatusFilter("All statuses");
    const route = moduleRoutes[module];
    if (window.location.pathname !== route) window.history.pushState({ module }, "", route);
  }
  const [projectName, setProjectName] = useState("");
  const [orderName, setOrderName] = useState("");
  const [orderLocation, setOrderLocation] = useState("");

  useEffect(() => {
    setOrders([]);
    api.listProjects().then(async (result) => {
      setProjects(result);
      const initial = result.find((project) => project.status === "active") ?? result[0];
      if (initial) {
        setSelectedProjectId(initial.id);
        const [page, projectSummary] = await Promise.all([
          api.listWorkOrders(initial.id, { limit: 50 }),
          api.getProjectSummary(initial.id)
        ]);
        setOrders(page.items.map(fromApiWorkOrder));
        setSummary(projectSummary);
      }
    }).catch((error: Error) => setApiError(error.message)).finally(() => setLoading(false));
  }, []);

  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const projectLabel = selectedProject?.name ?? "No project selected";
  const visibleOrders = useMemo(() => orders.filter((order) => {
    const matchesText = `${order.code} ${order.activity} ${order.location} ${order.crew}`.toLowerCase().includes(search.toLowerCase());
    return matchesText && (statusFilter === "All statuses" || order.status === statusFilter);
  }), [orders, search, statusFilter]);

  async function selectProject(id: string) {
    setSelectedProjectId(id);
    setOrders([]);
    if (!id) return;
    try {
      const [page, projectSummary] = await Promise.all([api.listWorkOrders(id, { limit: 50 }), api.getProjectSummary(id)]);
      setOrders(page.items.map(fromApiWorkOrder));
      setSummary(projectSummary);
      setApiError(null);
    } catch (error) { setApiError((error as Error).message); }
  }

  async function refreshProject() {
    setLoading(true);
    try {
      const next = await api.listProjects(); setProjects(next);
      const id = next.some((project) => project.id === selectedProjectId) ? selectedProjectId : next[0]?.id ?? "";
      setSelectedProjectId(id);
      if (id) {
        const [page, projectSummary] = await Promise.all([api.listWorkOrders(id, { limit: 50 }), api.getProjectSummary(id)]);
        setOrders(page.items.map(fromApiWorkOrder));
        setSummary(projectSummary);
      } else setOrders([]);
      setApiError(null);
    } catch (error) { setApiError((error as Error).message); }
    finally { setLoading(false); }
  }

  async function createProject(event: FormEvent) {
    event.preventDefault();
    try { const project = await api.createProject({ name: projectName }); setProjects((current) => [project, ...current]); setSelectedProjectId(project.id); setOrders([]); setProjectName(""); setShowProjectForm(false); setApiError(null); }
    catch (error) { setApiError((error as Error).message); }
  }

  async function createOrder(event: FormEvent) {
    event.preventDefault();
    if (!selectedProjectId) { setApiError("Select or create a project before creating a work order."); return; }
    try {
      const created = await api.createWorkOrder(selectedProjectId, { activity: orderName, location: orderLocation });
      setOrders((current) => [fromApiWorkOrder(created), ...current]); setNotice("Work order created and saved to the project.");
    } catch (error) { setApiError((error as Error).message); return; }
    setOrderName(""); setOrderLocation(""); setShowOrderForm(false); navigateModule("Work Orders"); window.setTimeout(() => setNotice(""), 3500);
  }

  async function updateOrderQuantity(code: string, quantity: number) {
    const current = orders.find((order) => order.code === code);
    if (!selectedProjectId || !current?.id) { setApiError("Select a project before changing quantity."); return; }
    try { const updated = await api.updateWorkOrderQuantity(selectedProjectId, current.id, quantity); setOrders((all) => all.map((order) => order.code === code ? fromApiWorkOrder(updated) : order)); }
    catch (error) { setApiError((error as Error).message); }
  }

  async function commandOrder(code: string, command: "release" | "start" | "hold" | "complete" | "close" | "reopen") {
    const current = orders.find((order) => order.code === code);
    if (!selectedProjectId || !current?.id) { setApiError("Select a project before issuing a command."); return; }
    try { const updated = await api.commandWorkOrder(selectedProjectId, current.id, command); setOrders((all) => all.map((order) => order.code === code ? fromApiWorkOrder(updated) : order)); }
    catch (error) { setApiError((error as Error).message); }
  }

  async function updateOrder(code: string, status: OrderStatus) {
    const current = orders.find((order) => order.code === code);
    if (!selectedProjectId || !current?.id) {
      setApiError("Select a project before changing a work order.");
      return;
    }
    try { const updated = await api.updateWorkOrder(selectedProjectId, current.id, { status: apiStatus(status) }); setOrders((all) => all.map((order) => order.code === code ? fromApiWorkOrder(updated) : order)); }
    catch (error) { setApiError((error as Error).message); }
  }

  const pageProps: ModulePageProps = {
    projectLabel, selectedProjectId, projects, orders: visibleOrders, search, onSearch: setSearch,
    statusFilter, onStatusFilter: setStatusFilter, onStatus: updateOrder,
    onQuantity: updateOrderQuantity, onCommand: commandOrder,
    onCreateProject: () => setShowProjectForm(true), onCreateOrder: () => setShowOrderForm(true),
    settingsTab, settingsRequest, userEmail: session?.email, user: session
  };

  return <div className="min-h-screen bg-slate-100 text-slate-800 md:grid md:grid-cols-[228px_minmax(0,1fr)]">
    <Sidebar
      branding={branding}
      activeModule={activeModule}
      ordersCount={orders.length}
      session={session}
      onSelectModule={(module) => navigateModule(module)}
      onSignOut={onSignOut}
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
        onOpenProfile={() => { setSettingsTab("Profile"); setSettingsRequest((count) => count + 1); navigateModule("Settings"); }}
        onOpenAccountSettings={() => { setSettingsTab("Project configuration"); setSettingsRequest((count) => count + 1); navigateModule("Settings"); }}
        onSignOut={onSignOut}
      />
      <main className="mx-auto max-w-[1700px] px-3 py-4 sm:px-5 lg:px-6">{(apiError || notice) && <div role="status" className={`mb-3 flex items-center justify-between gap-3 rounded border px-3 py-2 text-xs ${apiError ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{apiError ?? notice}<button aria-label="Dismiss" onClick={() => { setApiError(null); setNotice(""); }}><X size={15} /></button></div>}{activeModule === "Dashboard" ? <Dashboard projectLabel={projectLabel} orders={orders} summary={summary} onStatus={updateOrder} onNavigate={navigateModule} onCreateOrder={() => setShowOrderForm(true)} onSearch={setSearch} search={search} onRefresh={() => void refreshProject()} /> : <WorkspaceRoute module={activeModule} {...pageProps} />}</main>
    </div>
    {showProjectForm && <Modal title="Create a project" onClose={() => setShowProjectForm(false)} onSubmit={createProject}><label className="grid gap-1 text-xs font-semibold text-slate-700">Project name<input autoFocus required value={projectName} onChange={(event) => setProjectName(event.target.value)} placeholder="e.g. North district utilities" className="rounded border border-slate-300 px-3 py-2 text-sm font-normal" /></label></Modal>}
    {showOrderForm && <Modal title="Create a work order" onClose={() => setShowOrderForm(false)} onSubmit={createOrder}><label className="grid gap-1 text-xs font-semibold text-slate-700">Activity<input autoFocus required value={orderName} onChange={(event) => setOrderName(event.target.value)} placeholder="Describe the work" className="rounded border border-slate-300 px-3 py-2 text-sm font-normal" /></label><label className="grid gap-1 text-xs font-semibold text-slate-700">Location / zone<input required value={orderLocation} onChange={(event) => setOrderLocation(event.target.value)} placeholder="e.g. Tower / Level 4" className="rounded border border-slate-300 px-3 py-2 text-sm font-normal" /></label></Modal>}
    {loading && <div className="fixed bottom-3 right-3 rounded border border-slate-200 bg-white px-3 py-2 text-[10px] text-slate-600 shadow">Loading project data…</div>}
  </div>;
}

function Modal({ title, onClose, onSubmit, children }: { title: string; onClose: () => void; onSubmit: (event: FormEvent) => void; children: ReactNode }) { return <div className="fixed inset-0 z-30 grid place-items-center bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form onSubmit={onSubmit} className="relative grid w-full max-w-md gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-2xl"><button type="button" aria-label="Close dialog" onClick={onClose} className="absolute right-3 top-3 grid size-8 place-items-center rounded text-slate-500 hover:bg-slate-100"><X size={17} /></button><div><p className="text-[9px] font-bold tracking-widest text-blue-700">PROJECT OPERATIONS</p><h2 className="mt-1 font-display text-xl font-extrabold text-[#173b63]">{title}</h2><p className="mt-1 text-xs text-slate-500">Enter the details to continue.</p></div>{children}<div className="flex justify-end gap-2"><button type="button" className={secondaryButtonClass} onClick={onClose}>Cancel</button><button type="submit" className={primaryButtonClass}><Check size={14} />Create</button></div></form></div>; }
