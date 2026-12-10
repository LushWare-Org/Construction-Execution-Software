import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

export function CostControl(props: ModulePageProps) {
  return <DatabaseModule {...props} module="cost" title="Cost Control" description="Budgets, commitments, actuals and forecasts." />;
}
