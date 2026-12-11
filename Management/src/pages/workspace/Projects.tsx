import { useMemo } from "react";
import { Activity, CheckCircle2, Clock3, FolderKanban } from "lucide-react";
import { DataTable, MetricCompact, ModuleFrame, Panel, SearchToolbar } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

export function Projects({ projects, projectLabel, search, onSearch, onCreateProject }: ModulePageProps) {
  const rows = projects.map((project) => [project.name, new Date(project.created_at).toLocaleDateString(), new Date(project.updated_at).toLocaleDateString(), project.status.replaceAll("_", " ")]);
  const filtered = useMemo(() => rows.filter((row) => row.join(" ").toLowerCase().includes(search.toLowerCase())), [rows, search]);
  return <ModuleFrame title="Projects" description="Project register, delivery status and ownership." projectLabel={projectLabel} action="New project" onAction={onCreateProject} connected>
    <div className="grid gap-2 sm:grid-cols-4"><MetricCompact label="All projects" value={`${rows.length}`} icon={FolderKanban} /><MetricCompact label="Active" value={`${projects.filter((project) => project.status === "active").length}`} icon={Activity} /><MetricCompact label="Completed" value={`${projects.filter((project) => project.status === "completed").length}`} icon={CheckCircle2} /><MetricCompact label="On hold" value={`${projects.filter((project) => project.status === "on_hold").length}`} icon={Clock3} /></div>
    <Panel title="Project Register" icon={FolderKanban}><div className="p-3"><SearchToolbar value={search} onChange={onSearch} placeholder="Search projects…" /></div><DataTable columns={["Project name", "Created", "Updated", "Status"]} rows={filtered} empty="No projects match your search." /></Panel>
  </ModuleFrame>;
}
