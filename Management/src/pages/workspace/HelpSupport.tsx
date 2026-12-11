import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [
  {
    entity: "support_requests",
    columns: ["category", "priority", "contact"]
  }
];

export function HelpSupport(props: ModulePageProps) {
  return <EntityPage {...props} title="Help & Support" description="Support requests from the project team." sections={sections} />;
}
