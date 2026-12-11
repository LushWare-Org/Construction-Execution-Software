import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [
  {
    entity: "equipment",
    columns: ["asset_tag", "category", "operator", "hours_used", "next_service", "daily_rate"],
    totals: ["hours_used", "daily_rate"]
  },
  {
    entity: "service_records",
    columns: ["service_date", "service_type", "performed_by", "cost"],
    totals: ["cost"]
  }
];

export function Equipment(props: ModulePageProps) {
  return <EntityPage {...props} title="Equipment" description="Plant register, utilization and maintenance." sections={sections} />;
}
