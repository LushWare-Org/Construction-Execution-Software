import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

export function HelpSupport(props: ModulePageProps) {
  return <DatabaseModule {...props} module="help" title="Help & Support" description="Workspace guidance and support information." />;
}
