import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

export function QualityInspections(props: ModulePageProps) {
  return <DatabaseModule {...props} module="quality" title="Quality & Inspections" description="Inspections, defects and quality approvals." />;
}
