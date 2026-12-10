import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

export function ProgressPerformance(props: ModulePageProps) {
  return <DatabaseModule {...props} module="progress" title="Progress & Performance" description="Production quantities and project performance." />;
}
