import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import type { ModulePageProps } from "./modules/types";

const sections: SectionConfig[] = [
  {
    entity: "cost_items",
    columns: ["cost_code", "category", "budget", "committed", "actual"],
    totals: ["budget", "committed", "actual"]
  }
];

export function CostControl(props: ModulePageProps) {
  return <EntityPage {...props} title="Cost Control" description="Budgets, commitments, actuals and forecasts." sections={sections} />;
}
