import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

export function SiteCoordination(props: ModulePageProps) {
  return <DatabaseModule {...props} module="coordination" title="Site Coordination" description="Site issues, requests and coordination actions." />;
}
