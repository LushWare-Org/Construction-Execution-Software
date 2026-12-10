import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

export function Equipment(props: ModulePageProps) {
  return <DatabaseModule {...props} module="equipment" title="Equipment" description="Plant allocation, utilization and maintenance." />;
}
