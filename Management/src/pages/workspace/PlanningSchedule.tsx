import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [
  {
    entity: "schedule_activities",
    columns: ["wbs_package_id", "start_date", "finish_date", "percent_complete", "responsible"]
  }
];

export function PlanningSchedule(props: ModulePageProps) {
  return <EntityPage {...props} title="Planning & Schedule" description="Sequencing, baselines, look-ahead and resource loading." sections={sections} />;
}
