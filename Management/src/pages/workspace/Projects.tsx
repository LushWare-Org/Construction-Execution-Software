import { useState, type FormEvent } from "react";
import { Activity, CheckCircle2, Clock3, FolderKanban, Pencil } from "lucide-react";
import type { Project, ProjectStatus } from "../../lib/api";
import { Dialog, Empty, iconButtonClass, Req, MetricCompact, ModuleFrame, Pagination, Panel, Pill, Select, TableToolbar, day, inputClass, labelClass, linkButtonClass, tdClass, thClass, useAction, usePage } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

const statuses: Array<{ value: ProjectStatus; label: string }> = [
  { value: "planning", label: "Planning" }, { value: "active", label: "Active" }, { value: "on_hold", label: "On hold" },
  { value: "completed", label: "Completed" }, { value: "cancelled", label: "Cancelled" }
];
const statusLabel = (status: ProjectStatus) => statuses.find((item) => item.value === status)?.label ?? status;

export function Projects({ projects, projectLabel, search, onSearch, onCreateProject, selectedProjectId, onSelectProject, onUpdateProject, onNavigate }: ModulePageProps) {
  const [editing, setEditing] = useState<Project | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const filtered = projects.filter((project) => (!statusFilter || project.status === statusFilter) && `${project.name} ${project.status}`.toLowerCase().includes(search.toLowerCase()));
  const count = (status: ProjectStatus) => projects.filter((project) => project.status === status).length;
  const { rows, ...paging } = usePage(filtered, search);
  return <ModuleFrame title="Projects" description="Click a project to work on it." projectLabel={projectLabel} action="New project" onAction={onCreateProject}>
    <div className="grid gap-2 sm:grid-cols-4">
      <MetricCompact label="All projects" value={`${projects.length}`} icon={FolderKanban} />
      <MetricCompact label="Active" value={`${count("active")}`} icon={Activity} tone="green" />
      <MetricCompact label="Completed" value={`${count("completed")}`} icon={CheckCircle2} />
      <MetricCompact label="On hold" value={`${count("on_hold")}`} icon={Clock3} tone={count("on_hold") ? "amber" : undefined} />
    </div>
    <Panel title="Project register" icon={FolderKanban}>
      <div className="p-3"><TableToolbar search={search} onSearch={onSearch} placeholder="Search projects…" filterValue={statusFilter} onFilterChange={setStatusFilter} filterOptions={statuses} filterLabel="All statuses" /></div>
      {filtered.length === 0 ? <Empty>No projects match your search.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[640px] border-collapse text-left">
        <thead><tr>{["Project", "Status", "Created", "Last updated", "Actions"].map((heading) => <th key={heading} className={`${thClass} ${heading === "Actions" ? "text-right" : ""}`}>{heading}</th>)}</tr></thead>
        <tbody>{rows.map((project) => {
          const current = project.id === selectedProjectId;
          return <tr key={project.id} className={`cursor-pointer border-t border-slate-100 ${current ? "bg-blue-50" : "hover:bg-slate-50"}`} onClick={() => { if (!current) onSelectProject(project.id); }}>
            <td className={tdClass}><strong className="text-slate-800">{project.name}</strong>{current && <small className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">Current</small>}</td>
            <td className={tdClass}><Pill tone={project.status === "active" ? "green" : project.status === "on_hold" ? "amber" : undefined}>{statusLabel(project.status)}</Pill></td>
            <td className={tdClass}>{day(project.created_at)}</td>
            <td className={tdClass}>{day(project.updated_at)}</td>
            <td className={`${tdClass} text-right`}><div className="flex items-center justify-end gap-3">
              {current ? <button type="button" className={linkButtonClass} onClick={(event) => { event.stopPropagation(); onNavigate("Dashboard"); }}>Open dashboard</button> : <button type="button" className={linkButtonClass} onClick={(event) => { event.stopPropagation(); onSelectProject(project.id); }}>Work on this</button>}
              <button type="button" className={iconButtonClass} title="Edit" aria-label="Edit" onClick={(event) => { event.stopPropagation(); setEditing(project); }}><Pencil size={15} /></button>
            </div></td>
          </tr>;
        })}</tbody>
      </table></div>}
      <Pagination {...paging} />
    </Panel>
    {editing && <EditProjectDialog project={editing} onClose={() => setEditing(null)} onSave={async (input) => { await onUpdateProject(editing.id, input); setEditing(null); }} />}
  </ModuleFrame>;
}

function EditProjectDialog({ project, onClose, onSave }: { project: Project; onClose: () => void; onSave: (input: { name: string; status: ProjectStatus }) => Promise<void> }) {
  const [name, setName] = useState(project.name);
  const [status, setStatus] = useState<ProjectStatus>(project.status);
  const action = useAction();
  async function submit(event: FormEvent) {
    event.preventDefault();
    await action.run(() => onSave({ name: name.trim(), status }));
  }
  return <Dialog title={`Edit ${project.name}`} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <label className={labelClass}><span>Project name<Req /></span><input required value={name} onChange={(event) => setName(event.target.value)} className={inputClass} /></label>
    <label className={labelClass}>Status<Select value={status} onChange={(value) => setStatus(value as ProjectStatus)} options={statuses} /></label>
  </Dialog>;
}
