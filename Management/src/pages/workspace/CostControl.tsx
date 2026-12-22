import { useState, type FormEvent } from "react";
import { AlertTriangle, CircleDollarSign, FileSpreadsheet, HandCoins, Landmark, ReceiptText, Wallet } from "lucide-react";
import { api, type Row } from "../../lib/api";
import { allowedTabs } from "./modules/features";
import {
  Dialog, Empty, FilterChips, Hint, HelpTip, MetricCompact, ModuleFrame, FieldGroup, Req, Notice, Panel, Pill, ProgressBar, RowsTable, Select, TabBar, SearchToolbar,
  dangerButtonClass, day, inputClass, labelClass, money, num, remember, secondaryButtonClass, takeRemembered, tdClass, text, today, useAction, useLoader, type Column } from "./modules/components";
import { ImportPage, findBy, toNumber, type ImportRow } from "./modules/importer";
import { useRefs, type Refs } from "./modules/refs";
import type { Can, ModulePageProps } from "./modules/types";

const categories = ["Labour", "Materials", "Equipment", "Subcontract", "Overheads"];
const categoryLabel: Record<string, string> = { Labour: "Labour", Materials: "Materials", Equipment: "Machines & equipment", Subcontract: "Subcontract", Overheads: "Overheads" };
const categoryOptions = categories.map((value) => ({ value, label: categoryLabel[value] }));
const sourceLabels: Record<string, string> = {
  daily_log: "Daily report", daily_log_reversal: "Daily report reopened", stock_issue: "Material used from store", stock_return: "Material returned to store",
  subcontract_claim: "Subcontract claim", goods_receipt: "Delivery", purchase_order: "Purchase order", subcontract: "Subcontract",
  service_record: "Machine service / repair"
};

const tabOverview = "Overview";
const tabBudget = "Budget";
const tabPromised = "Money promised";
const tabSpent = "Money spent";
const tabRates = "Rates";

export function CostControl({ projectLabel, selectedProjectId, can, onNavigate }: ModulePageProps) {
  const tabs = allowedTabs("Cost Control", can);
  const [savedTab, setTab] = useState(() => takeRemembered("tab.cost") ?? tabOverview);
  const tab = tabs.includes(savedTab) ? savedTab : tabs[0];
  const refs = useRefs(selectedProjectId, ["cost-codes", "wbs", "workers", "trades", "equipment"]);
  const props = { projectId: selectedProjectId, can, refs, go: setTab };
  return <ModuleFrame title="Costs & budget" description="How much was planned, how much is promised to suppliers, and how much has been spent." projectLabel={projectLabel}>
    {!selectedProjectId ? <Panel title="Costs" icon={CircleDollarSign}><Empty>Choose a project first.</Empty></Panel> : <>
      <section className="rounded-xl border border-slate-200 bg-white"><TabBar tabs={tabs} active={tab} onChange={setTab} /></section>
      {tab === tabOverview && <OverviewTab {...props} />}
      {tab === tabBudget && <BudgetTab {...props} />}
      {tab === tabPromised && <PromisedTab {...props} />}
      {tab === tabSpent && <SpentTab {...props} />}
      {tab === tabRates && <RatesTab {...props} onMaterialPrices={() => { remember("tab.setup", "All lists"); remember("setup.list", "materials"); onNavigate("Company & Project Setup"); }} />}
    </>}
  </ModuleFrame>;
}

interface TabProps { projectId: string; can: Can; refs: Refs; go: (tab: string) => void }
interface Totals { budget: number; committed: number; actual: number }

const left = (row: Totals) => row.budget - row.committed - row.actual;
const totalsOf = (row: Row): Totals => ({ budget: Number(row.budget), committed: Number(row.committed), actual: Number(row.actual) });

function OverviewTab({ projectId, can, go }: TabProps) {
  const report = useLoader(() => api.getCostReport(projectId), [projectId], [] as Row[]);
  const unpriced = useLoader(() => can("cost_items.view") ? api.listUnpricedLines(projectId) : Promise.resolve([] as Row[]), [projectId], [] as Row[]);
  const totals = report.data.reduce<Totals>((sum, row) => ({ budget: sum.budget + Number(row.budget), committed: sum.committed + Number(row.committed), actual: sum.actual + Number(row.actual) }), { budget: 0, committed: 0, actual: 0 });
  const over = report.data.filter((row) => Number(row.budget) > 0 && left(totalsOf(row)) < 0);
  const noBudget = report.data.filter((row) => Number(row.budget) === 0 && Number(row.actual) + Number(row.committed) > 0);
  const remaining = left(totals);
  const columns: Column<Row>[] = [
    { label: "Cost code", render: (row) => <><strong className="text-slate-900">{text(row.code)}</strong> {text(row.name, "")}</> },
    { label: "Budget", right: true, render: (row) => money(row.budget) },
    { label: "Promised", right: true, render: (row) => money(row.committed) },
    { label: "Spent", right: true, render: (row) => money(row.actual) },
    { label: "Left", right: true, render: (row) => { const value = left(totalsOf(row)); return <strong className={value < 0 ? "text-rose-700" : "text-emerald-700"}>{money(value)}</strong>; } },
    { label: "Used", render: (row) => Number(row.budget) > 0 ? <ProgressBar value={(Number(row.actual) + Number(row.committed)) / Number(row.budget)} /> : <Pill tone="amber">No budget</Pill> }
  ];
  const footer = <tfoot><tr className="border-t-2 border-slate-300 font-bold">
    <td className={tdClass}>Total</td>
    <td className={`${tdClass} text-right tabular-nums`}>{money(totals.budget)}</td>
    <td className={`${tdClass} text-right tabular-nums`}>{money(totals.committed)}</td>
    <td className={`${tdClass} text-right tabular-nums`}>{money(totals.actual)}</td>
    <td className={`${tdClass} text-right tabular-nums ${remaining < 0 ? "text-rose-700" : "text-emerald-700"}`}>{money(remaining)}</td>
    <td className={tdClass}>{totals.budget > 0 && <ProgressBar value={(totals.actual + totals.committed) / totals.budget} />}</td>
  </tr></tfoot>;

  return <div className="grid gap-4">
    <Notice error={report.error} />
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCompact label="Budget" value={money(totals.budget)} icon={Landmark} onClick={() => go(tabBudget)} />
      <MetricCompact label="Ordered, not yet delivered" value={money(totals.committed)} icon={HandCoins} tone="amber" onClick={() => go(tabPromised)} />
      <MetricCompact label="Spent so far" value={money(totals.actual)} icon={Wallet} onClick={() => go(tabSpent)} />
      <MetricCompact label="Left to spend" value={money(remaining)} icon={CircleDollarSign} tone={remaining < 0 ? "red" : "green"} />
    </section>
    {(over.length > 0 || noBudget.length > 0 || unpriced.data.length > 0) && <section className="grid gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <strong className="flex items-center gap-2 text-base"><AlertTriangle size={18} />Needs a look</strong>
      {over.length > 0 && <p>Over budget: {over.map((row) => `${text(row.code)} ${text(row.name, "")}`.trim()).join(", ")}.</p>}
      {noBudget.length > 0 && <p>Spending with no budget: {noBudget.map((row) => text(row.code)).join(", ")}. <button type="button" className="font-semibold underline" onClick={() => go(tabBudget)}>Add a budget</button></p>}
      {unpriced.data.length > 0 && <p>{num(unpriced.data.length)} approved labour or machine line{unpriced.data.length === 1 ? " has" : "s have"} no cost because no rate was set. <button type="button" className="font-semibold underline" onClick={() => go(tabRates)}>Fix in Rates</button></p>}
    </section>}
    <Panel title="By cost code" icon={CircleDollarSign} download={`/api/cost/projects/${projectId}/cost-report/export.csv`}>
      <RowsTable rows={report.data} columns={columns} footer={footer} empty={report.loading ? "Loading…" : "No budget or cost yet. Start by entering the budget."} />
    </Panel>
  </div>;
}

function BudgetTab({ projectId, can, refs }: TabProps) {
  const lines = useLoader(() => api.listBudgetLines(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [editing, setEditing] = useState<Row | null>(null);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const total = lines.data.reduce((sum, row) => sum + Number(row.amount), 0);
  const shown = lines.data.filter((row) => `${text(row.cost_code, "")} ${text(row.cost_name, "")} ${text(row.wbs_code, "")} ${text(row.category, "")}`.toLowerCase().includes(search.toLowerCase()));
  const editable = can("cost_items.edit");

  if (editing) return <BudgetDialog projectId={projectId} refs={refs} row={editing} canDelete={can("cost_items.delete")} onClose={() => setEditing(null)} onSaved={(message) => { setEditing(null); void lines.reload(); action.setNotice(message); }} />;
  if (importing) return <BudgetImport projectId={projectId} refs={refs} onClose={() => setImporting(false)} onDone={(added) => { setImporting(false); void lines.reload(); if (added) action.setNotice(`${added} budget line${added === 1 ? "" : "s"} added.`); }} />;

  return <Panel title={`Budget · ${money(total)}`} icon={Landmark} action={editable ? "Add budget line" : undefined} onAction={() => setEditing({})} primaryAction>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? lines.error} notice={action.notice} onClose={action.clear} />
      <div className="flex flex-wrap items-center gap-2">
        <SearchToolbar value={search} onChange={setSearch} placeholder="Search cost code, work package or category" />
        {editable && <button type="button" className={secondaryButtonClass} onClick={() => setImporting(true)}><FileSpreadsheet size={16} />Add many from Excel</button>}
      </div>
    </div>
    <RowsTable rows={shown} onEdit={editable ? setEditing : undefined} empty={lines.loading ? "Loading…" : search ? "Nothing matches." : "No budget yet. Add one line for each cost code (and work package, if you like), or bring them in from Excel."} columns={[
      { label: "Cost code", render: (row) => <><strong className="text-slate-900">{text(row.cost_code)}</strong> {text(row.cost_name, "")}</> },
      { label: "Work package", render: (row) => text(row.wbs_code, "Whole project") },
      { label: "Type of cost", render: (row) => categoryLabel[String(row.category)] ?? text(row.category) },
      { label: "Amount", right: true, render: (row) => <strong>{money(row.amount)}</strong> }
    ]} />
  </Panel>;
}

function BudgetDialog({ projectId, refs, row, canDelete, onClose, onSaved }: { projectId: string; refs: Refs; row: Row; canDelete: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const [form, setForm] = useState({ cost_code_id: text(row.cost_code_id, ""), wbs_node_id: text(row.wbs_node_id, ""), category: text(row.category, "Labour"), qty: text(row.qty, "0"), hours: text(row.hours, "0"), amount: text(row.amount, "") });
  const action = useAction();
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = { cost_code_id: form.cost_code_id, wbs_node_id: form.wbs_node_id || null, category: form.category, qty: Number(form.qty) || 0, hours: Number(form.hours) || 0, amount: Number(form.amount) };
    if (await action.run(() => row.id ? api.updateBudgetLine(projectId, String(row.id), input) : api.createBudgetLine(projectId, input))) onSaved("Budget saved.");
  }
  async function remove() {
    if (!window.confirm("Delete this budget line?")) return;
    if (await action.run(() => api.deleteBudgetLine(projectId, String(row.id))) !== undefined) onSaved("Budget line deleted.");
  }
  return <Dialog inline title={row.id ? "Change budget line" : "Add a budget line"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}><span>Cost code<Req /></span><Select required value={form.cost_code_id} onChange={set("cost_code_id")} options={refs.options("cost-codes")} placeholder="Choose…" /></label>
      <label className={labelClass}>Type of cost<Select value={form.category} onChange={set("category")} options={categoryOptions} /></label>
      <label className={labelClass}><span>Amount<Req /></span><input type="number" inputMode="decimal" min={0} step="any" required value={form.amount} onChange={(event) => set("amount")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>For which work package?<Select value={form.wbs_node_id} onChange={set("wbs_node_id")} options={refs.options("wbs")} placeholder="Whole project" /></label>
    </div>
    <FieldGroup title="Quantity and hours" hint="Fill these in if you want to compare quantities and hours, not only money.">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>Quantity<input type="number" min={0} step="any" value={form.qty} onChange={(event) => set("qty")(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Hours<input type="number" min={0} step="any" value={form.hours} onChange={(event) => set("hours")(event.target.value)} className={inputClass} /></label>
      </div>
    </FieldGroup>
    {Boolean(row.id) && canDelete && <div><button type="button" className={dangerButtonClass} onClick={() => void remove()}>Delete this budget line</button></div>}
  </Dialog>;
}

function BudgetImport({ projectId, refs, onClose, onDone }: { projectId: string; refs: Refs; onClose: () => void; onDone: (added: number) => void }) {
  const codes = (refs.rows["cost-codes"] ?? []) as Row[];
  const wbs = (refs.rows.wbs ?? []) as Row[];
  const category = (value: string) => categories.find((item) => item.toLowerCase() === value.trim().toLowerCase() || categoryLabel[item].toLowerCase() === value.trim().toLowerCase() || (value.trim().toLowerCase().startsWith("plant") && item === "Equipment") || (value.trim().toLowerCase().startsWith("machine") && item === "Equipment"));
  function input(row: ImportRow) {
    return {
      cost_code_id: String(findBy(codes, row.cost_code, "code", "name")?.id ?? ""),
      wbs_node_id: row.wbs_code ? String(findBy(wbs, row.wbs_code, "code", "name")?.id ?? "") : null,
      category: category(row.category ?? "") ?? "",
      amount: toNumber(row.amount), qty: toNumber(row.qty) ?? 0, hours: toNumber(row.hours) ?? 0
    };
  }
  return <ImportPage title="Add budget lines from Excel" fileName="budget.csv" onClose={onClose} onDone={onDone}
    intro="Bring in the whole budget at once. Each row is one budget line."
    fields={[
      { key: "cost_code", label: "Cost code", required: true, example: "03-200", help: "must already be in Company lists → Cost codes" },
      { key: "category", label: "Type of cost", required: true, example: "Materials", help: "Labour, Materials, Machines, Subcontract or Overheads" },
      { key: "amount", label: "Amount", required: true, example: "250000" },
      { key: "wbs_code", label: "Work package code", example: "1.2", help: "leave empty for the whole project" },
      { key: "qty", label: "Quantity", example: "120" },
      { key: "hours", label: "Hours", example: "" }
    ]}
    check={(row) => {
      const value = input(row);
      if (!value.cost_code_id) return `Cost code "${row.cost_code}" not found`;
      if (!value.category) return `Type of cost "${row.category}" not known`;
      if (value.amount === undefined || value.amount === null || value.amount < 0) return "Amount is not a number";
      if (value.wbs_node_id === "") return `Work package "${row.wbs_code}" not found`;
      if (value.qty === undefined || value.hours === undefined) return "Quantity or hours is not a number";
      return null;
    }}
    save={(row) => { const value = input(row); return api.createBudgetLine(projectId, { ...value, amount: Number(value.amount), qty: Number(value.qty), hours: Number(value.hours) }); }} />;
}

function PromisedTab({ projectId }: TabProps) {
  const rows = useLoader(() => api.listCommitments(projectId), [projectId], [] as Row[]);
  const total = rows.data.reduce((sum, row) => sum + Number(row.remaining), 0);
  return <Panel title={`Money promised · ${money(total)} still to come`} icon={HandCoins}>
    <div className="grid gap-3 p-4">
      <Notice error={rows.error} />
    </div>
    <RowsTable rows={rows.data} empty={rows.loading ? "Loading…" : "Nothing promised yet. Approved purchase orders and subcontracts show here."} columns={[
      { label: "Reference", render: (row) => text(row.po_number ?? row.material, "Subcontract") },
      { label: "From", render: (row) => sourceLabels[String(row.source_type)] ?? text(row.source_type) },
      { label: "Agreed", right: true, render: (row) => money(row.amount) },
      { label: "Still to come", right: true, render: (row) => <strong>{money(row.remaining)}</strong> },
      { label: "Received / claimed", render: (row) => <ProgressBar value={Number(row.amount) ? 1 - Number(row.remaining) / Number(row.amount) : 0} /> }
    ]} />
  </Panel>;
}

function SpentTab({ projectId }: TabProps) {
  const rows = useLoader(() => api.listCostLedger(projectId), [projectId], [] as Row[]);
  const [category, setCategory] = useState("");
  const shown = rows.data.filter((row) => !category || row.category === category);
  const total = shown.reduce((sum, row) => sum + Number(row.amount), 0);
  const counts = (value: string) => rows.data.filter((row) => row.category === value).length;
  return <Panel title={`Money spent · ${money(total)}`} icon={ReceiptText} download={`/api/cost/projects/${projectId}/cost-ledger/export.csv`}>
    <div className="grid gap-3 p-4">
      <div className="flex items-start gap-2 text-sm text-slate-600">Every cost booked to this project, newest first.<HelpTip>Costs are added for you: labour and machine hours when a daily report is approved, materials when they are used from the store, and subcontract claims when they are approved.</HelpTip></div>
      <FilterChips value={category} onChange={setCategory} options={[{ value: "", label: "All", count: rows.data.length }, ...categoryOptions.map((option) => ({ ...option, count: counts(option.value) })).filter((option) => option.count > 0)]} />
      <Notice error={rows.error} />
    </div>
    <RowsTable rows={shown} empty={rows.loading ? "Loading…" : "Nothing spent yet. Costs appear when daily reports are approved and materials are used."} columns={[
      { label: "Date", render: (row) => day(row.txn_date) },
      { label: "Type of cost", render: (row) => categoryLabel[String(row.category)] ?? text(row.category) },
      { label: "Cost code", render: (row) => text(row.cost_code, "No code") },
      { label: "From", render: (row) => <span className="inline-flex flex-wrap items-center gap-1">{sourceLabels[String(row.source_type)] ?? text(row.source_type)}{row.reversal_of ? <Pill tone="amber">Reversed</Pill> : null}</span> },
      { label: "Quantity", right: true, render: (row) => num(row.qty) },
      { label: "Rate", right: true, render: (row) => money(row.rate) },
      { label: "Amount", right: true, render: (row) => <strong className={Number(row.amount) < 0 ? "text-rose-700" : ""}>{money(row.amount)}</strong> }
    ]} />
  </Panel>;
}

function RatesTab({ projectId, can, refs, onMaterialPrices }: TabProps & { onMaterialPrices: () => void }) {
  const labour = useLoader(() => can("labour_rates.view") ? api.listLabourRates() : Promise.resolve([] as Row[]), [], [] as Row[]);
  const plant = useLoader(() => can("equipment_rates.view") ? api.listEquipmentRates() : Promise.resolve([] as Row[]), [], [] as Row[]);
  const unpriced = useLoader(() => can("cost_items.view") ? api.listUnpricedLines(projectId) : Promise.resolve([] as Row[]), [projectId], [] as Row[]);
  const [adding, setAdding] = useState<"labour" | "plant" | null>(null);
  const kinds = [...(can("labour_rates.view") ? [{ value: "Labour", label: "Labour", count: labour.data.length }] : []), ...(can("equipment_rates.view") ? [{ value: "Plant", label: "Machines", count: plant.data.length }] : [])];
  const [kind, setKind] = useState(kinds[0]?.value ?? "Labour");
  const [search, setSearch] = useState("");
  const action = useAction();
  const active = (row: Row) => String(row.effective_from).slice(0, 10) <= today() && (!row.effective_to || String(row.effective_to).slice(0, 10) >= today());
  const shownLabour = labour.data.filter((row) => `${row.worker_name ?? ""} ${row.trade_name ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const shownPlant = plant.data.filter((row) => `${row.equipment_name ?? ""} ${row.equipment_class ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const period = (row: Row) => `${day(row.effective_from)}${row.effective_to ? ` to ${day(row.effective_to)}` : " onwards"}`;

  async function postMissing() {
    const result = await action.run(() => api.postMissingCosts(projectId));
    if (!result) return;
    action.setNotice(result.posted > 0
      ? `Cost added for ${result.posted} line${result.posted === 1 ? "" : "s"}.${result.still_missing ? ` ${result.still_missing} still have no rate for their date.` : ""}`
      : "Nothing added. First add a rate that covers the date of the daily report.");
    void unpriced.reload();
  }

  if (adding) return <RateDialog kind={adding} refs={refs} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); action.setNotice(unpriced.data.length ? "Rate added. Now press \"Add the missing costs\" below." : "Rate added."); void labour.reload(); void plant.reload(); }} />;

  return <div className="grid gap-4">
    <Notice error={action.error ?? labour.error ?? plant.error ?? unpriced.error} notice={action.notice} onClose={action.clear} />
    <p className="text-sm text-slate-600">Labour and machine rates are set here. Material prices come from each material's usual supplier: <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={onMaterialPrices}>Company lists → Materials → Suppliers →</button></p>
    {unpriced.data.length > 0 && <Panel title={`Approved hours with no cost (${unpriced.data.length})`} icon={AlertTriangle} action={can("daily_logs.approve") ? "Add the missing costs" : undefined} onAction={() => void postMissing()} primaryAction>
      <div className="px-4 pt-4"><Hint>No rate was set for these hours. Add the rate below, then press "Add the missing costs".</Hint></div>
      <RowsTable rows={unpriced.data} columns={[
        { label: "Worker / machine", render: (row) => text(row.name) },
        { label: "Report date", render: (row) => day(row.log_date) },
        { label: "Type", render: (row) => text(row.kind) },
        { label: "Hours", right: true, render: (row) => num(row.hours) }
      ]} />
    </Panel>}
    <Panel title={kind === "Labour" ? "Labour rates (per hour)" : "Machine rates (per hour)"} icon={CircleDollarSign}
      action={kind === "Labour" ? (can("labour_rates.create") ? "Add labour rate" : undefined) : (can("equipment_rates.create") ? "Add machine rate" : undefined)}
      onAction={() => setAdding(kind === "Labour" ? "labour" : "plant")} primaryAction>
      <div className="grid gap-3 p-4">
        {kinds.length > 1 && <FilterChips value={kind} onChange={(value) => { setKind(value); setSearch(""); }} options={kinds} label="Rates for" />}
        <SearchToolbar value={search} onChange={setSearch} placeholder={kind === "Labour" ? "Search worker or trade" : "Search machine or class"} />
      </div>
      {kind === "Labour"
        ? <RowsTable rows={shownLabour} empty={labour.loading ? "Loading…" : "No labour rates yet. Until you add them, approved hours are booked with no cost."} columns={[
          { label: "For", render: (row) => row.worker_name ? `${text(row.worker_name)} · one worker` : `${text(row.trade_name)} · whole trade` },
          { label: "Normal", right: true, render: (row) => money(row.regular) },
          { label: "Overtime", right: true, render: (row) => money(row.overtime) },
          { label: "Valid", render: period },
          { label: "In use now", render: (row) => active(row) ? <Pill tone="green">In use</Pill> : "No" }
        ]} />
        : <RowsTable rows={shownPlant} empty={plant.loading ? "Loading…" : "No machine rates yet."} columns={[
          { label: "For", render: (row) => row.equipment_name ? `${text(row.equipment_name)} · one machine` : `${text(row.equipment_class)} · all of this kind` },
          { label: "Working", right: true, render: (row) => money(row.hourly) },
          { label: "Standing idle", right: true, render: (row) => money(row.idle_hourly) },
          { label: "Valid", render: period },
          { label: "In use now", render: (row) => active(row) ? <Pill tone="green">In use</Pill> : "No" }
        ]} />}
    </Panel>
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
  const targets = kind === "labour" ? [{ value: "trade", label: "Everyone in a trade" }, { value: "worker", label: "One worker" }] : [{ value: "class", label: "All machines of one kind" }, { value: "machine", label: "One machine" }];
  return <Dialog inline title={kind === "labour" ? "Add a labour rate" : "Add a machine rate"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-semibold text-slate-700">Who is this rate for?</legend>
      <div className="grid gap-2 sm:grid-cols-2">{targets.map((option) => <label key={option.value} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 text-sm font-semibold ${form.target === option.value ? "border-[#173b63] bg-[#e8eef6] text-[#173b63]" : "border-slate-300 text-slate-700"}`}>
        <input type="radio" name="target" className="size-4" checked={form.target === option.value} onChange={() => set("target")(option.value)} />{option.label}
      </label>)}</div>
    </fieldset>
    <div className="grid gap-4 sm:grid-cols-2">
      {form.target === "trade" && <label className={`${labelClass} sm:col-span-2`}><span>Trade<Req /></span><Select required value={form.trade_id} onChange={set("trade_id")} options={refs.options("trades")} placeholder="Choose…" /></label>}
      {form.target === "worker" && <label className={`${labelClass} sm:col-span-2`}><span>Worker<Req /></span><Select required value={form.worker_id} onChange={set("worker_id")} options={refs.options("workers")} placeholder="Choose…" /></label>}
      {form.target === "machine" && <label className={`${labelClass} sm:col-span-2`}><span>Machine<Req /></span><Select required value={form.equipment_id} onChange={set("equipment_id")} options={refs.options("equipment")} placeholder="Choose…" /></label>}
      {form.target === "class" && <label className={`${labelClass} sm:col-span-2`}><span>Kind of machine<Req /></span>{classes.length ? <Select required value={form.equipment_class} onChange={set("equipment_class")} options={classes} placeholder="Choose…" /> : <input required value={form.equipment_class} onChange={(event) => set("equipment_class")(event.target.value)} placeholder="e.g. Excavator 20t" className={inputClass} />}</label>}
      <label className={labelClass}><span>{kind === "labour" ? "Normal rate per hour" : "Working rate per hour"}<Req /></span><input type="number" inputMode="decimal" min={0} step="any" required value={form.first} onChange={(event) => set("first")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}><span>{kind === "labour" ? "Overtime rate per hour" : "Standing idle rate per hour"}<Req /></span><input type="number" inputMode="decimal" min={0} step="any" required value={form.second} onChange={(event) => set("second")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}><span>Starts on<Req /></span><input type="date" required value={form.effective_from} onChange={(event) => set("effective_from")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Ends on — leave empty if it continues<input type="date" value={form.effective_to} onChange={(event) => set("effective_to")(event.target.value)} className={inputClass} /></label>
    </div>
  </Dialog>;
}
