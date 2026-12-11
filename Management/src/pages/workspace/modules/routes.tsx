import type { ReactNode } from "react";
import type { ModulePageProps } from "./types";
import { Projects } from "../Projects";
import { CompanyProjectSetup } from "../CompanyProjectSetup";
import { WorkOrders } from "../WorkOrders";
import { DailyLogs } from "../DailyLogs";
import { WbsWorkPackages } from "../WbsWorkPackages";
import { PlanningSchedule } from "../PlanningSchedule";
import { MaterialsProcurement } from "../MaterialsProcurement";
import { Workforce } from "../Workforce";
import { Equipment } from "../Equipment";
import { CostControl } from "../CostControl";
import { QualityInspections } from "../QualityInspections";
import { SiteCoordination } from "../SiteCoordination";
import { ProgressPerformance } from "../ProgressPerformance";
import { HelpSupport } from "../HelpSupport";
import { Reports } from "../Reports";
import { Settings } from "../Settings";
import type { ModuleName } from "./types";

export function WorkspaceRoute({ module, ...props }: ModulePageProps & { module: Exclude<ModuleName, "Dashboard"> }) {
  let page: ReactNode;
  switch (module) {
    case "Projects": page = <Projects {...props} />; break;
    case "Company & Project Setup": page = <CompanyProjectSetup {...props} />; break;
    case "WBS & Work Packages": page = <WbsWorkPackages {...props} />; break;
    case "Planning & Schedule": page = <PlanningSchedule {...props} />; break;
    case "Work Orders": page = <WorkOrders {...props} />; break;
    case "Daily Logs": page = <DailyLogs {...props} />; break;
    case "Materials & Procurement": page = <MaterialsProcurement {...props} />; break;
    case "Workforce": page = <Workforce {...props} />; break;
    case "Equipment": page = <Equipment {...props} />; break;
    case "Cost Control": page = <CostControl {...props} />; break;
    case "Quality & Inspections": page = <QualityInspections {...props} />; break;
    case "Site Coordination": page = <SiteCoordination {...props} />; break;
    case "Progress & Performance": page = <ProgressPerformance {...props} />; break;
    case "Reports": page = <Reports {...props} />; break;
    case "Settings": page = <Settings {...props} />; break;
    case "Help & Support": page = <HelpSupport {...props} />; break;
  }

  return page;
}
