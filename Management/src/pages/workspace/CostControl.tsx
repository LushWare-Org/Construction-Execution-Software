import { useEffect, useState } from "react";
import { CircleDollarSign, ReceiptText } from "lucide-react";
import { api } from "../../lib/api";
import { ModuleFrame, Panel, TabBar, secondaryButtonClass } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

export function CostControl({ projectLabel, selectedProjectId }: ModulePageProps) {
  const [tab, setTab] = useState("Cost report");
  const [report, setReport] = useState<Array<Record<string, unknown>>>([]);
  const [ledger, setLedger] = useState<Array<Record<string, unknown>>>([]);
  const [labourRates, setLabourRates] = useState<Array<Record<string, unknown>>>([]);
  const [equipmentRates, setEquipmentRates] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!selectedProjectId) return;
    Promise.all([api.getCostReport(selectedProjectId), api.listCostLedger(selectedProjectId), api.listLabourRates(), api.listEquipmentRates()])
      .then(([nextReport, nextLedger, nextLabour, nextEquipment]) => {
        setReport(nextReport); setLedger(nextLedger); setLabourRates(nextLabour); setEquipmentRates(nextEquipment); setError("");
      })
      .catch((reason: Error) => setError(reason.message));
  }, [selectedProjectId]);

  return <ModuleFrame title="Cost Control" description="Budgets, commitments, actuals and effective rates." projectLabel={projectLabel}>
    {error && <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
    <TabBar tabs={["Cost report", "Cost ledger", "Labour rates", "Equipment rates"]} active={tab} onChange={setTab} />
    {tab === "Cost report" && <Panel title="Budget vs committed vs actual" icon={CircleDollarSign}><div className="flex justify-end p-3"><button type="button" onClick={() => selectedProjectId && window.open(`${location.origin}/api/cost/projects/${selectedProjectId}/cost-report/export.csv`, "_blank", "noopener,noreferrer")} className={secondaryButtonClass}>Export CSV</button></div><CostTable rows={report} columns={["code", "name", "budget", "committed", "actual"]} /></Panel>}
    {tab === "Cost ledger" && <Panel title="Posted cost transactions" icon={ReceiptText}><div className="flex justify-end p-3"><button type="button" onClick={() => selectedProjectId && window.open(`${location.origin}/api/cost/projects/${selectedProjectId}/cost-ledger/export.csv`, "_blank", "noopener,noreferrer")} className={secondaryButtonClass}>Export CSV</button></div><CostTable rows={ledger} columns={["txn_date", "category", "cost_code", "source_type", "qty", "rate", "amount"]} /></Panel>}
    {tab === "Labour rates" && <Panel title="Effective-dated labour rates" icon={CircleDollarSign}><CostTable rows={labourRates} columns={["worker_name", "trade_name", "regular", "overtime", "effective_from", "effective_to"]} /></Panel>}
    {tab === "Equipment rates" && <Panel title="Effective-dated equipment rates" icon={CircleDollarSign}><CostTable rows={equipmentRates} columns={["equipment_name", "equipment_class", "hourly", "idle_hourly", "effective_from", "effective_to"]} /></Panel>}
  </ModuleFrame>;
}

function CostTable({ rows, columns }: { rows: Array<Record<string, unknown>>; columns: string[] }) {
  return <div className="overflow-x-auto"><table className="w-full min-w-[720px] border-collapse text-left"><thead><tr>{columns.map((column) => <th key={column} className="bg-slate-50 px-3 py-2 text-xs font-bold uppercase text-slate-500">{column.replaceAll("_", " ")}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={String(row.id ?? index)} className="border-t border-slate-100">{columns.map((column) => <td key={column} className="px-3 py-2 text-xs text-slate-700">{String(row[column] ?? "—")}</td>)}</tr>)}</tbody></table>{rows.length === 0 && <p className="p-8 text-center text-xs text-slate-500">No records found.</p>}</div>;
}
