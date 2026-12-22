import type { ModuleName } from "./types";

export const moduleRoutes: Record<ModuleName, string> = {
  Dashboard: "/",
  Projects: "/projects",
  "Company & Project Setup": "/company-project-setup",
  "WBS & Work Packages": "/wbs-work-packages",
  "Planning & Schedule": "/planning-schedule",
  "Work Orders": "/work-orders",
  "Daily Logs": "/daily-logs",
  "Materials & Procurement": "/materials-procurement",
  Workforce: "/workforce",
  Equipment: "/equipment",
  "Cost Control": "/cost-control",
  "Quality & Inspections": "/quality-inspections",
  "Site Coordination": "/site-coordination",
  "Progress & Performance": "/progress-performance",
  Reports: "/reports",
  Settings: "/settings",
  "Help & Support": "/help-support"
};

export const moduleTitles: Record<ModuleName, string> = {
  Dashboard: "My work today",
  Projects: "Projects",
  "Company & Project Setup": "Company lists",
  "WBS & Work Packages": "Work breakdown",
  "Planning & Schedule": "Schedule",
  "Work Orders": "Work orders",
  "Daily Logs": "Daily reports",
  "Materials & Procurement": "Materials",
  Workforce: "Labour & timesheets",
  Equipment: "Machines & equipment",
  "Cost Control": "Costs & budget",
  "Quality & Inspections": "Inspections",
  "Site Coordination": "Site issues",
  "Progress & Performance": "Progress",
  Reports: "Reports",
  Settings: "Settings",
  "Help & Support": "Help"
};

const moduleByRoute = new Map(
  (Object.entries(moduleRoutes) as [ModuleName, string][]).map(([module, route]) => [route, module])
);

export function moduleFromPath(pathname: string): ModuleName {
  return moduleByRoute.get(pathname.replace(/\/+$/, "") || "/") ?? "Dashboard";
}
