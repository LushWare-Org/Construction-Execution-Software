import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [
  {
    entity: "crews",
    columns: ["trade", "headcount", "supervisor", "area", "daily_cost"],
    totals: ["headcount", "daily_cost"]
  },
  {
    entity: "attendance",
    columns: ["attendance_date", "present", "absent", "hours"],
    totals: ["present", "absent", "hours"]
  }
];

export function Workforce(props: ModulePageProps) {
  return <EntityPage {...props} title="Workforce" description="Crews, daily attendance and labour cost." sections={sections} />;
}
