import { useState } from "react";
import { Truck } from "lucide-react";
import { api, type Row } from "../../lib/api";
import { EntityPage } from "./entity/EntityPage";
import type { SectionConfig } from "./entity/EntitySection";
import { Empty, ModuleFrame, Notice, Panel, Pill, RowsTable, TableToolbar, TabBar, day, money, num, pct, tdClass, text, useLoader } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

const maintenance: SectionConfig[] = [
  { entity: "service_records", columns: ["service_date", "service_type", "performed_by", "cost"], totals: ["cost"] },
  { entity: "equipment", columns: ["asset_tag", "category", "operator", "next_service"] }
];

export function Equipment(props: ModulePageProps) {
  const { projectLabel, selectedProjectId, can, onNavigate } = props;
  const tabs = [...(can("project_assignments.view") ? ["Plant on project"] : []), ...(can("equipment.view") ? ["Maintenance"] : [])];
  const [savedTab, setTab] = useState(tabs[0] ?? "Plant on project");
  const [search, setSearch] = useState("");
  const [ownershipFilter, setOwnershipFilter] = useState("");
  const tab = tabs.includes(savedTab) ? savedTab : tabs[0] ?? "Plant on project";
  const plant = useLoader(() => selectedProjectId && can("project_assignments.view") ? api.listPlant(selectedProjectId) : Promise.resolve([] as Row[]), [selectedProjectId], [] as Row[]);
  const showCost = can("cost_items.view");
  const totals = plant.data.reduce<{ worked: number; idle: number; cost: number }>((sum, row) => ({ worked: sum.worked + Number(row.worked_hours), idle: sum.idle + Number(row.idle_hours), cost: sum.cost + Number(row.cost) }), { worked: 0, idle: 0, cost: 0 });
  const shownPlant = plant.data.filter((row) => (!ownershipFilter || String(row.ownership) === ownershipFilter) && `${row.asset_tag ?? ""} ${row.name ?? ""} ${row.class ?? ""} ${row.ownership ?? ""}`.toLowerCase().includes(search.toLowerCase()));

  if (tab === "Maintenance") return <div className="space-y-3">
    <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={tabs} active={tab} onChange={setTab} /></section>
    <EntityPage {...props} title="Equipment maintenance" description="Service history and upcoming services." sections={maintenance} />
  </div>;

  return <ModuleFrame title="Equipment" description="Plant on this project: hours, use and cost." projectLabel={projectLabel}>
    <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={tabs} active={tab} onChange={setTab} /></section>
    <Notice error={plant.error} />
    {!selectedProjectId ? <Panel title="Plant" icon={Truck}><Empty>Select a project first.</Empty></Panel> : <Panel title={`Plant on project (${plant.data.length})`} icon={Truck}>
      <div className="p-3"><TableToolbar search={search} onSearch={setSearch} placeholder="Search machine, class or asset tag…" filterValue={ownershipFilter} onFilterChange={setOwnershipFilter} filterOptions={[{ value: "Own", label: "Own" }, { value: "Rented", label: "Rented" }, { value: "Leased", label: "Leased" }]} filterLabel="All ownership" /></div>
      {plant.data.length === 0 ? <Empty>{plant.loading ? "Loading…" : <>No machines assigned. Assign company equipment under <button type="button" className="font-bold text-blue-700" onClick={() => onNavigate("Company & Project Setup")}>Company &amp; Project Setup → Assignments</button>.</>}</Empty> : <RowsTable rows={shownPlant} empty="No machines match." title={(row) => `${text(row.asset_tag)} ${text(row.name, "")}`} columns={[
        { label: "Machine", render: (row) => <><strong className="text-slate-800">{text(row.asset_tag)}</strong> {text(row.name)}</> },
        { label: "Class", render: (row) => text(row.class) },
        { label: "Ownership", render: (row) => text(row.ownership) },
        { label: "Working hrs", right: true, render: (row) => num(row.worked_hours) },
        { label: "Idle hrs", right: true, render: (row) => num(row.idle_hours) },
        { label: "Use", render: (row) => { const worked = Number(row.worked_hours); const idle = Number(row.idle_hours); const use = worked + idle > 0 ? worked / (worked + idle) : null; return use === null ? "—" : <Pill tone={use >= 0.75 ? "green" : use >= 0.5 ? "amber" : "red"}>{pct(use)}</Pill>; } },
        { label: "This month", right: true, render: (row) => num(row.worked_this_month) },
        { label: "Last used", render: (row) => day(row.last_used) },
        ...(showCost ? [
          { label: "Rate / hr", right: true, render: (row: Row) => row.hourly_rate === null ? <Pill tone="amber">No rate</Pill> : money(row.hourly_rate) },
          { label: "Cost to date", right: true, render: (row: Row) => <strong>{money(row.cost)}</strong> }
        ] : [])
      ]} footer={<tfoot><tr className="border-t-2 border-slate-300 font-bold"><td className={tdClass} colSpan={3}>Total</td><td className={`${tdClass} text-right`}>{num(totals.worked)}</td><td className={`${tdClass} text-right`}>{num(totals.idle)}</td><td className={tdClass} colSpan={3} />{showCost && <><td /><td className={`${tdClass} text-right`}>{money(totals.cost)}</td></>}<td /></tr></tfoot>} />}
    </Panel>}
  </ModuleFrame>;
}
