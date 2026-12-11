import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [
  {
    entity: "site_issues",
    columns: ["type", "priority", "raised_by", "assigned_to", "due_date"]
  }
];

export function SiteCoordination(props: ModulePageProps) {
  return <EntityPage {...props} title="Site Coordination" description="Site issues, requests and coordination actions." sections={sections} />;
}
