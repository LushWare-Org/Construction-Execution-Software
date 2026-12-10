import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

export function Workforce(props: ModulePageProps) {
  return <DatabaseModule {...props} module="workforce" title="Workforce" description="Crew assignments, attendance and timesheets." />;
}
