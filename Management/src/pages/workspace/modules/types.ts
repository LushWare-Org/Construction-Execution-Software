import type { Project, ProjectAccess, ProjectSummary, WorkOrder as ApiWorkOrder } from "../../../lib/api";
import type { AuthUser } from "../../../lib/auth";

export type ModuleName =
  | "Dashboard" | "Projects" | "Company & Project Setup" | "WBS & Work Packages" | "Planning & Schedule" | "Work Orders" | "Daily Logs"
  | "Materials & Procurement" | "Workforce" | "Equipment" | "Cost Control"
  | "Quality & Inspections" | "Site Coordination" | "Progress & Performance" | "Reports"
  | "Settings" | "Help & Support";

export type OrderStatus = "Ready" | "In progress" | "Blocked" | "Complete";
export type OrderCommand = "release" | "start" | "hold" | "complete" | "reopen";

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
  plannedQuantity?: number | null;
  actualQuantity?: number;
  raw?: ApiWorkOrder;
}

export type Can = (permission: string) => boolean;

export interface ModulePageProps {
  projectLabel: string;
  selectedProjectId: string;
  projects: Project[];
  orders: WorkOrder[];
  search: string;
  onSearch: (value: string) => void;
  statusFilter: string;
  onStatusFilter: (value: string) => void;
  onQuantity: (code: string, quantity: number) => void;
  onCommand: (code: string, command: OrderCommand) => void;
  onCreateProject: () => void;
  onCreateOrder: () => void;
  onEditOrder: (order: WorkOrder) => void;
  onSelectProject: (projectId: string) => void;
  onUpdateProject: (projectId: string, input: Partial<Pick<Project, "name" | "status">>) => Promise<void>;
  onNavigate: (module: ModuleName) => void;
  onRefresh: () => void;
  can: Can;
  access: ProjectAccess | null;
  summary: ProjectSummary | null;
  settingsTab?: string;
  settingsRequest?: number;
  userEmail?: string;
  previewJob?: string | null;
  onPreviewJob?: (job: { key: string; name: string; permissions: string[] } | null) => void;
  user?: AuthUser | null;
}
