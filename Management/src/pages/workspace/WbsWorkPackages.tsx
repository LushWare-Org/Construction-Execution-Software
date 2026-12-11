import { ProjectTrees } from "./CompanyProjectSetup";
import { ModuleFrame } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

export function WbsWorkPackages(props: ModulePageProps) {
  return <ModuleFrame title="WBS & Work Packages" description="Scope hierarchy and project locations." projectLabel={props.projectLabel}>
    <ProjectTrees projectId={props.selectedProjectId} />
  </ModuleFrame>;
}
