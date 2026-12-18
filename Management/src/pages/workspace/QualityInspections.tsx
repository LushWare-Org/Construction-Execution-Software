import { AlertTriangle, CalendarClock, CalendarX, Percent } from "lucide-react";
import type { EntityRecord } from "../../lib/api";
import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig, SectionStat } from "./entity/EntitySection";
import { today } from "./modules/components";
import { useRefs } from "./modules/refs";
import type { ModulePageProps } from "./modules/types";

function inspectionStats(rows: EntityRecord[]): SectionStat[] {
  const now = today();
  const dateOf = (row: EntityRecord) => String(row.inspection_date ?? "").slice(0, 10);
  const scheduled = rows.filter((row) => row.status === "Scheduled");
  const overdue = scheduled.filter((row) => dateOf(row) && dateOf(row) < now).length;
  const passed = rows.filter((row) => row.status === "Passed").length;
  const failed = rows.filter((row) => row.status === "Failed" || row.status === "Re-inspection").length;
  const decided = passed + failed;
  const defects = (list: EntityRecord[]) => list.reduce((sum, row) => sum + (Number(row.defects) || 0), 0);
  const openDefects = defects(rows.filter((row) => row.status !== "Passed"));
  return [
    { label: "Coming up", value: String(scheduled.length - overdue), icon: CalendarClock },
    { label: "Overdue", value: String(overdue), icon: CalendarX, tone: overdue ? "red" : undefined },
    { label: "Pass rate", value: decided ? `${Math.round((passed / decided) * 100)}%` : "—", icon: Percent, tone: decided && passed / decided < 0.8 ? "amber" : "green" },
    { label: "Open defects", value: `${openDefects} of ${defects(rows)}`, icon: AlertTriangle, tone: openDefects ? "amber" : undefined }
  ];
}

export function QualityInspections(props: ModulePageProps) {
  const refs = useRefs(props.selectedProjectId, ["locations", "members"]);
  const sections: SectionConfig[] = [{
    entity: "inspections",
    columns: ["inspection_type", "location", "inspector", "inspection_date", "defects"],
    stats: inspectionStats,
    suggestions: { location: refs.options("locations").map((option) => option.label), inspector: refs.options("members").map((option) => option.label) }
  }];
  return <EntityPage {...props} title="Inspections" description="Checks on site, their results and any defects found." sections={sections} />;
}
