import type { Can, ModuleName } from "./types";

export type FeatureAction = "view" | "create" | "edit" | "delete" | "approve";

export interface FeaturePart { resource: string; label: string; actions: FeatureAction[]; company?: boolean; linked?: boolean }
export interface FeatureTab { key: string; label: string; see: string[]; parts: FeaturePart[]; show?: string; subs?: FeatureTab[]; note?: string; fullOnly?: boolean }
export interface FeaturePage { module: ModuleName; tabs: FeatureTab[]; alwaysOpen?: boolean; note?: string; levelsOnly?: boolean }

const part = (resource: string, label: string, actions: FeatureAction[], company?: boolean): FeaturePart => ({ resource, label, actions, ...(company ? { company } : {}) });
const also = (resource: string, label: string, actions: FeatureAction[]): FeaturePart => ({ resource, label, actions, linked: true });
const tab = (key: string, see: string[], parts: FeaturePart[] = [], extra: Partial<FeatureTab> = {}): FeatureTab => ({ key, label: key, see, parts, ...extra });

export const featureCatalog: FeaturePage[] = [
  { module: "Dashboard", levelsOnly: true, tabs: [
    tab("Numbers", [], [], { label: "Numbers at the top", show: "dash_numbers.view" }),
    tab("Needs you", [], [], { show: "dash_needs.view", fullOnly: true }),
    tab("Start something", [], [], { show: "dash_start.view", fullOnly: true }),
    tab("Getting started", [], [], { label: "Getting started guide", show: "dash_tour.view" }),
    tab("Get ready", [], [], { label: "Get this project ready", show: "dash_setup.view", fullOnly: true }),
    tab("Next 7 days", ["schedule_activities.view"], [], { label: "What can start in the next 7 days", show: "dash_readiness.view" }),
    tab("Status", [], [], { label: "Work order status", show: "dash_status.view" }),
    tab("Money", ["cost_items.view"], [], { show: "dash_money.view" }),
    tab("Open work orders", [], [], { show: "dash_orders.view" })
  ] },
  { module: "Work Orders", tabs: [
    tab("All work orders", ["work_orders.view"], [part("work_orders", "Work orders", ["view", "create", "edit", "approve"]), also("daily_logs", "Daily report from a work order", ["create"])]),
    tab("What is stopping work", ["work_orders.view"], [], { show: "work_constraints.view" })
  ] },
  { module: "Daily Logs", tabs: [
    tab("Daily reports", ["daily_logs.view"], [part("daily_logs", "Daily reports", ["view", "create", "edit", "approve"]), part("attachments", "Photos", ["create"])])
  ] },
  { module: "Quality & Inspections", tabs: [
    tab("Inspections", ["inspections.view"], [part("inspections", "Inspections", ["view", "create", "edit", "delete"])])
  ] },
  { module: "Site Coordination", tabs: [
    tab("Site issues", ["site_issues.view"], [part("site_issues", "Site issues", ["view", "create", "edit", "delete"])])
  ] },
  { module: "Planning & Schedule", tabs: [
    tab("Activities", ["schedule_activities.view"], [part("schedule_activities", "Activities", ["view", "create", "edit", "delete", "approve"])]),
    tab("Timeline", ["schedule_activities.view"], [also("schedule_activities", "Save a baseline", ["approve"])], { show: "schedule_timeline.view" }),
    tab("Order of work", ["schedule_activities.view"], [also("schedule_activities", "Apply a standard sequence", ["create"])], { show: "schedule_links.view" })
  ] },
  { module: "WBS & Work Packages", tabs: [
    tab("WBS", ["wbs_nodes.view"], [part("wbs_nodes", "Work packages", ["view", "create", "edit", "delete"]), also("schedule_activities", "Activities in a package", ["create", "edit"]), also("attachments", "Attach files", ["create"])], { label: "Work packages" }),
    tab("Locations", ["locations.view"], [part("locations", "Locations", ["view", "create", "edit", "delete"])]),
    tab("BOQ", ["boq.view"], [part("boq", "Bill of Quantities", ["view", "create", "edit", "delete"])], { label: "Bill of Quantities" })
  ] },
  { module: "Projects", alwaysOpen: true, note: "Everyone sees the projects they are on. Only company admins make new projects.", tabs: [tab("Projects", [])] },
  { module: "Materials & Procurement", tabs: [
    tab("Requirements", ["material_requirements.view"], [part("material_requirements", "Material needs", ["view"])], { label: "What to order", subs: [
      tab("Order plan", ["material_requirements.view"], [also("requisitions", "Request materials from the plan", ["create", "edit"]), part("procurement_escalations", "Told by email when someone misses a material deadline", ["view"])], { show: "material_order_plan.view" }),
      tab("Material needs", ["material_requirements.view"], [part("material_requirements", "Material needs", ["create", "delete"])], { show: "material_needs_list.view" })
    ] }),
    tab("Requisitions", ["requisitions.view"], [part("requisitions", "Requests", ["view", "create", "edit", "approve"]), also("purchase_orders", "Make a purchase order from a request", ["create"])], { label: "Requests" }),
    tab("Purchase orders", ["purchase_orders.view"], [part("purchase_orders", "Purchase orders", ["view", "create", "edit", "approve"]), also("goods_receipts", "Record a delivery", ["create"])]),
    tab("Goods receipts", ["goods_receipts.view"], [part("goods_receipts", "Deliveries", ["view", "create", "edit", "approve"])], { label: "Deliveries" }),
    tab("Invoices", ["supplier_invoices.view"], [part("supplier_invoices", "Supplier invoices", ["view", "create", "edit", "approve"])]),
    tab("Returns", ["supplier_returns.view"], [part("supplier_returns", "Returns to supplier", ["view", "create", "edit"])], { label: "Returns" }),
    tab("Supplier report card", ["purchase_orders.view"], [], { label: "Supplier rating" }),
    tab("Stock", ["stock.view"], [part("stock", "Stock", ["view", "edit"]), part("stores", "Stores", ["view", "create"])]),
    tab("Subcontracts", ["subcontracts.view"], [part("subcontracts", "Subcontracts", ["view", "create", "edit", "approve"])])
  ] },
  { module: "Cost Control", tabs: [
    tab("Overview", ["cost_items.view"], [part("cost_items", "Costs and budget", ["view"])]),
    tab("Budget", ["cost_items.view"], [part("cost_items", "Budget lines", ["edit", "delete"])], { show: "cost_budget.view" }),
    tab("Money promised", ["cost_items.view"], [], { show: "cost_committed.view" }),
    tab("Money spent", ["cost_items.view"], [], { show: "cost_spent.view" }),
    tab("Rates", ["labour_rates.view", "equipment_rates.view"], [
      part("labour_rates", "Labour rates", ["view"]), part("equipment_rates", "Machine rates", ["view"]),
      part("labour_rates", "Labour rates", ["create"], true), part("equipment_rates", "Machine rates", ["create"], true),
      also("daily_logs", "Add missing costs for approved hours", ["approve"])
    ], { note: "Adding or changing rates is for company admins." })
  ] },
  { module: "Workforce", tabs: [
    tab("Timesheets", ["timesheets.view"], [part("timesheets", "Timesheets", ["view", "edit", "approve"])]),
    tab("People on this project", ["project_assignments.view"], [also("project_assignments", "Add or remove people", ["create"])], { show: "workforce_people.view" })
  ] },
  { module: "Equipment", tabs: [
    tab("Plant on project", ["project_assignments.view"], [also("project_assignments", "Add or remove machines", ["create"])], { show: "equipment_plant.view", label: "On this project" }),
    tab("Maintenance", ["service_records.view"], [part("service_records", "Services and repairs", ["view", "create", "edit", "delete"])])
  ] },
  { module: "Progress & Performance", tabs: [tab("Progress", ["work_orders.view"], [], { show: "progress_page.view" })] },
  { module: "Reports", tabs: [tab("Reports", ["projects.view"], [part("projects", "Project", ["view"])])] },
  { module: "Company & Project Setup", tabs: [
    tab("All lists", ["company_resources.view"], [part("company_resources", "Company lists", ["view", "create", "edit", "delete"], true)], {
      note: "People, machines, materials, suppliers and cost codes are company lists. Only company admins see and change them."
    }),
    tab("On this project", ["project_assignments.view"], [part("project_assignments", "People and machines on this project", ["view", "create", "delete"]), also("project_memberships", "Give a person a login and job here", ["create", "edit", "delete"])])
  ] },
  { module: "Settings", alwaysOpen: true, tabs: [
    tab("Profile", [], [], { label: "My profile", note: "Everyone has this." }),
    tab("Project configuration", ["projects.view"], [], { label: "Project details", show: "project_details.view" }),
    tab("Project team", [], [part("project_memberships", "Who can log in, and their job", ["view", "create", "edit", "delete"])]),
    tab("Company", [], [], { label: "Company details", note: "Company admins only." }),
    tab("Users", [], [], { label: "Company logins", note: "Company admins only." }),
    tab("Jobs", [], [], { label: "Jobs & permissions", note: "Company admins only." }),
    tab("Work sequences", ["projects.view"], [], { label: "Work templates", show: "work_templates.view", note: "Only company admins change them." }),
    tab("Roles & permissions", ["projects.view"], [], { label: "Who does what", show: "job_guide.view" })
  ] },
  { module: "Help & Support", alwaysOpen: true, note: "Everyone has Help.", tabs: [
    tab("Guides", [], [], { label: "How-to guides" }), tab("Ask for help", [])
  ] }
];

const byModule = new Map(featureCatalog.map((page) => [page.module, page]));

export function canSeeTab(item: FeatureTab, can: Can) {
  return (item.see.length === 0 || item.see.some((permission) => can(permission))) && (!item.show || can(item.show));
}

export function allowedTabs(module: ModuleName, can: Can): string[] {
  return (byModule.get(module)?.tabs ?? []).filter((item) => canSeeTab(item, can)).map((item) => item.key);
}

export function allowedSubTabs(module: ModuleName, tabKey: string, can: Can): string[] {
  return (byModule.get(module)?.tabs.find((item) => item.key === tabKey)?.subs ?? []).filter((item) => canSeeTab(item, can)).map((item) => item.key);
}

export function canOpenModule(module: ModuleName, can: Can) {
  const page = byModule.get(module);
  return !page || page.alwaysOpen === true || page.tabs.some((item) => canSeeTab(item, can));
}
