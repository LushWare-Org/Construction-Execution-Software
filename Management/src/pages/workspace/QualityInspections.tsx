import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [
  {
    entity: "inspections",
    columns: ["inspection_type", "location", "inspector", "inspection_date", "defects"],
    totals: ["defects"]
  }
];

export function QualityInspections(props: ModulePageProps) {
  return <EntityPage {...props} title="Quality & Inspections" description="Inspections, defects and quality approvals." sections={sections} />;
}
