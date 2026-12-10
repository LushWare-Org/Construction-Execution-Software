import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

export function MaterialsProcurement(props: ModulePageProps) {
  return <DatabaseModule {...props} module="procurement" title="Materials & Procurement" description="Inventory, purchasing and delivery tracking." />;
}
