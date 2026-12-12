import { useState, type FormEvent } from "react";
import { CircleDollarSign, Download, ReceiptText } from "lucide-react";
import { api, type Row } from "../../lib/api";
import {
  Dialog, Empty, Hint, ModuleFrame, Notice, Pagination, Panel, Pill, ProgressBar, Select, TableToolbar, TabBar, day, inputClass, labelClass, linkButtonClass,
  money, num, secondaryButtonClass, tdClass, text, thClass, today, useAction, useLoader, usePage } from "./modules/components";
import { useRefs, type Refs } from "./modules/refs";
import type { Can, ModulePageProps } from "./modules/types";

const categories = ["Labour", "Materials", "Equipment", "Subcontract", "Overheads"];
const sourceLabels: Record<string, string> = {
  daily_log: "Daily log", daily_log_reversal: "Daily log reopened", stock_issue: "Stock issue", stock_return: "Stock return",
  subcontract_claim: "Subcontract claim", goods_receipt: "Goods receipt", purchase_order: "Purchase order", subcontract: "Subcontract",
  service_record: "Plant service / repair"
};

export function CostControl({ projectLabel, selectedProjectId, can }: ModulePageProps) {
  const tabs = ["Cost report", "Budget", "Commitments", "Cost ledger", ...(can("labour_rates.view") || can("equipment_rates.view") ? ["Rates"] : [])];
  const [savedTab, setTab] = useState("Cost report");
  const tab = tabs.includes(savedTab) ? savedTab : "Cost report";
  const refs = useRefs(selectedProjectId, ["cost-codes", "wbs", "workers", "trades", "equipment"]);
  const props = { projectId: selectedProjectId, can, refs };
  return <ModuleFrame title="Cost Control" description="Budget, committed and actual cost by cost code." projectLabel={projectLabel}>
    {!selectedProjectId ? <Panel title="Cost" icon={CircleDollarSign}><Empty>Select a project first.</Empty></Panel> : <>
      <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={tabs} active={tab} onChange={setTab} /></section>
      {tab === "Cost report" && <ReportTab {...props} />}
      {tab === "Budget" && <BudgetTab {...props} />}
      {tab === "Commitments" && <CommitmentsTab {...props} />}
      {tab === "Cost ledger" && <LedgerTab {...props} />}
      {tab === "Rates" && <RatesTab {...props} />}
    </>}
  </ModuleFrame>;
}

interface TabProps { projectId: string; can: Can; refs: Refs }

function ReportTab({ projectId }: TabProps) {
  const report = useLoader(() => api.getCostReport(projectId), [projectId], [] as Row[]);
  const totals = report.data.reduce<{ budget: number; committed: number; actual: number }>((sum, row) => ({ budget: sum.budget + Number(row.budget), committed: sum.committed + Number(row.committed), actual: sum.actual + Number(row.actual) }), { budget: 0, committed: 0, actual: 0 });
  const remaining = (row: { budget: number; committed: number; actual: number }) => row.budget - row.committed - row.actual;
  const { rows, ...paging } = usePage(report.data);
  return <Panel title="Budget vs committed vs actual" icon={CircleDollarSign}>
    <div className="flex flex-wrap items-center justify-end gap-2 p-3">
      <a href={`/api/cost/projects/${projectId}/cost-report/export.csv`} className={secondaryButtonClass}><Download size={14} />Export CSV</a>
    </div>
    <Notice error={report.error} />
    {report.data.length === 0 ? <Empty>{report.loading ? "Loading…" : "No budget or cost yet. Start in the Budget tab."}</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-left">
      <thead><tr>{["Cost code", "Budget", "Committed", "Actual", "Remaining", "Spent"].map((heading, index) => <th key={heading} className={`${thClass} ${index > 0 && index < 5 ? "text-right" : ""}`}>{heading}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => {
        const values = { budget: Number(row.budget), committed: Number(row.committed), actual: Number(row.actual) };
        const left = remaining(values);
        return <tr key={String(row.id ?? index)} className="border-t border-slate-100">
          <td className={tdClass}><strong className="text-slate-800">{text(row.code)}</strong> {text(row.name)}</td>
          <td className={`${tdClass} text-right tabular-nums`}>{money(values.budget)}</td>
          <td className={`${tdClass} text-right tabular-nums`}>{money(values.committed)}</td>
          <td className={`${tdClass} text-right tabular-nums`}>{money(values.actual)}</td>
          <td className={`${tdClass} text-right font-bold tabular-nums ${left < 0 ? "text-rose-700" : "text-emerald-700"}`}>{money(left)}</td>
          <td className={tdClass}>{values.budget > 0 ? <ProgressBar value={(values.actual + values.committed) / values.budget} /> : <Pill tone="amber">No budget</Pill>}</td>
        </tr>;
      })}</tbody>
      <tfoot><tr className="border-t-2 border-slate-300 font-bold">
        <td className={tdClass}>Total</td>
        <td className={`${tdClass} text-right tabular-nums`}>{money(totals.budget)}</td>
        <td className={`${tdClass} text-right tabular-nums`}>{money(totals.committed)}</td>
        <td className={`${tdClass} text-right tabular-nums`}>{money(totals.actual)}</td>
        <td className={`${tdClass} text-right tabular-nums ${remaining(totals) < 0 ? "text-rose-700" : "text-emerald-700"}`}>{money(remaining(totals))}</td>
        <td className={tdClass}>{totals.budget > 0 && <ProgressBar value={(totals.actual + totals.committed) / totals.budget} />}</td>
      </tr></tfoot>
    </table></div>}
    <Pagination {...paging} />
  </Panel>;
}

function BudgetTab({ projectId, can, refs }: TabProps) {
  const lines = useLoader(() => api.listBudgetLines(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [editing, setEditing] = useState<Row | null>(null);
  const total = lines.data.reduce((sum, row) => sum + Number(row.amount), 0);
  const { rows, ...paging } = usePage(lines.data);
  async function remove(row: Row) {
    if (!window.confirm("Delete this budget line?")) return;
    if (await action.run(() => api.deleteBudgetLine(projectId, String(row.id)), "Budget line deleted.") !== undefined) void lines.reload();
  }
  return <Panel title={`Budget · ${money(total)}`} icon={CircleDollarSign} action={can("cost_items.edit") ? "Add budget line" : undefined} onAction={() => setEditing({})} primaryAction>
    <div className="p-3"><Notice error={action.error ?? lines.error} notice={action.notice} onClose={action.clear} /></div>
    {lines.data.length === 0 ? <Empty>No budget lines. Add one line per cost code and category (labour, materials, plant…).</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left">
      <thead><tr>{["Cost code", "WBS", "Category", "Qty", "Hours", "Amount", ""].map((heading, index) => <th key={index} className={`${thClass} ${index >= 3 && index <= 5 ? "text-right" : ""}`}>{heading}</th>)}</tr></thead>
      <tbody>{rows.map((row) => <tr key={String(row.id)} className="border-t border-slate-100">
        <td className={tdClass}><strong>{text(row.cost_code)}</strong> {text(row.cost_name, "")}</td>
        <td className={tdClass}>{text(row.wbs_code)}</td>
        <td className={tdClass}>{text(row.category)}</td>
        <td className={`${tdClass} text-right`}>{num(row.qty)}</td>
        <td className={`${tdClass} text-right`}>{num(row.hours)}</td>
        <td className={`${tdClass} text-right font-bold tabular-nums`}>{money(row.amount)}</td>
        <td className={`${tdClass} text-right`}><div className="flex justify-end gap-3">
          {can("cost_items.edit") && <button type="button" className={linkButtonClass} onClick={() => setEditing(row)}>Edit</button>}
          {can("cost_items.delete") && <button type="button" className="text-xs font-bold text-red-600" onClick={() => void remove(row)}>Delete</button>}
        </div></td>
      </tr>)}</tbody>
    </table></div>}
    <Pagination {...paging} />
    {editing && <BudgetDialog projectId={projectId} refs={refs} row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void lines.reload(); action.setNotice("Budget saved."); }} />}
  </Panel>;
}

function BudgetDialog({ projectId, refs, row, onClose, onSaved }: { projectId: string; refs: Refs; row: Row; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ cost_code_id: text(row.cost_code_id, ""), wbs_node_id: text(row.wbs_node_id, ""), category: text(row.category, "Labour"), qty: text(row.qty, "0"), hours: text(row.hours, "0"), amount: text(row.amount, "") });
  const action = useAction();
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = { cost_code_id: form.cost_code_id, wbs_node_id: form.wbs_node_id || null, category: form.category, qty: Number(form.qty) || 0, hours: Number(form.hours) || 0, amount: Number(form.amount) };
    if (await action.run(() => row.id ? api.updateBudgetLine(projectId, String(row.id), input) : api.createBudgetLine(projectId, input))) onSaved();
  }
  return <Dialog title={row.id ? "Edit budget line" : "Add budget line"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass}>Cost code<Select required value={form.cost_code_id} onChange={set("cost_code_id")} options={refs.options("cost-codes")} placeholder="Choose…" /></label>
      <label className={labelClass}>Category<Select value={form.category} onChange={set("category")} options={categories.map((value) => ({ value, label: value }))} /></label>
      <label className={`${labelClass} sm:col-span-2`}>WBS item<Select value={form.wbs_node_id} onChange={set("wbs_node_id")} options={refs.options("wbs")} placeholder="Whole project" /></label>
      <label className={labelClass}>Quantity<input type="number" min={0} step="any" value={form.qty} onChange={(event) => set("qty")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Hours<input type="number" min={0} step="any" value={form.hours} onChange={(event) => set("hours")(event.target.value)} className={inputClass} /></label>
      <label className={`${labelClass} sm:col-span-2`}>Amount<input type="number" min={0} step="any" required value={form.amount} onChange={(event) => set("amount")(event.target.value)} className={inputClass} /></label>
    </div>
  </Dialog>;
}

function CommitmentsTab({ projectId }: TabProps) {
  const rows = useLoader(() => api.listCommitments(projectId), [projectId], [] as Row[]);
  const { rows: pageRows, ...paging } = usePage(rows.data);
  return <Panel title="Commitments" icon={ReceiptText}>
    {rows.error && <div className="p-3"><Notice error={rows.error} /></div>}
    {rows.data.length === 0 ? <Empty>No commitments yet.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left">
      <thead><tr>{["Source", "Reference", "Original", "Still to come", "Received / claimed"].map((heading, index) => <th key={heading} className={`${thClass} ${index >= 2 ? "text-right" : ""}`}>{heading}</th>)}</tr></thead>
      <tbody>{pageRows.map((row) => <tr key={String(row.id)} className="border-t border-slate-100">
        <td className={tdClass}>{sourceLabels[String(row.source_type)] ?? text(row.source_type)}</td>
        <td className={tdClass}>{text(row.po_number ?? row.material, "Subcontract")}</td>
        <td className={`${tdClass} text-right tabular-nums`}>{money(row.amount)}</td>
        <td className={`${tdClass} text-right font-bold tabular-nums`}>{money(row.remaining)}</td>
        <td className={tdClass}><ProgressBar value={Number(row.amount) ? 1 - Number(row.remaining) / Number(row.amount) : 0} /></td>
      </tr>)}</tbody>
    </table></div>}
    <Pagination {...paging} />
  </Panel>;
}

function LedgerTab({ projectId }: TabProps) {
  const rows = useLoader(() => api.listCostLedger(projectId), [projectId], [] as Row[]);
  const [category, setCategory] = useState("");
  const shown = rows.data.filter((row) => !category || row.category === category);
  const total = shown.reduce((sum, row) => sum + Number(row.amount), 0);
  const { rows: pageRows, ...paging } = usePage(shown, category);
  return <Panel title="Cost ledger" icon={ReceiptText}>
    <div className="flex flex-wrap items-end justify-between gap-2 p-3">
      <label className={`${labelClass} w-48`}>Category<Select value={category} onChange={setCategory} options={categories.map((value) => ({ value, label: value }))} placeholder="All" /></label>
      <a href={`/api/cost/projects/${projectId}/cost-ledger/export.csv`} className={secondaryButtonClass}><Download size={14} />Export CSV</a>
    </div>
    <Notice error={rows.error} />
    {shown.length === 0 ? <Empty>No cost posted yet. Cost appears when daily logs are approved.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[820px] text-left">
      <thead><tr>{["Date", "Category", "Cost code", "From", "Qty", "Rate", "Amount"].map((heading, index) => <th key={heading} className={`${thClass} ${index >= 4 ? "text-right" : ""}`}>{heading}</th>)}</tr></thead>
      <tbody>{pageRows.map((row) => <tr key={String(row.id)} className="border-t border-slate-100">
        <td className={tdClass}>{day(row.txn_date)}</td>
        <td className={tdClass}>{text(row.category)}</td>
        <td className={tdClass}>{text(row.cost_code, "Uncoded")}</td>
        <td className={tdClass}>{sourceLabels[String(row.source_type)] ?? text(row.source_type)}{row.reversal_of ? <Pill tone="amber">Reversal</Pill> : null}</td>
        <td className={`${tdClass} text-right tabular-nums`}>{num(row.qty)}</td>
        <td className={`${tdClass} text-right tabular-nums`}>{money(row.rate)}</td>
        <td className={`${tdClass} text-right font-bold tabular-nums ${Number(row.amount) < 0 ? "text-rose-700" : ""}`}>{money(row.amount)}</td>
      </tr>)}</tbody>
      <tfoot><tr className="border-t-2 border-slate-300 font-bold"><td colSpan={6} className={`${tdClass} text-right`}>Total</td><td className={`${tdClass} text-right tabular-nums`}>{money(total)}</td></tr></tfoot>
    </table></div>}
    <Pagination {...paging} />
  </Panel>;
}

function RatesTab({ projectId, can, refs }: TabProps) {
  const labour = useLoader(() => can("labour_rates.view") ? api.listLabourRates() : Promise.resolve([] as Row[]), [], [] as Row[]);
  const plant = useLoader(() => can("equipment_rates.view") ? api.listEquipmentRates() : Promise.resolve([] as Row[]), [], [] as Row[]);
  const unpriced = useLoader(() => can("cost_items.view") ? api.listUnpricedLines(projectId) : Promise.resolve([] as Row[]), [projectId], [] as Row[]);
  const [adding, setAdding] = useState<"labour" | "plant" | null>(null);
  const [rateTab, setRateTab] = useState(can("labour_rates.view") ? "Labour" : "Plant");
  const [labourSearch, setLabourSearch] = useState("");
  const [plantSearch, setPlantSearch] = useState("");
  const action = useAction();
  const shownLabour = labour.data.filter((row) => `${row.worker_name ?? ""} ${row.trade_name ?? ""}`.toLowerCase().includes(labourSearch.toLowerCase()));
  const shownPlant = plant.data.filter((row) => `${row.equipment_name ?? ""} ${row.equipment_class ?? ""}`.toLowerCase().includes(plantSearch.toLowerCase()));
  const { rows: labourRows, ...labourPaging } = usePage(shownLabour, labourSearch);
  const { rows: plantRows, ...plantPaging } = usePage(shownPlant, plantSearch);
  const { rows: unpricedRows, ...unpricedPaging } = usePage(unpriced.data);
  const active = (row: Row) => String(row.effective_from).slice(0, 10) <= today() && (!row.effective_to || String(row.effective_to).slice(0, 10) >= today());
  async function postMissing() {
    const result = await action.run(() => api.postMissingCosts(projectId));
    if (!result) return;
    action.setNotice(result.posted > 0
      ? `Posted cost for ${result.posted} line${result.posted === 1 ? "" : "s"}.${result.still_missing ? ` ${result.still_missing} still have no rate for their date.` : ""}`
      : "Nothing posted. Add a rate that covers the log date first.");
    void unpriced.reload();
  }
  return <div className="grid gap-3">
    <Notice error={action.error ?? labour.error ?? plant.error ?? unpriced.error} notice={action.notice} onClose={action.clear} />
    {unpriced.data.length > 0 && <Panel title={`Approved log lines with no cost (${unpriced.data.length})`} icon={ReceiptText} action={can("daily_logs.approve") ? "Post missing costs" : undefined} onAction={() => void postMissing()} primaryAction>
      <div className="px-3 pt-3"><Hint>These hours were approved when no rate covered the log date, so no cost was booked. Add the missing rate below (its "From" date must be on or before the log date), then press Post missing costs. No need to reopen the logs.</Hint></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-left">
        <thead><tr>{["Log date", "Type", "Worker / machine", "Hours"].map((heading, index) => <th key={heading} className={`${thClass} ${index === 3 ? "text-right" : ""}`}>{heading}</th>)}</tr></thead>
        <tbody>{unpricedRows.map((row) => <tr key={String(row.id)} className="border-t border-slate-100">
          <td className={tdClass}>{day(row.log_date)}</td><td className={tdClass}>{text(row.kind)}</td><td className={tdClass}>{text(row.name)}</td>
          <td className={`${tdClass} text-right tabular-nums`}>{num(row.hours)}</td>
        </tr>)}</tbody>
      </table></div>
      <Pagination {...unpricedPaging} />
    </Panel>}
    {(can("labour_rates.view") || can("equipment_rates.view")) && <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={[...(can("labour_rates.view") ? ["Labour"] : []), ...(can("equipment_rates.view") ? ["Plant"] : [])]} active={rateTab} onChange={setRateTab} /></section>}
    {can("labour_rates.view") && rateTab === "Labour" && <Panel title="Labour rates (per hour)" icon={CircleDollarSign} action={can("labour_rates.create") ? "Add labour rate" : undefined} onAction={() => setAdding("labour")} primaryAction>
      <div className="p-3"><TableToolbar search={labourSearch} onSearch={setLabourSearch} placeholder="Search worker or trade…" /></div>
      {labour.data.length === 0 ? <Empty>No labour rates. Labour hours will post with zero cost until rates are added.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left">
        <thead><tr>{["Applies to", "Normal", "Overtime", "From", "To", ""].map((heading, index) => <th key={index} className={thClass}>{heading}</th>)}</tr></thead>
        <tbody>{labourRows.map((row) => <tr key={String(row.id)} className="border-t border-slate-100">
          <td className={tdClass}>{row.worker_name ? `Worker: ${text(row.worker_name)}` : `Trade: ${text(row.trade_name)}`}</td>
          <td className={tdClass}>{money(row.regular)}</td><td className={tdClass}>{money(row.overtime)}</td>
          <td className={tdClass}>{day(row.effective_from)}</td><td className={tdClass}>{day(row.effective_to)}</td>
          <td className={tdClass}>{active(row) ? <Pill tone="green">In use</Pill> : null}</td>
        </tr>)}</tbody>
      </table></div>}
      <Pagination {...labourPaging} />
    </Panel>}
    {can("equipment_rates.view") && rateTab === "Plant" && <Panel title="Plant rates (per hour)" icon={CircleDollarSign} action={can("equipment_rates.create") ? "Add plant rate" : undefined} onAction={() => setAdding("plant")} primaryAction>
      <div className="p-3"><TableToolbar search={plantSearch} onSearch={setPlantSearch} placeholder="Search machine or class…" /></div>
      {plant.data.length === 0 ? <Empty>No plant rates.</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left">
        <thead><tr>{["Applies to", "Working", "Idle", "From", "To", ""].map((heading, index) => <th key={index} className={thClass}>{heading}</th>)}</tr></thead>
        <tbody>{plantRows.map((row) => <tr key={String(row.id)} className="border-t border-slate-100">
          <td className={tdClass}>{row.equipment_name ? `Machine: ${text(row.equipment_name)}` : `Class: ${text(row.equipment_class)}`}</td>
          <td className={tdClass}>{money(row.hourly)}</td><td className={tdClass}>{money(row.idle_hourly)}</td>
          <td className={tdClass}>{day(row.effective_from)}</td><td className={tdClass}>{day(row.effective_to)}</td>
          <td className={tdClass}>{active(row) ? <Pill tone="green">In use</Pill> : null}</td>
        </tr>)}</tbody>
      </table></div>}
      <Pagination {...plantPaging} />
    </Panel>}
    {adding && <RateDialog kind={adding} refs={refs} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); action.setNotice(unpriced.data.length ? "Rate added. Press Post missing costs to price the approved lines above." : "Rate added."); void labour.reload(); void plant.reload(); }} />}
  </div>;
}

function RateDialog({ kind, refs, onClose, onSaved }: { kind: "labour" | "plant"; refs: Refs; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ target: kind === "labour" ? "trade" : "class", worker_id: "", trade_id: "", equipment_id: "", equipment_class: "", first: "", second: "", effective_from: today(), effective_to: "" });
  const action = useAction();
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const classes = [...new Set((refs.rows.equipment ?? []).map((row) => String((row as Row).class ?? "")).filter(Boolean))].map((value) => ({ value, label: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    const dates = { effective_from: form.effective_from, effective_to: form.effective_to || null };
    const saved = kind === "labour"
      ? await action.run(() => api.createLabourRate({ worker_id: form.target === "worker" ? form.worker_id : null, trade_id: form.target === "trade" ? form.trade_id : null, regular: Number(form.first), overtime: Number(form.second), ...dates }))
      : await action.run(() => api.createEquipmentRate({ equipment_id: form.target === "machine" ? form.equipment_id : null, equipment_class: form.target === "class" ? form.equipment_class : null, hourly: Number(form.first), idle_hourly: Number(form.second), ...dates }));
    if (saved) onSaved();
  }
  const targets = kind === "labour" ? [{ value: "trade", label: "A whole trade" }, { value: "worker", label: "One worker" }] : [{ value: "class", label: "A class of machine" }, { value: "machine", label: "One machine" }];
  return <Dialog title={kind === "labour" ? "Add labour rate" : "Add plant rate"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass}>Applies to<Select value={form.target} onChange={set("target")} options={targets} /></label>
      {form.target === "trade" && <label className={labelClass}>Trade<Select required value={form.trade_id} onChange={set("trade_id")} options={refs.options("trades")} placeholder="Choose…" /></label>}
      {form.target === "worker" && <label className={labelClass}>Worker<Select required value={form.worker_id} onChange={set("worker_id")} options={refs.options("workers")} placeholder="Choose…" /></label>}
      {form.target === "machine" && <label className={labelClass}>Machine<Select required value={form.equipment_id} onChange={set("equipment_id")} options={refs.options("equipment")} placeholder="Choose…" /></label>}
      {form.target === "class" && <label className={labelClass}>Class{classes.length ? <Select required value={form.equipment_class} onChange={set("equipment_class")} options={classes} placeholder="Choose…" /> : <input required value={form.equipment_class} onChange={(event) => set("equipment_class")(event.target.value)} className={inputClass} />}</label>}
      <label className={labelClass}>{kind === "labour" ? "Normal rate / hr" : "Working rate / hr"}<input type="number" min={0} step="any" required value={form.first} onChange={(event) => set("first")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>{kind === "labour" ? "Overtime rate / hr" : "Idle rate / hr"}<input type="number" min={0} step="any" required value={form.second} onChange={(event) => set("second")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Valid from<input type="date" required value={form.effective_from} onChange={(event) => set("effective_from")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Valid to (optional)<input type="date" value={form.effective_to} onChange={(event) => set("effective_to")(event.target.value)} className={inputClass} /></label>
    </div>
  </Dialog>;
}
