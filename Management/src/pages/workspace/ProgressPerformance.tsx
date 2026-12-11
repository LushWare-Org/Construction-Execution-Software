import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [
  {
    entity: "progress_entries",
    columns: ["report_date", "wbs_code", "planned_qty", "actual_qty", "unit", "percent_complete"]
  }
];

export function ProgressPerformance(props: ModulePageProps) {
  return <EntityPage {...props} title="Progress & Performance" description="Production quantities and project performance." sections={sections} />;
}
