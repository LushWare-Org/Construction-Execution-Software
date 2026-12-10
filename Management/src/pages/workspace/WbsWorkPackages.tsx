import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

export function WbsWorkPackages(props: ModulePageProps) {
  return <DatabaseModule {...props} module="wbs" title="WBS & Work Packages" description="Scope hierarchy, work areas and package readiness." />;
}
