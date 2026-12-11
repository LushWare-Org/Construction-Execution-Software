import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [
  {
    entity: "wbs_packages",
    columns: ["code", "discipline", "area", "budget", "start_date", "end_date"],
    totals: ["budget"]
  }
];

export function WbsWorkPackages(props: ModulePageProps) {
  return <EntityPage {...props} title="WBS & Work Packages" description="Scope hierarchy, work areas and package readiness." sections={sections} />;
}
