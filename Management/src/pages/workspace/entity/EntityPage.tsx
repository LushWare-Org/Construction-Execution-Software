import { useState, type ReactNode } from "react";
import { Database } from "lucide-react";
import { ENTITIES } from "@cems/entities";
import type { EntityRecord } from "../../../lib/api";
import { ModuleFrame, Panel, TabBar, useRemembered } from "../modules/components";
import type { ModulePageProps } from "../modules/types";
import { EntitySection, type SectionConfig } from "./EntitySection";
import { HistoryPanel } from "./HistoryPanel";

const HISTORY_TAB = "Change history";

export function EntityPage({ title, description, sections, projectLabel, selectedProjectId, can, children }: Pick<ModulePageProps, "projectLabel" | "selectedProjectId"> & Partial<Pick<ModulePageProps, "can">> & {
  title: string;
  description?: string;
  sections: SectionConfig[];
  children?: ReactNode;
}) {
  const [activeTab, setActiveTab] = useRemembered<string>(`tab.${title}`, ENTITIES[sections[0].entity].title);
  const [editing, setEditing] = useState<EntityRecord | "new" | null>(null);
  const showHistory = activeTab === HISTORY_TAB;
  const section = sections.find((item) => ENTITIES[item.entity].title === activeTab) ?? sections[0];
  const definition = ENTITIES[section.entity];

  function select(tab: string) {
    setActiveTab(tab);
    setEditing(null);
  }

  return <ModuleFrame title={title} description={description} projectLabel={projectLabel}
    action={selectedProjectId && !showHistory && (!can || can(`${section.entity}.create`)) ? `Add ${definition.recordLabel}` : undefined} onAction={() => setEditing("new")}>
    <div className="rounded-md border border-slate-200 bg-white">
      <TabBar tabs={[...sections.map((item) => ENTITIES[item.entity].title), HISTORY_TAB]} active={showHistory ? HISTORY_TAB : definition.title} onChange={select} />
    </div>
    {children}
    {!selectedProjectId
      ? <Panel title={showHistory ? HISTORY_TAB : definition.title} icon={Database}><p className="p-8 text-center text-xs text-slate-500">Select a project to load this module.</p></Panel>
      : showHistory
        ? <HistoryPanel key={selectedProjectId} entityKeys={sections.map((item) => item.entity)} projectId={selectedProjectId} />
        : <EntitySection key={`${section.entity}:${selectedProjectId}`} config={section} projectId={selectedProjectId}
          editing={editing} onEdit={setEditing} />}
  </ModuleFrame>;
}
