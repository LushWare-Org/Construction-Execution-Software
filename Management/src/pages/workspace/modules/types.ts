import type { Project } from "../../../lib/api";
import type { AuthUser } from "../../../lib/auth";

export type ModuleName =
  | "Dashboard" | "Projects" | "Company & Project Setup" | "WBS & Work Packages" | "Planning & Schedule" | "Work Orders" | "Daily Logs"
  | "Materials & Procurement" | "Workforce" | "Equipment" | "Cost Control"
  | "Quality & Inspections" | "Site Coordination" | "Progress & Performance" | "Reports"
  | "Settings" | "Help & Support";

export type OrderStatus = "Ready" | "In progress" | "Blocked" | "Complete";

export interface WorkOrder {
  id?: string;
  code: string;
  activity: string;
  location: string;
  crew: string;
  planned: string;
  actual: string;
  status: OrderStatus;
  updatedAt?: string;
}

export interface ModulePageProps {
  projectLabel: string;
  selectedProjectId: string;
  projects: Project[];
  orders: WorkOrder[];
  search: string;
  onSearch: (value: string) => void;
  statusFilter: string;
  onStatusFilter: (value: string) => void;
  onStatus: (code: string, status: OrderStatus) => void;
  onQuantity: (code: string, quantity: number) => void;
  onCommand: (code: string, command: "release" | "start" | "hold" | "complete" | "close" | "reopen") => void;
  onCreateProject: () => void;
  onCreateOrder: () => void;
  settingsTab?: string;
  settingsRequest?: number;
  userEmail?: string;
  user?: AuthUser | null;
}
