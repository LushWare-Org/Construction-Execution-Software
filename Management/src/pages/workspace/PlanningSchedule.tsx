import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

export function PlanningSchedule(props: ModulePageProps) {
  return <DatabaseModule {...props} module="planning" title="Planning & Schedule" description="Sequencing, baselines, look-ahead and resource loading." />;
}
