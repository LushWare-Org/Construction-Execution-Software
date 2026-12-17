import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import { useRefs } from "./modules/refs";
import type { ModulePageProps } from "./modules/types";

const siteRoles = ["Project manager", "Site manager", "Site engineer", "Foreman", "Quantity surveyor", "HSE officer", "Store keeper", "MEP coordinator"];
const outsideParties = ["Client", "Design consultant", "Architect", "Structural engineer", "Utility company", "Municipal council"];

export function SiteCoordination(props: ModulePageProps) {
  const refs = useRefs(props.selectedProjectId, ["members", "subcontractors"]);
  const team = refs.options("members").map((option) => option.label);
  const subcontractors = refs.options("subcontractors", true).map((option) => option.label);
  const raisedBy = [...new Set([...team, ...siteRoles])];
  const assignedTo = [...new Set([...team, ...siteRoles, ...outsideParties, ...subcontractors])];
  const sections: SectionConfig[] = [{
    entity: "site_issues",
    columns: ["type", "priority", "raised_by", "assigned_to", "due_date"],
    suggestions: { raised_by: raisedBy, assigned_to: assignedTo }
  }];
  return <EntityPage {...props} title="Site issues" description="Problems and questions from site, and the actions to fix them. Link a question to a work order (Work orders → What is stopping work) and it stays blocked until the question is answered." sections={sections} />;
}
