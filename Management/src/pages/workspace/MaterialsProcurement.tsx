import { Fragment, useState, type FormEvent } from "react";
import { ChevronRight, Download, FileSpreadsheet, FileText, Package } from "lucide-react";
import { ImportPage, findBy, toNumber, type ImportRow } from "./modules/importer";
import { api, type ActivityRecord, type MaterialAlert, type MaterialPlan, type MaterialPlanLine, type Row } from "../../lib/api";
import {
  Dialog, Empty, Hint, LineGrid, ModuleFrame, Notice, Pagination, Panel, Pill, ProgressBar, SearchToolbar, Select, TabBar, day, inputClass, labelClass,
  RowsTable, money, num, rowButton, secondaryButtonClass, takeRemembered, tdClass, text, today, useAction, useLoader, usePage, Req, FormTabs, type Column as SharedColumn, type GridColumn } from "./modules/components";
import { useRefs, type Refs } from "./modules/refs";
import { materialAlertHelp, materialAlertTone, needsOrdering } from "./modules/readiness";
import type { Can, ModulePageProps } from "./modules/types";

type Column = SharedColumn<Row>;

function LinesPreview({ load, columns }: { load: () => Promise<Row[]>; columns: Column[] }) {
  const lines = useLoader(load, [], [] as Row[]);
  const { rows, ...paging } = usePage(lines.data);
  if (lines.loading) return <p className="text-sm text-slate-600">Loading…</p>;
  if (lines.error) return <p className="text-sm text-red-700">{lines.error}</p>;
  return <><table className="w-full min-w-[420px] text-left"><thead><tr>{columns.map((column) => <th key={column.label} className={`px-3 py-2 text-xs font-semibold text-slate-600 ${column.right ? "text-right" : ""}`}>{column.label}</th>)}</tr></thead>
    <tbody>{rows.map((line, index) => <tr key={String(line.id ?? index)} className="border-t border-slate-200/70">{columns.map((column) => <td key={column.label} className={`px-3 py-2 text-sm text-slate-700 ${column.right ? "text-right tabular-nums" : ""}`}>{column.render(line)}</td>)}</tr>)}</tbody></table>
    <Pagination {...paging} /></>;
}

interface MaterialsTab { key: string; label: string; needs: string; step?: boolean }
const tabs: MaterialsTab[] = [
  { key: "Requirements", label: "What to order", needs: "material_requirements.view", step: true },
  { key: "Requisitions", label: "Requests", needs: "requisitions.view", step: true },
  { key: "Purchase orders", label: "Purchase orders", needs: "purchase_orders.view", step: true },
  { key: "Goods receipts", label: "Deliveries", needs: "goods_receipts.view", step: true },
  { key: "Stock", label: "Stock", needs: "stock.view", step: true },
  { key: "Bill of Quantities (BOQ)", label: "Bill of Quantities", needs: "boq.view" },
  { key: "Subcontracts", label: "Subcontracts", needs: "subcontracts.view" }
];

function FlowTabs({ items, active, onChange, counts }: { items: MaterialsTab[]; active: string; onChange: (key: string) => void; counts: Record<string, number | undefined> }) {
  const steps = items.filter((tab) => tab.step);
  const others = items.filter((tab) => !tab.step);
  const button = (tab: MaterialsTab, number?: number) => {
    const on = tab.key === active;
    return <button key={tab.key} type="button" aria-current={on ? "page" : undefined} onClick={() => onChange(tab.key)} className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition ${on ? "bg-[#173b63] text-white" : "text-slate-700 hover:bg-slate-100"}`}>
      {number !== undefined && <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${on ? "bg-white/20" : "bg-slate-100 text-slate-700"}`}>{number}</span>}
      {tab.label}
      {counts[tab.key] ? <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${on ? "bg-amber-300 text-amber-950" : "bg-amber-100 text-amber-800"}`}>{counts[tab.key]}</span> : null}
    </button>;
  };
  return <nav aria-label="Materials steps" className="flex flex-wrap items-center gap-x-1 gap-y-2 rounded-xl border border-slate-200 bg-white p-2">
    {steps.map((tab, index) => <Fragment key={tab.key}>{index > 0 && <ChevronRight size={16} aria-hidden className="hidden shrink-0 text-slate-400 sm:block" />}{button(tab, index + 1)}</Fragment>)}
    {others.length > 0 && <span className="flex flex-wrap items-center gap-1 sm:ml-auto sm:border-l sm:border-slate-200 sm:pl-2"><span className="px-1 text-xs font-semibold text-slate-500">Also</span>{others.map((tab) => button(tab))}</span>}
  </nav>;
}

export function MaterialsProcurement({ projectLabel, selectedProjectId, can, summary, onRefresh }: ModulePageProps) {
  const visible = tabs.filter((tab) => can(tab.needs));
  const approvals = summary?.approvals;
  const [savedTab, setTab] = useState(() => takeRemembered("tab.materials") ?? visible[0]?.key ?? "Requirements");
  const tab = visible.some((item) => item.key === savedTab) ? savedTab : visible[0]?.key;
  const [receiveFrom, setReceiveFrom] = useState<Row | null>(null);
  const [startRequest] = useState(() => Boolean(takeRemembered("materials.newRequest")));
  const refs = useRefs(selectedProjectId, ["materials", "units", "cost-codes", "wbs", "stores", "suppliers", "subcontractors"]);
  const counts = {
    Requisitions: can("requisitions.approve") ? approvals?.requisitions : undefined,
    "Purchase orders": can("purchase_orders.approve") ? approvals?.purchase_orders : undefined,
    "Goods receipts": can("goods_receipts.approve") ? approvals?.goods_receipts : undefined,
    Requirements: summary?.materials_to_order
  };
  const props = { projectId: selectedProjectId, can, refs, onChanged: onRefresh };

  if (receiveFrom && selectedProjectId) return <ReceiptDialog {...props} po={receiveFrom} onClose={() => setReceiveFrom(null)} onSaved={() => { setReceiveFrom(null); setTab("Goods receipts"); onRefresh(); }} />;

  return <ModuleFrame title="Materials" description="Work out what to order, ask for it, order it, receive it and keep track of stock." projectLabel={projectLabel}>
    {!selectedProjectId ? <Panel title="Materials" icon={Package}><Empty>Select a project first.</Empty></Panel> : <>
      <FlowTabs items={visible} active={tab ?? ""} onChange={setTab} counts={counts} />
      {tab === "Bill of Quantities (BOQ)" && <BoqTab {...props} />}
      {tab === "Requirements" && <RequirementsTab {...props} />}
      {tab === "Requisitions" && <RequisitionsTab {...props} startNew={startRequest} />}
      {tab === "Purchase orders" && <PurchaseOrdersTab {...props} onReceive={(po) => setReceiveFrom(po)} />}
      {tab === "Goods receipts" && <GoodsReceiptsTab {...props} />}
      {tab === "Stock" && <StockTab {...props} />}
      {tab === "Subcontracts" && <SubcontractsTab {...props} />}
      <div className="flex justify-end">
        <a href={`/api/resources/projects/${selectedProjectId}/procurement/export.xlsx`} className={secondaryButtonClass}><Download size={16} />Download everything to Excel</a>
      </div>
    </>}
  </ModuleFrame>;
}

interface TabProps { projectId: string; can: Can; refs: Refs; onChanged: () => void }

function BoqTab({ projectId, can, refs, onChanged }: TabProps) {
  const list = useLoader(() => api.listBoq(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [editing, setEditing] = useState<Row | null>(null);
  const [importing, setImporting] = useState(false);
  const total = list.data.reduce((sum, row) => sum + Number(row.amount ?? Number(row.qty) * Number(row.rate)), 0);
  async function remove(row: Row) {
    if (!window.confirm(`Delete BOQ item ${text(row.item_no)}?`)) return;
    if (await action.run(() => api.deleteBoqItem(projectId, String(row.id)), "BOQ item deleted.") !== undefined) { void list.reload(); onChanged(); }
  }
  if (editing) return <BoqDialog projectId={projectId} refs={refs} row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); action.setNotice("BOQ item saved."); void list.reload(); onChanged(); }} />;
  if (importing) return <BoqImport projectId={projectId} refs={refs} onClose={() => setImporting(false)} onDone={(added) => { setImporting(false); void list.reload(); onChanged(); if (added) action.setNotice(`${added} BOQ item${added === 1 ? "" : "s"} added.`); }} />;
  return <Panel title={`Bill of Quantities · total ${money(total)}`} icon={Package} action={can("boq.create") ? "Add item" : undefined} onAction={() => setEditing({})} primaryAction>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
      {can("boq.create") && <div><button type="button" className={secondaryButtonClass} onClick={() => setImporting(true)}><FileSpreadsheet size={16} />Add many from Excel</button></div>}
    </div>
    <RowsTable rows={list.data} empty="No BOQ items yet." columns={[
      { label: "Item", render: (row) => <strong className="text-slate-800">{text(row.item_no)}</strong> },
      { label: "Description", render: (row) => text(row.description) },
      { label: "WBS", render: (row) => text(row.wbs_code) },
      { label: "Cost code", render: (row) => text(row.cost_code) },
      { label: "Quantity", right: true, render: (row) => `${num(row.qty)} ${text(row.unit_code, "")}` },
      { label: "Rate", right: true, render: (row) => money(row.rate) },
      { label: "Amount", right: true, render: (row) => <strong>{money(row.amount ?? Number(row.qty) * Number(row.rate))}</strong> }
    ]} onEdit={can("boq.edit") ? setEditing : undefined} actions={can("boq.delete") ? (row) => <button type="button" className={rowButton("red")} onClick={() => void remove(row)}>Delete</button> : undefined} footer={<tfoot><tr className="border-t-2 border-slate-200"><td colSpan={6} className={`${tdClass} text-right font-bold`}>Total</td><td className={`${tdClass} text-right font-extrabold tabular-nums`}>{money(total)}</td><td /></tr></tfoot>} />
  </Panel>;
}

function BoqImport({ projectId, refs, onClose, onDone }: { projectId: string; refs: Refs; onClose: () => void; onDone: (added: number) => void }) {
  const units = (refs.rows.units ?? []) as Row[];
  const wbs = (refs.rows.wbs ?? []) as Row[];
  const codes = (refs.rows["cost-codes"] ?? []) as Row[];
  const lookup = (rows: Row[], value: string | undefined) => value?.trim() ? findBy(rows, value, "code", "name")?.id : null;
  function check(row: ImportRow) {
    const qty = toNumber(row.qty);
    const rate = toNumber(row.rate);
    if (qty === undefined || qty === null) return "Quantity is not a number";
    if (rate === undefined || rate === null) return "Rate is not a number";
    if (lookup(units, row.unit) === undefined) return `Unit "${row.unit}" not found`;
    if (lookup(wbs, row.wbs) === undefined) return `Work package "${row.wbs}" not found`;
    if (lookup(codes, row.cost_code) === undefined) return `Cost code "${row.cost_code}" not found`;
    return null;
  }
  return <ImportPage title="Add BOQ items from Excel" fileName="boq.csv" onClose={onClose} onDone={onDone} check={check}
    intro="Copy the bill of quantities from Excel. Each row is one item."
    save={(row) => api.createBoqItem(projectId, {
      item_no: row.item_no.trim(), description: row.description.trim(), qty: Number(toNumber(row.qty)), rate: Number(toNumber(row.rate)),
      unit_id: lookup(units, row.unit) as string | null, wbs_node_id: lookup(wbs, row.wbs) as string | null, cost_code_id: lookup(codes, row.cost_code) as string | null
    })}
    fields={[
      { key: "item_no", label: "Item no.", required: true, example: "3.2.1" },
      { key: "description", label: "Description", required: true, example: "Grade 25 concrete in ground slab" },
      { key: "unit", label: "Unit", example: "m3", help: "must already be in Company setup → Units" },
      { key: "qty", label: "Quantity", required: true, example: "42.5" },
      { key: "rate", label: "Rate", required: true, example: "28500" },
      { key: "wbs", label: "Work package", example: "1.3", help: "code or name from Work breakdown" },
      { key: "cost_code", label: "Cost code", example: "03-200" }
    ]} />;
}

function BoqDialog({ projectId, refs, row, onClose, onSaved }: { projectId: string; refs: Refs; row: Row; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ item_no: text(row.item_no, ""), description: text(row.description, ""), qty: text(row.qty, ""), rate: text(row.rate, ""), unit_id: text(row.unit_id, ""), wbs_node_id: text(row.wbs_node_id, ""), cost_code_id: text(row.cost_code_id, "") });
  const action = useAction();
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = { item_no: form.item_no, description: form.description, qty: Number(form.qty), rate: Number(form.rate), unit_id: form.unit_id || null, wbs_node_id: form.wbs_node_id || null, cost_code_id: form.cost_code_id || null };
    if (await action.run(() => row.id ? api.updateBoqItem(projectId, String(row.id), input) : api.createBoqItem(projectId, input)) !== undefined) onSaved();
  }
  return <Dialog inline title={row.id ? `Edit BOQ item ${text(row.item_no)}` : "Add BOQ item"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <FormTabs tabs={[
    { label: "The item", required: true, content: <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}><span>Item no.<Req /></span><input required value={form.item_no} onChange={(event) => set("item_no")(event.target.value)} placeholder="e.g. 3.2.1" className={inputClass} /></label>
      <label className={labelClass}>Unit<Select value={form.unit_id} onChange={set("unit_id")} options={refs.options("units")} placeholder="Not set" /></label>
      <label className={`${labelClass} sm:col-span-2`}><span>Description<Req /></span><input required value={form.description} onChange={(event) => set("description")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}><span>Quantity<Req /></span><input type="number" inputMode="decimal" min={0} step="any" required value={form.qty} onChange={(event) => set("qty")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}><span>Rate<Req /></span><input type="number" inputMode="decimal" min={0} step="any" required value={form.rate} onChange={(event) => set("rate")(event.target.value)} className={inputClass} /></label>
      <p className="text-right text-base text-slate-700 sm:col-span-2">Amount: <strong>{money(Number(form.qty) * Number(form.rate))}</strong></p>
    </div> },
    { label: "Links", hint: "Link it to the work breakdown and a cost code so progress and costs line up with the contract.", content: <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}>Work breakdown item<Select value={form.wbs_node_id} onChange={set("wbs_node_id")} options={refs.options("wbs")} placeholder="Not linked" /></label>
      <label className={labelClass}>Cost code<Select value={form.cost_code_id} onChange={set("cost_code_id")} options={refs.options("cost-codes")} placeholder="Not set" /></label>
    </div> }
    ]} />
  </Dialog>;
}

const alertTone = materialAlertTone;
const alertHelp = materialAlertHelp;
const alertOrder: MaterialAlert[] = ["Too late", "Order now", "Delivery late", "Order soon", "No date", "Not due yet", "On order", "Covered"];
const requestable = needsOrdering;
const blankRequirement = { material_id: "", qty: "", need_by: "", boq_item_id: "", activity_id: "" };
type RequirementForm = typeof blankRequirement;

function RequirementsTab({ projectId, can, refs, onChanged }: TabProps) {
  const list = useLoader(() => api.listMaterialRequirements(projectId), [projectId], [] as Row[]);
  const plan = useLoader(() => api.getMaterialPlan(projectId), [projectId], null as MaterialPlan | null);
  const boq = useLoader(() => can("boq.view") ? api.listBoq(projectId) : Promise.resolve([] as Row[]), [projectId], [] as Row[]);
  const activities = useLoader(() => can("schedule_activities.view") ? api.listActivities(projectId) : Promise.resolve([] as ActivityRecord[]), [projectId], [] as ActivityRecord[]);
  const action = useAction();
  const [form, setForm] = useState(blankRequirement);
  const [adding, setAdding] = useState(false);
  const [requirementTab, setRequirementTab] = useState("Order plan");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<MaterialAlert | "">("");
  const [requestLines, setRequestLines] = useState<RequisitionLine[] | null>(null);
  const lines = plan.data?.lines ?? [];
  const urgent = lines.filter(requestable);
  const countOf = (status: MaterialAlert) => lines.filter((line) => line.status === status).length;
  const shownLines = lines.filter((line) => (!statusFilter || line.status === statusFilter)
    && `${line.material_code} ${line.material_name} ${line.activity_code ?? ""} ${line.activity_title ?? ""} ${line.boq_item_no ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const shownRequirements = list.data.filter((row) => `${row.material_code ?? ""} ${row.material_name ?? ""} ${row.boq_item_no ?? ""} ${row.activity_title ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const toRequest = (items: MaterialPlanLine[]) => setRequestLines(items.map((line) => ({ material_id: line.material_id, qty: line.short_qty, need_by: line.need_by })));
  const reloadAll = () => { void list.reload(); void plan.reload(); onChanged(); };

  async function add(event: FormEvent) {
    event.preventDefault();
    const created = await action.run(() => api.createMaterialRequirement(projectId, { material_id: form.material_id, qty: Number(form.qty), need_by: form.activity_id ? null : form.need_by || null, boq_item_id: form.boq_item_id || null, activity_id: form.activity_id || null }), "Material need added. The order plan has been updated.");
    if (created) { setAdding(false); setForm(blankRequirement); reloadAll(); }
  }
  async function remove(row: Row) {
    if (!window.confirm("Remove this material need?")) return;
    if (await action.run(() => api.deleteMaterialRequirement(projectId, String(row.id)), "Removed.") !== undefined) reloadAll();
  }

  if (adding) return <RequirementDialog form={form} setForm={setForm} boq={boq.data} activities={activities.data} refs={refs} busy={action.busy} error={action.error} onClose={() => { setAdding(false); action.clear(); }} onSubmit={add} />;
  if (requestLines) return <RequisitionDialog projectId={projectId} refs={refs} initial={requestLines} onClose={() => setRequestLines(null)} onSaved={() => { setRequestLines(null); action.setNotice("Request saved as a draft. Open Requests and press Send for approval."); onChanged(); }} />;

  return <div className="grid gap-4">
    <Notice error={action.error ?? list.error ?? plan.error} notice={action.notice} onClose={action.clear} />
    <section className="rounded-xl border border-slate-200 bg-white"><TabBar tabs={["Order plan", "Material needs"]} active={requirementTab} onChange={(value) => { setRequirementTab(value); setSearch(""); }} counts={{ "Order plan": urgent.length }} /></section>
    {requirementTab === "Order plan" && <Panel title="Order plan" icon={Package} action={urgent.length && can("requisitions.create") ? `Request all ${urgent.length} urgent` : undefined} onAction={() => toRequest(urgent)} primaryAction>
      <div className="grid gap-3 p-4">
        <div className="flex flex-wrap gap-2">{alertOrder.filter((status) => countOf(status) > 0).map((status) => <button key={status} type="button" title={alertHelp[status]} aria-pressed={statusFilter === status} onClick={() => setStatusFilter(statusFilter === status ? "" : status)} className={`inline-flex min-h-10 items-center rounded-full ${statusFilter === status ? "ring-2 ring-[#173b63] ring-offset-1" : ""}`}>
          <Pill tone={alertTone[status]}>{status} · {countOf(status)}</Pill>
        </button>)}</div>
        <SearchToolbar value={search} onChange={setSearch} placeholder="Search material or activity" />
      </div>
      <RowsTable rows={shownLines as unknown as Row[]} empty={plan.loading ? "Loading…" : lines.length ? "Nothing matches." : "No material needs yet. Add them under Material needs."} columns={[
        { label: "Material", render: (row) => `${text(row.material_code)} — ${text(row.material_name)}` },
        { label: "Status", render: (row) => { const line = row as unknown as MaterialPlanLine; return <span title={alertHelp[line.status]}><Pill tone={alertTone[line.status]}>{line.status}</Pill></span>; } },
        { label: "For", render: (row) => row.activity_code ? <span>{text(row.activity_code)} {text(row.activity_title)}</span> : row.boq_item_no ? `BOQ ${text(row.boq_item_no)}` : "—" },
        { label: "Needed", right: true, render: (row) => `${num(row.qty)} ${text(row.unit_code, "")}` },
        { label: "Still to order", right: true, render: (row) => Number(row.short_qty) > 0 ? <strong className="text-red-700">{num(row.short_qty)}</strong> : "—" },
        { label: "Needed on site", render: (row) => <span>{day(row.need_by)}{Boolean(row.activity_code && row.need_by) && <small className="block text-xs text-slate-600">activity start</small>}</span> },
        { label: "Order by", render: (row) => { const line = row as unknown as MaterialPlanLine; return line.short_qty > 0 && line.order_by ? <span className={line.order_by <= (plan.data?.today ?? today()) ? "font-semibold text-red-700" : ""}>{day(line.order_by)}</span> : "—"; } },
        { label: "Delivery time", right: true, render: (row) => `${num(row.lead_time_days)} days` },
        { label: "Arrives", render: (row) => row.arrives ? day(row.arrives) : "—" }
      ]} actions={can("requisitions.create") ? (row) => { const line = row as unknown as MaterialPlanLine; return line.short_qty > 0 ? <button type="button" className={rowButton()} onClick={() => toRequest([line])}>Request this</button> : null; } : undefined} />
    </Panel>}
    {requirementTab === "Material needs" && <Panel title="Material needs" icon={Package} action={can("material_requirements.create") ? "Add a material need" : undefined} onAction={() => setAdding(true)} primaryAction>
      <div className="grid gap-3 p-4">
        <SearchToolbar value={search} onChange={setSearch} placeholder="Search material needs" />
      </div>
      <RowsTable rows={shownRequirements} empty="No material needs match." columns={[
        { label: "Material", render: (row) => `${text(row.material_code)} — ${text(row.material_name)}` },
        { label: "Quantity", right: true, render: (row) => `${num(row.qty)} ${text(row.unit_code, "")}` },
        { label: "Needed on site", render: (row) => row.activity_id ? <span className="text-slate-600">When the activity starts</span> : day(row.need_by) },
        { label: "BOQ item", render: (row) => text(row.boq_item_no) },
        { label: "Activity", render: (row) => text(row.activity_title) }
      ]} actions={can("material_requirements.delete") ? (row) => <button type="button" className={rowButton("red")} onClick={() => void remove(row)}>Remove</button> : undefined} />
    </Panel>}
  </div>;
}

function RequirementDialog({ form, setForm, boq, activities, refs, busy, error, onClose, onSubmit }: { form: RequirementForm; setForm: (value: RequirementForm) => void; boq: Row[]; activities: ActivityRecord[]; refs: Refs; busy: boolean; error: string | null; onClose: () => void; onSubmit: (event: FormEvent) => void }) {
  const set = (key: keyof RequirementForm) => (value: string) => setForm({ ...form, [key]: value });
  const activity = activities.find((row) => row.id === form.activity_id);
  return <Dialog inline title="Add a material need" onClose={onClose} onSubmit={onSubmit} submitLabel="Add" busy={busy} error={error}>
    <FormTabs tabs={[
    { label: "The need", required: true, content: <div className="grid gap-4 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}><span>Which material?<Req /></span><Select required value={form.material_id} onChange={set("material_id")} options={refs.options("materials")} placeholder="Choose material…" /></label>
      <label className={labelClass}><span>How much?<Req /></span><input type="number" inputMode="decimal" min={0} step="any" required value={form.qty} onChange={(event) => set("qty")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Needed on site by<input type="date" disabled={Boolean(form.activity_id)} value={activity ? activity.start_date : form.need_by} onChange={(event) => set("need_by")(event.target.value)} className={inputClass} /></label>
    </div> },
    { label: "Links", hint: "Link it to an activity so the date follows the schedule, or to a Bill of Quantities item.", content: (activities.length > 0 || boq.length > 0) && <div className="grid gap-4 sm:grid-cols-2">
      {activities.length > 0 && <label className={`${labelClass} sm:col-span-2`}>For which activity?<Select value={form.activity_id} onChange={set("activity_id")} options={activities.filter((row) => row.status !== "Cancelled" && row.status !== "Completed").map((row) => ({ value: row.id, label: `${row.activity_code} ${row.title}${row.wbs_code ? ` · ${row.wbs_code}` : ""}` }))} placeholder="Not linked — use the date above" />
        <span className="font-normal text-slate-600">{activity ? `Needed when this activity starts (${day(activity.start_date)}). If the schedule changes, this date moves too.` : "Link an activity so the date follows the schedule."}</span></label>}
      {boq.length > 0 && <label className={`${labelClass} sm:col-span-2`}>Bill of Quantities item<Select value={form.boq_item_id} onChange={set("boq_item_id")} options={boq.map((row) => ({ value: String(row.id), label: `${text(row.item_no)} — ${text(row.description)}` }))} placeholder="Not linked" /></label>}
    </div> }
    ]} />
  </Dialog>;
}

type RequisitionLine = { material_id: string | null; qty: number; need_by: string | null };

function RequisitionDialog({ projectId, refs, initial, onClose, onSaved }: { projectId: string; refs: Refs; initial: RequisitionLine[]; onClose: () => void; onSaved: () => void }) {
  const [lines, setLines] = useState<RequisitionLine[]>(initial.length ? initial : [{ material_id: null, qty: 0, need_by: null }]);
  const [needBy, setNeedBy] = useState("");
  const action = useAction();
  const columns: GridColumn<RequisitionLine>[] = [
    { key: "material_id", label: "Material", type: "select", options: refs.options("materials"), width: "55%" },
    { key: "qty", label: "Quantity", type: "number" },
    { key: "need_by", label: "Needed by, if different", placeholder: "YYYY-MM-DD" }
  ];
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lines.length === 0 || lines.some((line) => !line.material_id || line.qty <= 0)) { action.setError("Every line needs a material and a quantity above zero."); return; }
    if (await action.run(() => api.createRequisition(projectId, { need_by: needBy || null, lines: lines.map((line) => ({ material_id: line.material_id, qty: line.qty, need_by: line.need_by || null })) }))) onSaved();
  }
  return <Dialog inline title="Request materials" onClose={onClose} onSubmit={submit} submitLabel="Save as draft" busy={action.busy} error={action.error}>
    <p className="max-w-3xl text-sm text-slate-600">List what you need. It is saved as a draft; send it for approval when it is complete.</p>
    <label className={`${labelClass} max-w-xs`}>Needed on site by<input type="date" min={today()} value={needBy} onChange={(event) => setNeedBy(event.target.value)} className={inputClass} /></label>
    <LineGrid title="Materials" rows={lines} columns={columns} onChange={setLines} blank={() => ({ material_id: null, qty: 0, need_by: null })} />
  </Dialog>;
}

function RequisitionsTab({ projectId, can, refs, onChanged, startNew = false }: TabProps & { startNew?: boolean }) {
  const list = useLoader(() => api.listRequisitions(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [creating, setCreating] = useState(startNew && can("requisitions.create"));
  const [rejecting, setRejecting] = useState<Row | null>(null);
  const [converting, setConverting] = useState<Row | null>(null);
  async function command(row: Row, name: "submit" | "approve" | "reject", body?: Row) {
    const labels = { submit: "Sent for approval.", approve: "Approved. A purchase order can now be created from it.", reject: "Sent back with your note." };
    if (await action.run(() => api.commandRequisition(projectId, String(row.id), name, body), labels[name])) { setRejecting(null); void list.reload(); onChanged(); }
  }
  if (creating) return <RequisitionDialog projectId={projectId} refs={refs} initial={[]} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); action.setNotice("Request saved as a draft. Press Send for approval when it is ready."); void list.reload(); }} />;
  if (rejecting) return <ReasonDialog title={`Send back ${text(rejecting.number, "this request")}`} busy={action.busy} error={action.error} onClose={() => { setRejecting(null); action.clear(); }} onSubmit={(reason) => void command(rejecting, "reject", { reason })} />;
  if (converting) return <ConvertDialog projectId={projectId} refs={refs} requisition={converting} onClose={() => setConverting(null)} onSaved={() => { setConverting(null); action.setNotice("Purchase order created. It now needs approval under Purchase orders."); void list.reload(); onChanged(); }} />;
  return <Panel title="Material requests" icon={Package} action={can("requisitions.create") ? "Request materials" : undefined} onAction={() => setCreating(true)} primaryAction>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
    </div>
    <RowsTable rows={list.data} expandLabel="Materials asked for" empty="No requests yet." columns={[
      { label: "Request", render: (row) => <strong className="text-slate-800">{text(row.number, "Draft")}</strong> },
      { label: "Materials", render: (row) => <span>{text(row.materials)} <small className="text-slate-600">({num(row.line_count)} lines)</small></span> },
      { label: "Needed by", render: (row) => day(row.need_by) },
      { label: "Asked by", render: (row) => text(row.requested_by_name) },
      { label: "Status", render: (row) => <div><Pill>{text(row.status)}</Pill>{row.status === "Rejected" && row.rejected_reason ? <small className="mt-1 block text-xs text-rose-700">{text(row.rejected_reason)}</small> : null}</div> }
    ]} expand={(row) => <LinesPreview load={() => api.listRequisitionLines(projectId, String(row.id))} columns={[
      { label: "Material", render: (line) => `${text(line.material_code)} — ${text(line.material_name)}` },
      { label: "Quantity", right: true, render: (line) => `${num(line.qty)} ${text(line.unit_code, "")}` },
      { label: "Needed by", render: (line) => day(line.need_by) }
    ]} />} actions={(row) => <>
      {(row.status === "Draft" || row.status === "Rejected") && can("requisitions.edit") && <button type="button" disabled={action.busy} className={rowButton()} onClick={() => void command(row, "submit")}>Send for approval</button>}
      {row.status === "Submitted" && can("requisitions.approve") && <>
        <button type="button" disabled={action.busy} className={rowButton("green")} onClick={() => void command(row, "approve")}>Approve</button>
        <button type="button" disabled={action.busy} className={rowButton("red")} onClick={() => setRejecting(row)}>Send back</button>
      </>}
      {row.status === "Approved" && can("purchase_orders.create") && <button type="button" className={rowButton()} onClick={() => setConverting(row)}>Create purchase order</button>}
    </>} />
  </Panel>;
}

function ConvertDialog({ projectId, refs, requisition, onClose, onSaved }: { projectId: string; refs: Refs; requisition: Row; onClose: () => void; onSaved: () => void }) {
  const lines = useLoader(() => api.listRequisitionLines(projectId, String(requisition.id)), [projectId, requisition.id], [] as Row[]);
  const [supplier, setSupplier] = useState("");
  const [requiredDate, setRequiredDate] = useState(text(requisition.need_by, "").slice(0, 10));
  const [costCode, setCostCode] = useState("");
  const [rates, setRates] = useState<Record<string, string>>({});
  const action = useAction();
  const total = lines.data.reduce((sum, line) => sum + Number(line.qty) * Number(rates[String(line.id)] || 0), 0);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supplier) { action.setError("Choose a supplier."); return; }
    const body = { company_supplier_id: supplier, required_date: requiredDate || null, cost_code_id: costCode || null, rates: Object.fromEntries(lines.data.map((line) => [String(line.id), Number(rates[String(line.id)] || 0)])) };
    if (await action.run(() => api.commandRequisition(projectId, String(requisition.id), "convert-to-po", body))) onSaved();
  }
  return <Dialog inline title={`Purchase order from ${text(requisition.number, "request")}`} onClose={onClose} onSubmit={submit} submitLabel="Create purchase order" busy={action.busy} error={action.error ?? lines.error}>
    {refs.options("suppliers").length === 0 && <Hint>No suppliers yet. Add them in Company setup.</Hint>}
    <FormTabs tabs={[
    { label: "Supplier and delivery", required: true, content: <div className="grid gap-4 sm:grid-cols-3">
      <label className={labelClass}><span>Supplier<Req /></span><Select required value={supplier} onChange={setSupplier} options={refs.options("suppliers", true)} placeholder="Choose supplier…" /></label>
      <label className={labelClass}>Deliver by<input type="date" value={requiredDate} onChange={(event) => setRequiredDate(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Cost code<Select value={costCode} onChange={setCostCode} options={refs.options("cost-codes")} placeholder="Not set" /></label>
    </div> },
    { label: "Prices", required: true, count: lines.data.length, content: <section className="rounded-xl border border-slate-200">
      <header className="border-b border-slate-100 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800">Prices</header>
      <ul className="divide-y divide-slate-100">{lines.data.map((line) => <li key={String(line.id)} className="grid items-center gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_8rem_10rem_8rem]">
        <span className="text-sm font-semibold text-slate-800">{text(line.material_code)} — {text(line.material_name)}</span>
        <span className="text-sm text-slate-700 sm:text-right">{num(line.qty)} {text(line.unit_code, "")}</span>
        <label className="grid gap-1 text-xs font-semibold text-slate-600 sm:block"><span className="sm:sr-only">Price per unit</span><input type="number" inputMode="decimal" min={0} step="any" required placeholder="Price per unit" value={rates[String(line.id)] ?? ""} onChange={(event) => setRates((current) => ({ ...current, [String(line.id)]: event.target.value }))} className={inputClass} /></label>
        <strong className="text-sm text-slate-900 sm:text-right">{money(Number(line.qty) * Number(rates[String(line.id)] || 0))}</strong>
      </li>)}</ul>
      <footer className="flex justify-between gap-3 border-t-2 border-slate-200 px-4 py-3 text-base"><span className="font-semibold text-slate-700">Order value</span><strong>{money(total)}</strong></footer>
    </section> }
    ]} />
  </Dialog>;
}

function PurchaseOrdersTab({ projectId, can, onChanged, onReceive }: TabProps & { onReceive: (po: Row) => void }) {
  const list = useLoader(() => api.listProcurementPurchaseOrders(projectId), [projectId], [] as Row[]);
  const action = useAction();
  async function approve(row: Row) {
    if (!window.confirm(`Approve ${text(row.po_number)} for ${money(row.lines_total)}? The amount is then counted against the budget.`)) return;
    if (await action.run(() => api.approvePurchaseOrder(projectId, String(row.id)), "Purchase order approved. The amount is now counted against the budget.")) { void list.reload(); onChanged(); }
  }
  return <Panel title="Purchase orders" icon={Package}>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
    </div>
    <RowsTable rows={list.data} expandLabel="Order lines" empty="No purchase orders yet. Create one from an approved request." columns={[
      { label: "Purchase order", render: (row) => <strong className="text-slate-800">{text(row.po_number)}</strong> },
      { label: "Supplier", render: (row) => text(row.supplier_name) },
      { label: "For", render: (row) => text(row.material) },
      { label: "Deliver by", render: (row) => day(row.required_date) },
      { label: "Value", right: true, render: (row) => money(Number(row.lines_total) || Number(row.order_value)) },
      { label: "Status", render: (row) => <Pill>{text(row.status)}</Pill> }
    ]} expand={(row) => <LinesPreview load={() => api.listPurchaseOrderLines(projectId, String(row.id))} columns={[
      { label: "Material", render: (line) => text(line.material_name ?? line.description) },
      { label: "Quantity", right: true, render: (line) => `${num(line.qty)} ${text(line.unit_code, "")}` },
      { label: "Price", right: true, render: (line) => money(line.rate) },
      { label: "Amount", right: true, render: (line) => money(line.amount) }
    ]} />} actions={(row) => <>
      {row.status === "Requested" && can("purchase_orders.approve") && <button type="button" disabled={action.busy} className={rowButton("green")} onClick={() => void approve(row)}>Approve</button>}
      {(row.status === "Ordered" || row.status === "In transit") && can("goods_receipts.create") && <button type="button" className={rowButton()} onClick={() => onReceive(row)}>Record delivery</button>}
      <a href={`/api/resources/projects/${projectId}/purchase-orders/${String(row.id)}/pdf`} target="_blank" rel="noreferrer" className={rowButton("slate")}><FileText size={16} />PDF</a>
    </>} />
  </Panel>;
}

type ReceiptLine = { purchase_order_line_id: string | null; material_id: string | null; qty_received: number; qty_rejected: number; unit_cost: number };

function ReceiptDialog({ projectId, refs, po, onClose, onSaved }: { projectId: string; refs: Refs; po?: Row; onClose: () => void; onSaved: () => void }) {
  const [lines, setLines] = useState<ReceiptLine[]>([]);
  const [loaded, setLoaded] = useState(!po);
  const [form, setForm] = useState({ store_id: refs.options("stores")[0]?.value ?? "", receipt_date: today(), delivery_note: "" });
  const action = useAction();
  useLoader(async () => {
    if (!po) return [];
    const poLines = await api.listPurchaseOrderLines(projectId, String(po.id));
    setLines(poLines.map((line) => ({ purchase_order_line_id: String(line.id), material_id: line.material_id ? String(line.material_id) : null, qty_received: Number(line.qty), qty_rejected: 0, unit_cost: Number(line.rate) })));
    setLoaded(true);
    return poLines;
  }, [projectId, po?.id], [] as Row[]);
  const columns: GridColumn<ReceiptLine>[] = [
    { key: "material_id", label: "Material", type: "select", options: refs.options("materials"), width: "36%" },
    { key: "qty_received", label: "Arrived", type: "number" },
    { key: "qty_rejected", label: "Refused — damaged or wrong", type: "number" },
    { key: "unit_cost", label: "Price per unit", type: "number" }
  ];
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.store_id) { action.setError("Choose the store the goods go into. Add a store under Stock if there is none."); return; }
    if (lines.length === 0 || lines.some((line) => !line.material_id)) { action.setError("Every line needs a material."); return; }
    if (lines.some((line) => line.qty_rejected > line.qty_received)) { action.setError("Refused quantity cannot be more than what arrived."); return; }
    if (await action.run(() => api.createGoodsReceipt(projectId, { purchase_order_id: po ? po.id : null, store_id: form.store_id, receipt_date: form.receipt_date, delivery_note: form.delivery_note || null, lines }))) onSaved();
  }
  return <Dialog inline title={po ? `Record delivery for ${text(po.po_number)}` : "Record a delivery"} onClose={onClose} onSubmit={submit} submitLabel="Save delivery" busy={action.busy} error={action.error}>
    <p className="max-w-3xl text-sm text-slate-600">Check what arrived against the delivery note. Change the quantities if something is short, and enter anything damaged or wrong as refused.</p>
    <FormTabs wide tabs={[
    { label: "The delivery", required: true, content: <div className="grid max-w-4xl gap-4 sm:grid-cols-3">
      <label className={labelClass}><span>Into which store?<Req /></span><Select required value={form.store_id} onChange={(value) => setForm((current) => ({ ...current, store_id: value }))} options={refs.options("stores")} placeholder="Choose store…" /></label>
      <label className={labelClass}><span>Date it arrived<Req /></span><input type="date" required max={today()} value={form.receipt_date} onChange={(event) => setForm((current) => ({ ...current, receipt_date: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>Delivery note number<input value={form.delivery_note} onChange={(event) => setForm((current) => ({ ...current, delivery_note: event.target.value }))} className={inputClass} /></label>
    </div> },
    { label: "What arrived", required: true, count: lines.length, content: loaded ? <LineGrid title="What arrived" rows={lines} columns={columns} onChange={setLines} blank={() => ({ purchase_order_line_id: null, material_id: null, qty_received: 0, qty_rejected: 0, unit_cost: 0 })} /> : <p className="text-sm text-slate-600">Loading the order lines…</p> }
    ]} />
  </Dialog>;
}

function GoodsReceiptsTab({ projectId, can, refs, onChanged }: TabProps) {
  const list = useLoader(() => api.listGoodsReceipts(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  async function post(row: Row) {
    if (await action.run(() => api.postGoodsReceipt(projectId, String(row.id)), "Added to stock.")) { void list.reload(); onChanged(); }
  }
  if (creating) return <ReceiptDialog projectId={projectId} refs={refs} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); action.setNotice("Delivery saved. Press Add to stock to put it into the store."); void list.reload(); onChanged(); }} />;
  return <Panel title="Deliveries" icon={Package} action={can("goods_receipts.create") ? "Record a delivery without an order" : undefined} onAction={() => setCreating(true)} primaryAction>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
    </div>
    <RowsTable rows={list.data} empty="No deliveries yet. Use Record delivery on a purchase order." columns={[
      { label: "Date", render: (row) => day(row.receipt_date) },
      { label: "Purchase order", render: (row) => text(row.po_number) },
      { label: "Supplier", render: (row) => text(row.supplier_name) },
      { label: "Store", render: (row) => text(row.store_code) },
      { label: "Accepted", render: (row) => <span className="text-sm">{text(row.summary)}</span> },
      { label: "Value", right: true, render: (row) => money(row.accepted_value) },
      { label: "Status", render: (row) => <Pill>{text(row.status)}</Pill> }
    ]} actions={(row) => row.status === "Draft" && can("goods_receipts.approve") ? <button type="button" disabled={action.busy} className={rowButton("green")} onClick={() => void post(row)}>Add to stock</button> : null} />
  </Panel>;
}

function StockTab({ projectId, can, refs, onChanged }: TabProps) {
  const list = useLoader(() => api.listStock(projectId), [projectId], [] as Row[]);
  const mismatches = useLoader(() => api.getLegacyStockMismatches(projectId).catch(() => [] as Row[]), [projectId], [] as Row[]);
  const action = useAction();
  const [addingStore, setAddingStore] = useState(false);
  const [moving, setMoving] = useState<Row | null>(null);
  const total = list.data.reduce((sum, row) => sum + Number(row.qty) * Number(row.weighted_average_cost), 0);
  const stores = refs.options("stores");
  if (addingStore) return <StoreDialog projectId={projectId} onClose={() => setAddingStore(false)} onSaved={() => { setAddingStore(false); refs.reload(); action.setNotice("Store added."); }} />;
  if (moving) return <MovementDialog projectId={projectId} refs={refs} row={moving} onClose={() => setMoving(null)} onSaved={(message) => { setMoving(null); action.setNotice(message); void list.reload(); onChanged(); }} />;
  return <div className="grid gap-4">
    <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
    <Panel title={`Stock on hand · worth ${money(total)}`} icon={Package} action={can("stock.edit") ? "Issue or move stock" : undefined} onAction={() => setMoving({})} primaryAction>
      <RowsTable rows={list.data.map((row): Row => ({ ...row, id: `${String(row.store_id)}-${String(row.material_id)}` }))} empty="No stock yet. Stock appears here when a delivery is added to stock." columns={[
        { label: "Material", render: (row) => `${text(row.material_code)} — ${text(row.material_name)}` },
        { label: "Store", render: (row) => text(row.store_code) },
        { label: "On hand", right: true, render: (row) => Number(row.qty) <= 0 ? <Pill tone="red">{num(row.qty)}</Pill> : num(row.qty) },
        { label: "Average price", right: true, render: (row) => money(row.weighted_average_cost) },
        { label: "Worth", right: true, render: (row) => money(Number(row.qty) * Number(row.weighted_average_cost)) }
      ]} actions={can("stock.edit") ? (row) => <button type="button" className={rowButton()} onClick={() => setMoving(row)}>Issue or move</button> : undefined} />
      {mismatches.data.length > 0 && <div className="border-t border-slate-100 p-4"><p className="mb-2 text-sm font-semibold text-amber-800">Old stock records that could not be matched to a material ({mismatches.data.length})</p><ul className="list-disc pl-5 text-sm text-slate-700">{mismatches.data.slice(0, 10).map((row, index) => <li key={String(row.id ?? index)}>{text(row.material_text)}: {text(row.reason)}</li>)}</ul></div>}
    </Panel>
    <Panel title="Stores" icon={Package} action={can("stores.create") ? "Add store" : undefined} onAction={() => setAddingStore(true)}>
      {stores.length === 0 ? <Empty>No stores yet. Add one so deliveries have somewhere to go.</Empty> : <div className="flex flex-wrap gap-2 p-4">{stores.map((store) => <Pill key={store.value} tone="blue">{store.label}</Pill>)}</div>}
    </Panel>
  </div>;
}

function StoreDialog({ projectId, onClose, onSaved }: { projectId: string; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ code: "", name: "" });
  const action = useAction();
  return <Dialog inline title="Add a store" onClose={onClose} onSubmit={async (event) => { event.preventDefault(); if (await action.run(() => api.createStore(projectId, form))) onSaved(); }} busy={action.busy} error={action.error}>
    <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <label className={labelClass}><span>Short code<Req /></span><input required value={form.code} onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))} placeholder="e.g. MAIN" className={inputClass} /></label>
      <label className={labelClass}><span>Name<Req /></span><input required value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. Main site store" className={inputClass} /></label>
    </div>
  </Dialog>;
}

function MovementDialog({ projectId, refs, row, onClose, onSaved }: { projectId: string; refs: Refs; row: Row; onClose: () => void; onSaved: (message: string) => void }) {
  const [form, setForm] = useState({ movement: "issue" as "issue" | "transfer" | "return", store_id: text(row.store_id, ""), to_store_id: "", material_id: text(row.material_id, ""), qty: "", cost_code_id: "" });
  const action = useAction();
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = { store_id: form.store_id, material_id: form.material_id, qty: Number(form.qty), to_store_id: form.movement === "transfer" ? form.to_store_id : null, cost_code_id: form.cost_code_id || null };
    const messages = { issue: "Issued from stock and charged to cost.", transfer: "Moved to the other store.", return: "Returned to stock and the cost credited back." };
    if (await action.run(() => api.postStockMovement(projectId, form.movement, input))) onSaved(messages[form.movement]);
  }
  const choices = [
    { value: "issue", label: "Use on the job", hint: "Take it out of the store. The cost is charged." },
    { value: "transfer", label: "Move to another store", hint: "No cost change." },
    { value: "return", label: "Return unused material", hint: "Put it back. The cost is credited." }
  ] as const;
  return <Dialog inline title="Issue or move stock" onClose={onClose} onSubmit={submit} submitLabel="Save" busy={action.busy} error={action.error}>
    <fieldset className="grid max-w-3xl gap-2 sm:grid-cols-3">
      <legend className="mb-2 text-sm font-semibold text-slate-700">What are you doing?</legend>
      {choices.map((choice) => <label key={choice.value} className={`grid cursor-pointer gap-1 rounded-xl border p-4 ${form.movement === choice.value ? "border-[#173b63] bg-[#e8eef6]" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
        <span className="flex items-center gap-2 text-sm font-semibold text-slate-900"><input type="radio" name="movement" value={choice.value} checked={form.movement === choice.value} onChange={() => set("movement")(choice.value)} />{choice.label}</span>
        <span className="text-xs text-slate-600">{choice.hint}</span>
      </label>)}
    </fieldset>
    <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <label className={labelClass}>{form.movement === "return" ? "Into store" : "From store"}<Select required value={form.store_id} onChange={set("store_id")} options={refs.options("stores")} placeholder="Choose store…" /></label>
      {form.movement === "transfer" && <label className={labelClass}><span>To store<Req /></span><Select required value={form.to_store_id} onChange={set("to_store_id")} options={refs.options("stores").filter((store) => store.value !== form.store_id)} placeholder="Choose store…" /></label>}
      <label className={labelClass}><span>Material<Req /></span><Select required value={form.material_id} onChange={set("material_id")} options={refs.options("materials")} placeholder="Choose material…" /></label>
      <label className={labelClass}><span>Quantity<Req /></span><input type="number" inputMode="decimal" min={0} step="any" required value={form.qty} onChange={(event) => set("qty")(event.target.value)} className={inputClass} /></label>
      {form.movement !== "transfer" && <label className={labelClass}>Cost code<Select value={form.cost_code_id} onChange={set("cost_code_id")} options={refs.options("cost-codes")} placeholder="Not set" /></label>}
    </div>
  </Dialog>;
}

function SubcontractsTab({ projectId, can, refs, onChanged }: TabProps) {
  const list = useLoader(() => api.listSubcontracts(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  const [claiming, setClaiming] = useState<Row | null>(null);
  const [coding, setCoding] = useState<Row | null>(null);
  const [code, setCode] = useState("");
  async function saveCode(event: FormEvent) {
    event.preventDefault();
    if (!coding) return;
    if (await action.run(() => api.setSubcontractCostCode(projectId, String(coding.id), code), "Cost code set. Its commitment and claims now show under that code.")) { setCoding(null); void list.reload(); onChanged(); }
  }
  if (creating) return <SubcontractDialog projectId={projectId} refs={refs} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); action.setNotice("Subcontract added and counted against the budget."); void list.reload(); onChanged(); }} />;
  if (claiming) return <ClaimDialog projectId={projectId} subcontract={claiming} onClose={() => setClaiming(null)} onSaved={() => { setClaiming(null); action.setNotice("Claim recorded."); void list.reload(); onChanged(); }} />;
  if (coding) return <Dialog inline title={`Cost code for ${text(coding.number)}`} onClose={() => { setCoding(null); action.clear(); }} onSubmit={saveCode} busy={action.busy} error={action.error}>
    <Hint>The commitment and every claim already posted for this subcontract move to this code in the cost report.</Hint>
    <label className={`${labelClass} max-w-md`}><span>Cost code<Req /></span><Select required value={code} onChange={setCode} options={refs.options("cost-codes")} placeholder="Choose…" /></label>
  </Dialog>;
  return <Panel title="Subcontracts" icon={Package} action={can("subcontracts.create") ? "New subcontract" : undefined} onAction={() => setCreating(true)} primaryAction>
    <div className="p-4"><Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} /></div>
    <RowsTable rows={list.data} expandLabel="Payment claims" empty="No subcontracts." columns={[
      { label: "Number", render: (row) => <strong className="text-slate-800">{text(row.number)}</strong> },
      { label: "Subcontractor", render: (row) => text(row.subcontractor_name) },
      { label: "Scope", render: (row) => text(row.description) },
      { label: "Cost code", render: (row) => row.cost_code_id ? text(row.cost_code) : can("subcontracts.edit") ? <button type="button" onClick={() => { setCode(""); setCoding(row); }}><Pill tone="amber">No cost code — set it</Pill></button> : <Pill tone="amber">No cost code</Pill> },
      { label: "Value", right: true, render: (row) => money(row.value) },
      { label: "Claimed", render: (row) => <div className="grid gap-0.5"><ProgressBar value={Number(row.value) ? Number(row.claimed) / Number(row.value) : 0} /><small className="text-xs text-slate-600">{money(row.claimed)} · retention held {money(row.retention_held)}</small></div> },
      { label: "Status", render: (row) => <Pill>{text(row.status)}</Pill> }
    ]} expand={(row) => <LinesPreview load={() => api.listSubcontractClaims(projectId, String(row.id))} columns={[
      { label: "Date", render: (claim) => day(claim.claim_date) },
      { label: "Gross", right: true, render: (claim) => money(claim.gross_amount) },
      { label: "Retention", right: true, render: (claim) => money(claim.retention_amount) },
      { label: "Net payable", right: true, render: (claim) => money(claim.net_amount) },
      { label: "Status", render: (claim) => text(claim.status) }
    ]} />} actions={can("subcontracts.approve") ? (row) => <button type="button" className={rowButton()} onClick={() => setClaiming(row)}>Record claim</button> : undefined} />
  </Panel>;
}

function SubcontractDialog({ projectId, refs, onClose, onSaved }: { projectId: string; refs: Refs; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ subcontractor_id: "", description: "", value: "", retention_percent: "5", cost_code_id: "", wbs_node_id: "" });
  const action = useAction();
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => api.createSubcontract(projectId, { subcontractor_id: form.subcontractor_id || null, description: form.description, value: Number(form.value), retention_percent: Number(form.retention_percent), cost_code_id: form.cost_code_id, wbs_node_id: form.wbs_node_id || null }))) onSaved();
  }
  return <Dialog inline title="New subcontract" onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <FormTabs tabs={[
    { label: "The contract", required: true, content: <div className="grid gap-4 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}><span>Subcontractor<Req /></span><Select required value={form.subcontractor_id} onChange={set("subcontractor_id")} options={refs.options("subcontractors", true)} placeholder="Choose subcontractor…" /></label>
      <label className={`${labelClass} sm:col-span-2`}><span>Scope of work<Req /></span><input required value={form.description} onChange={(event) => set("description")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}><span>Contract value<Req /></span><input type="number" inputMode="decimal" min={0} step="any" required value={form.value} onChange={(event) => set("value")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Retention %<input type="number" inputMode="decimal" min={0} max={100} step="any" value={form.retention_percent} onChange={(event) => set("retention_percent")(event.target.value)} className={inputClass} /></label>
    </div> },
    { label: "Cost and links", required: true, hint: "So the contract value and every claim show in the right budget line.", content: <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}><span>Cost code<Req /></span><Select required value={form.cost_code_id} onChange={set("cost_code_id")} options={refs.options("cost-codes")} placeholder="Choose…" /></label>
      <label className={labelClass}>Work breakdown item<Select value={form.wbs_node_id} onChange={set("wbs_node_id")} options={refs.options("wbs")} placeholder="Whole project" /></label>
    </div> }
    ]} />
  </Dialog>;
}

function ClaimDialog({ projectId, subcontract, onClose, onSaved }: { projectId: string; subcontract: Row; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ claim_date: today(), gross_amount: "", approve: true });
  const action = useAction();
  const retention = Number(form.gross_amount || 0) * Number(subcontract.retention_percent ?? 0) / 100;
  const left = Number(subcontract.value) - Number(subcontract.claimed);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => api.createSubcontractClaim(projectId, String(subcontract.id), { claim_date: form.claim_date, gross_amount: Number(form.gross_amount), approve: form.approve }))) onSaved();
  }
  return <Dialog inline title={`Claim on ${text(subcontract.number)}`} onClose={onClose} onSubmit={submit} submitLabel="Record claim" busy={action.busy} error={action.error}>
    <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <label className={labelClass}><span>Claim date<Req /></span><input type="date" required value={form.claim_date} onChange={(event) => setForm((current) => ({ ...current, claim_date: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>Gross amount · {money(left)} left to claim<input type="number" inputMode="decimal" min={0} max={left} step="any" required value={form.gross_amount} onChange={(event) => setForm((current) => ({ ...current, gross_amount: event.target.value }))} className={inputClass} /></label>
    </div>
    <p className="text-base text-slate-700">Retention {num(subcontract.retention_percent)}%: <strong>{money(retention)}</strong> · To pay: <strong>{money(Number(form.gross_amount || 0) - retention)}</strong></p>
    <label className="flex min-h-11 items-center gap-3 text-sm text-slate-800"><input type="checkbox" checked={form.approve} onChange={(event) => setForm((current) => ({ ...current, approve: event.target.checked }))} />Approve now and post the cost</label>
  </Dialog>;
}

function ReasonDialog({ title, busy, error, onClose, onSubmit }: { title: string; busy: boolean; error?: string | null; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return <Dialog inline title={title} onClose={onClose} onSubmit={(event) => { event.preventDefault(); onSubmit(reason.trim()); }} submitLabel="Send back" busy={busy} error={error}>
    <label className={`${labelClass} max-w-3xl`}><span>What needs to change? The person who asked will see this.<Req /></span><textarea autoFocus required rows={3} value={reason} onChange={(event) => setReason(event.target.value)} className={inputClass} /></label>
  </Dialog>;
}
