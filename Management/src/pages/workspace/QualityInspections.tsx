import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import { useRefs } from "./modules/refs";
import type { ModulePageProps } from "./modules/types";

export function QualityInspections(props: ModulePageProps) {
  const refs = useRefs(props.selectedProjectId, ["locations", "members"]);
  const sections: SectionConfig[] = [{
    entity: "inspections",
    columns: ["inspection_type", "location", "inspector", "inspection_date", "defects"],
    totals: ["defects"],
    suggestions: { location: refs.options("locations").map((option) => option.label), inspector: refs.options("members").map((option) => option.label) }
  }];
  return <EntityPage {...props} title="Quality & Inspections" description="Inspections, defects and results. Link a hold point to its work order under Work Orders → Constraints and the work order stays blocked until the inspection passes." sections={sections} />;
}
