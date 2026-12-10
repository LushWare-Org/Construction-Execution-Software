import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

export function Reports(props: ModulePageProps) {
  return <DatabaseModule {...props} module="reports" title="Reports" description="Operational reports and exports." />;
}
