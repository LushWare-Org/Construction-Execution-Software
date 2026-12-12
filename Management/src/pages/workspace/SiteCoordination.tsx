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
  return <EntityPage {...props} title="Site Coordination" description="Site issues, RFIs and actions. Link an RFI to a work order under Work Orders → Constraints and the work order stays blocked until the RFI is answered." sections={sections} />;
}
