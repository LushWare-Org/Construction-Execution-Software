import { Fragment, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Download, FileText, Package, Plus } from "lucide-react";
import { api, type ActivityRecord, type MaterialAlert, type MaterialPlan, type MaterialPlanLine, type Row } from "../../lib/api";
import {
  Dialog, Empty, Hint, LineGrid, ModuleFrame, Notice, Pagination, Panel, Pill, ProgressBar, Select, TabBar, day, inputClass, labelClass,
  linkButtonClass, money, num, primaryButtonClass, secondaryButtonClass, takeRemembered, tdClass, text, thClass, today, useAction, useLoader, usePage, type GridColumn } from "./modules/components";
import { useRefs, type Refs } from "./modules/refs";
import { materialAlertHelp, materialAlertTone, needsOrdering } from "./modules/readiness";
import type { Can, ModulePageProps } from "./modules/types";

interface Column { label: string; render: (row: Row) => ReactNode; right?: boolean }

function RowsTable({ rows, columns, actions, expand, empty = "Nothing here yet.", footer }: { rows: Row[]; columns: Column[]; actions?: (row: Row) => ReactNode; expand?: (row: Row) => ReactNode; empty?: string; footer?: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  const { rows: pageRows, ...paging } = usePage(rows);
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return <><div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left">
    <thead><tr>{expand && <th className={`${thClass} w-8`} />}{columns.map((column) => <th key={column.label} className={`${thClass} ${column.right ? "text-right" : ""}`}>{column.label}</th>)}{actions && <th className={thClass}>Actions</th>}</tr></thead>
    <tbody>{pageRows.map((row) => {
      const id = String(row.id);
      return <Fragment key={id}>
        <tr className="border-t border-slate-100 hover:bg-slate-50">
          {expand && <td className="px-2"><button type="button" aria-label="Show lines" onClick={() => setOpen(open === id ? null : id)} className="grid size-7 place-items-center rounded text-slate-500 hover:bg-slate-100">{open === id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button></td>}
          {columns.map((column) => <td key={column.label} className={`${tdClass} ${column.right ? "text-right tabular-nums" : ""}`}>{column.render(row)}</td>)}
          {actions && <td className={tdClass}><div className="flex flex-wrap gap-3">{actions(row)}</div></td>}
        </tr>
        {expand && open === id && <tr className="bg-slate-50/70"><td colSpan={columns.length + 2} className="px-4 py-3">{expand(row)}</td></tr>}
      </Fragment>;
    })}</tbody>
    {footer}
  </table></div><Pagination {...paging} /></>;
}

function LinesPreview({ load, columns }: { load: () => Promise<Row[]>; columns: Column[] }) {
  const lines = useLoader(load, [], [] as Row[]);
  const { rows, ...paging } = usePage(lines.data);
  if (lines.loading) return <p className="text-xs text-slate-500">Loading lines…</p>;
  if (lines.error) return <p className="text-xs text-red-700">{lines.error}</p>;
  return <><table className="w-full text-left"><thead><tr>{columns.map((column) => <th key={column.label} className={`px-2 py-1 text-[10px] font-bold uppercase text-slate-500 ${column.right ? "text-right" : ""}`}>{column.label}</th>)}</tr></thead>
    <tbody>{rows.map((line, index) => <tr key={String(line.id ?? index)} className="border-t border-slate-200/70">{columns.map((column) => <td key={column.label} className={`px-2 py-1 text-xs text-slate-700 ${column.right ? "text-right tabular-nums" : ""}`}>{column.render(line)}</td>)}</tr>)}</tbody></table>
    <Pagination {...paging} /></>;
}

const tabs = [
  { name: "Bill of Quantities (BOQ)", needs: "boq.view" },
  { name: "Requirements", needs: "material_requirements.view" },
  { name: "Requisitions", needs: "requisitions.view" },
  { name: "Purchase orders", needs: "purchase_orders.view" },
  { name: "Goods receipts", needs: "goods_receipts.view" },
  { name: "Stock", needs: "stock.view" },
  { name: "Subcontracts", needs: "subcontracts.view" }
];

export function MaterialsProcurement({ projectLabel, selectedProjectId, can, summary, onRefresh }: ModulePageProps) {
  const visible = tabs.filter((tab) => can(tab.needs)).map((tab) => tab.name);
  const approvals = summary?.approvals;
  const [savedTab, setTab] = useState(() => takeRemembered("tab.materials") ?? visible[0] ?? "Bill of Quantities (BOQ)");
  const tab = visible.includes(savedTab) ? savedTab : visible[0];
  const [receiveFrom, setReceiveFrom] = useState<Row | null>(null);
  const refs = useRefs(selectedProjectId, ["materials", "units", "cost-codes", "wbs", "stores", "suppliers", "subcontractors"]);
  const counts = {
    Requisitions: can("requisitions.approve") ? approvals?.requisitions : undefined,
    "Purchase orders": can("purchase_orders.approve") ? approvals?.purchase_orders : undefined,
    "Goods receipts": can("goods_receipts.approve") ? approvals?.goods_receipts : undefined,
    Requirements: summary?.materials_to_order
  };
  const props = { projectId: selectedProjectId, can, refs, onChanged: onRefresh };

  return <ModuleFrame title="Materials & Procurement" description="Bill of Quantities (BOQ), requests, orders, deliveries and stock." projectLabel={projectLabel}>
    {!selectedProjectId ? <Panel title="Procurement" icon={Package}><Empty>Select a project first.</Empty></Panel> : <>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <a href={`/api/resources/projects/${selectedProjectId}/procurement/export.xlsx`} className={secondaryButtonClass}><Download size={14} />Export to Excel</a>
      </div>
      <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={visible} active={tab} onChange={setTab} counts={counts} /></section>
      {tab === "Bill of Quantities (BOQ)" && <BoqTab {...props} />}
      {tab === "Requirements" && <RequirementsTab {...props} />}
      {tab === "Requisitions" && <RequisitionsTab {...props} />}
      {tab === "Purchase orders" && <PurchaseOrdersTab {...props} onReceive={(po) => setReceiveFrom(po)} />}
      {tab === "Goods receipts" && <GoodsReceiptsTab {...props} />}
      {tab === "Stock" && <StockTab {...props} />}
      {tab === "Subcontracts" && <SubcontractsTab {...props} />}
      {receiveFrom && <ReceiptDialog {...props} po={receiveFrom} onClose={() => setReceiveFrom(null)} onSaved={() => { setReceiveFrom(null); setTab("Goods receipts"); onRefresh(); }} />}
    </>}
  </ModuleFrame>;
}

interface TabProps { projectId: string; can: Can; refs: Refs; onChanged: () => void }

function BoqTab({ projectId, can, refs, onChanged }: TabProps) {
  const list = useLoader(() => api.listBoq(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [editing, setEditing] = useState<Row | null>(null);
  const total = list.data.reduce((sum, row) => sum + Number(row.amount ?? Number(row.qty) * Number(row.rate)), 0);
  async function remove(row: Row) {
    if (!window.confirm(`Delete BOQ item ${text(row.item_no)}?`)) return;
    if (await action.run(() => api.deleteBoqItem(projectId, String(row.id)), "BOQ item deleted.") !== undefined) { void list.reload(); onChanged(); }
  }
  return <Panel title="Bill of Quantities (BOQ)" icon={Package} action={can("boq.create") ? "Add item" : undefined} onAction={() => setEditing({})} primaryAction>
    <div className="p-3"><Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} /></div>
    <RowsTable rows={list.data} empty="No BOQ items yet." columns={[
      { label: "Item", render: (row) => <strong className="text-slate-800">{text(row.item_no)}</strong> },
      { label: "Description", render: (row) => text(row.description) },
      { label: "WBS", render: (row) => text(row.wbs_code) },
      { label: "Cost code", render: (row) => text(row.cost_code) },
      { label: "Quantity", right: true, render: (row) => `${num(row.qty)} ${text(row.unit_code, "")}` },
      { label: "Rate", right: true, render: (row) => money(row.rate) },
      { label: "Amount", right: true, render: (row) => <strong>{money(row.amount ?? Number(row.qty) * Number(row.rate))}</strong> }
    ]} actions={can("boq.edit") || can("boq.delete") ? (row) => <>
      {can("boq.edit") && <button type="button" className={linkButtonClass} onClick={() => setEditing(row)}>Edit</button>}
      {can("boq.delete") && <button type="button" className="text-xs font-bold text-red-600" onClick={() => void remove(row)}>Delete</button>}
    </> : undefined} footer={<tfoot><tr className="border-t-2 border-slate-200"><td colSpan={6} className={`${tdClass} text-right font-bold`}>Total</td><td className={`${tdClass} text-right font-extrabold tabular-nums`}>{money(total)}</td><td /></tr></tfoot>} />
    {editing && <BoqDialog projectId={projectId} refs={refs} row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void list.reload(); onChanged(); }} />}
  </Panel>;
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
  return <Dialog title={row.id ? `Edit BOQ item ${text(row.item_no)}` : "Add BOQ item"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass}>Item no.<input required value={form.item_no} onChange={(event) => set("item_no")(event.target.value)} placeholder="e.g. 3.2.1" className={inputClass} /></label>
      <label className={labelClass}>Unit<Select value={form.unit_id} onChange={set("unit_id")} options={refs.options("units")} placeholder="Not set" /></label>
      <label className={`${labelClass} sm:col-span-2`}>Description<input required value={form.description} onChange={(event) => set("description")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Quantity<input type="number" min={0} step="any" required value={form.qty} onChange={(event) => set("qty")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Rate<input type="number" min={0} step="any" required value={form.rate} onChange={(event) => set("rate")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>WBS item<Select value={form.wbs_node_id} onChange={set("wbs_node_id")} options={refs.options("wbs")} placeholder="Not linked" /></label>
      <label className={labelClass}>Cost code<Select value={form.cost_code_id} onChange={set("cost_code_id")} options={refs.options("cost-codes")} placeholder="Not set" /></label>
    </div>
    <p className="text-right text-sm text-slate-600">Amount: <strong>{money(Number(form.qty) * Number(form.rate))}</strong></p>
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
    const created = await action.run(() => api.createMaterialRequirement(projectId, { material_id: form.material_id, qty: Number(form.qty), need_by: form.activity_id ? null : form.need_by || null, boq_item_id: form.boq_item_id || null, activity_id: form.activity_id || null }), "Requirement added.");
    if (created) { setAdding(false); setForm(blankRequirement); reloadAll(); }
  }
  async function remove(row: Row) {
    if (!window.confirm("Remove this requirement?")) return;
    if (await action.run(() => api.deleteMaterialRequirement(projectId, String(row.id)), "Requirement removed.") !== undefined) reloadAll();
  }

  return <div className="grid gap-3">
    <Notice error={action.error ?? list.error ?? plan.error} notice={action.notice} onClose={action.clear} />
    <section className="rounded-md border border-slate-200 bg-white"><TabBar tabs={["Order plan", "Requirements"]} active={requirementTab} onChange={(value) => { setRequirementTab(value); setSearch(""); }} counts={{ "Order plan": urgent.length }} /></section>
    {requirementTab === "Order plan" && <Panel title="Order plan" icon={Package} action={urgent.length && can("requisitions.create") ? `Request ${urgent.length} urgent` : undefined} onAction={() => toRequest(urgent)} primaryAction>
      <div className="grid gap-2 px-3 pt-3">
        <Hint>Latest order date = need-by − the material’s lead time − {plan.data?.buffer_days ?? 3} buffer day{plan.data?.buffer_days === 1 ? "" : "s"} (Settings). When a requirement is linked to an activity, its need-by follows the activity’s planned start, so a schedule change moves the order date. Stock and open purchase orders cover the earliest needs first.</Hint>
        <div className="flex flex-wrap gap-2">{alertOrder.filter((status) => countOf(status) > 0).map((status) => <button key={status} type="button" title={alertHelp[status]} onClick={() => setStatusFilter(statusFilter === status ? "" : status)} className={`rounded ${statusFilter === status ? "ring-2 ring-blue-500" : ""}`}>
          <Pill tone={alertTone[status]}>{status} · {countOf(status)}</Pill>
        </button>)}</div>
        <label className="flex h-9 max-w-sm items-center rounded border border-slate-200 px-3"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search material or activity…" className="w-full text-sm text-slate-700 outline-none" /></label>
      </div>
      <RowsTable rows={shownLines as unknown as Row[]} empty={plan.loading ? "Loading…" : lines.length ? "Nothing matches." : "No material requirements yet. Add them under Requirements."} columns={[
        { label: "Status", render: (row) => { const line = row as unknown as MaterialPlanLine; return <span title={alertHelp[line.status]}><Pill tone={alertTone[line.status]}>{line.status}</Pill></span>; } },
        { label: "Material", render: (row) => `${text(row.material_code)} — ${text(row.material_name)}` },
        { label: "For", render: (row) => row.activity_code ? <span>{text(row.activity_code)} {text(row.activity_title)}</span> : row.boq_item_no ? `BOQ ${text(row.boq_item_no)}` : "—" },
        { label: "Required", right: true, render: (row) => `${num(row.qty)} ${text(row.unit_code, "")}` },
        { label: "Short", right: true, render: (row) => Number(row.short_qty) > 0 ? <strong className="text-red-700">{num(row.short_qty)}</strong> : "—" },
        { label: "Need by", render: (row) => <span>{day(row.need_by)}{Boolean(row.activity_code && row.need_by) && <small className="block text-[10px] text-slate-500">from activity start</small>}</span> },
        { label: "Order by", render: (row) => { const line = row as unknown as MaterialPlanLine; return line.short_qty > 0 && line.order_by ? <span className={line.order_by <= (plan.data?.today ?? today()) ? "font-semibold text-red-700" : ""}>{day(line.order_by)}</span> : "—"; } },
        { label: "Lead time", right: true, render: (row) => `${num(row.lead_time_days)} d` },
        { label: "Delivery", render: (row) => row.arrives ? day(row.arrives) : "—" }
      ]} actions={can("requisitions.create") ? (row) => { const line = row as unknown as MaterialPlanLine; return line.short_qty > 0 ? <button type="button" className={linkButtonClass} onClick={() => toRequest([line])}>Request</button> : null; } : undefined} />
    </Panel>}
    {requirementTab === "Requirements" && <Panel title="Material requirements" icon={Package} action={can("material_requirements.create") ? "Add requirement" : undefined} onAction={() => setAdding(true)} primaryAction>
      <div className="p-3"><label className="flex h-9 max-w-sm items-center rounded border border-slate-200 px-3"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search requirements…" className="w-full text-sm text-slate-700 outline-none" /></label></div>
      <RowsTable rows={shownRequirements} empty="No material requirements match." columns={[
        { label: "Material", render: (row) => `${text(row.material_code)} — ${text(row.material_name)}` },
        { label: "Quantity", right: true, render: (row) => `${num(row.qty)} ${text(row.unit_code, "")}` },
        { label: "Need by", render: (row) => row.activity_id ? <span className="text-slate-500">Activity start</span> : day(row.need_by) },
        { label: "BOQ item", render: (row) => text(row.boq_item_no) },
        { label: "Activity", render: (row) => text(row.activity_title) }
      ]} actions={can("material_requirements.delete") ? (row) => <button type="button" className="text-xs font-bold text-red-600" onClick={() => void remove(row)}>Remove</button> : undefined} />
    </Panel>}
    {adding && <RequirementDialog form={form} setForm={setForm} boq={boq.data} activities={activities.data} refs={refs} busy={action.busy} error={action.error} onClose={() => setAdding(false)} onSubmit={add} />}
    {requestLines && <RequisitionDialog projectId={projectId} refs={refs} initial={requestLines} onClose={() => setRequestLines(null)} onSaved={() => { setRequestLines(null); action.setNotice("Requisition created as draft. Submit it from the Requisitions tab."); onChanged(); }} />}
  </div>;
}

function RequirementDialog({ form, setForm, boq, activities, refs, busy, error, onClose, onSubmit }: { form: RequirementForm; setForm: (value: RequirementForm) => void; boq: Row[]; activities: ActivityRecord[]; refs: Refs; busy: boolean; error: string | null; onClose: () => void; onSubmit: (event: FormEvent) => void }) {
  const set = (key: keyof RequirementForm) => (value: string) => setForm({ ...form, [key]: value });
  const activity = activities.find((row) => row.id === form.activity_id);
  return <Dialog title="Add material requirement" onClose={onClose} onSubmit={onSubmit} busy={busy} error={error}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}>Material<Select required value={form.material_id} onChange={set("material_id")} options={refs.options("materials")} placeholder="Choose material…" /></label>
      <label className={labelClass}>Quantity<input type="number" min={0} step="any" required value={form.qty} onChange={(event) => set("qty")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Need by<input type="date" disabled={Boolean(form.activity_id)} value={activity ? activity.start_date : form.need_by} onChange={(event) => set("need_by")(event.target.value)} className={inputClass} /></label>
      {activities.length > 0 && <label className={`${labelClass} sm:col-span-2`}>For activity (recommended)<Select value={form.activity_id} onChange={set("activity_id")} options={activities.filter((row) => row.status !== "Cancelled" && row.status !== "Completed").map((row) => ({ value: row.id, label: `${row.activity_code} ${row.title}${row.wbs_code ? ` (${row.wbs_code})` : ""}` }))} placeholder="Not linked — use the date above" />
        <span className="font-normal text-slate-500">{activity ? `Need-by follows this activity’s planned start (${day(activity.start_date)}) and moves when the schedule changes.` : "Link an activity so the need-by date follows the schedule."}</span></label>}
      {boq.length > 0 && <label className={`${labelClass} sm:col-span-2`}>Bill of Quantities item (optional)<Select value={form.boq_item_id} onChange={set("boq_item_id")} options={boq.map((row) => ({ value: String(row.id), label: `${text(row.item_no)} — ${text(row.description)}` }))} placeholder="Not linked" /></label>}
    </div>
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
    { key: "need_by", label: "Need by (if different)", placeholder: "YYYY-MM-DD" }
  ];
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lines.length === 0 || lines.some((line) => !line.material_id || line.qty <= 0)) { action.setError("Every line needs a material and a quantity above zero."); return; }
    if (await action.run(() => api.createRequisition(projectId, { need_by: needBy || null, lines: lines.map((line) => ({ material_id: line.material_id, qty: line.qty, need_by: line.need_by || null })) }))) onSaved();
  }
  return <Dialog title="New material requisition" onClose={onClose} onSubmit={submit} submitLabel="Save as draft" busy={action.busy} wide error={action.error}>
    <label className={`${labelClass} max-w-xs`}>Needed on site by<input type="date" min={today()} value={needBy} onChange={(event) => setNeedBy(event.target.value)} className={inputClass} /></label>
    <LineGrid title="Materials" rows={lines} columns={columns} onChange={setLines} blank={() => ({ material_id: null, qty: 0, need_by: null })} />
  </Dialog>;
}

function RequisitionsTab({ projectId, can, refs, onChanged }: TabProps) {
  const list = useLoader(() => api.listRequisitions(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  const [rejecting, setRejecting] = useState<Row | null>(null);
  const [converting, setConverting] = useState<Row | null>(null);
  async function command(row: Row, name: "submit" | "approve" | "reject", body?: Row) {
    const labels = { submit: "Submitted for approval.", approve: "Approved. Procurement can now raise a purchase order.", reject: "Rejected and sent back." };
    if (await action.run(() => api.commandRequisition(projectId, String(row.id), name, body), labels[name])) { setRejecting(null); void list.reload(); onChanged(); }
  }
  return <Panel title="Requisitions" icon={Package} action={can("requisitions.create") ? "New requisition" : undefined} onAction={() => setCreating(true)} primaryAction>
    <div className="p-3"><Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} /></div>
    <RowsTable rows={list.data} empty="No requisitions yet." columns={[
      { label: "Number", render: (row) => <strong className="text-slate-800">{text(row.number, "Draft")}</strong> },
      { label: "Materials", render: (row) => <span>{text(row.materials)} <small className="text-slate-400">({num(row.line_count)} lines)</small></span> },
      { label: "Need by", render: (row) => day(row.need_by) },
      { label: "Requested by", render: (row) => text(row.requested_by_name) },
      { label: "Status", render: (row) => <div><Pill>{text(row.status)}</Pill>{row.status === "Rejected" && row.rejected_reason ? <small className="mt-1 block text-[11px] text-rose-700">{text(row.rejected_reason)}</small> : null}</div> }
    ]} expand={(row) => <LinesPreview load={() => api.listRequisitionLines(projectId, String(row.id))} columns={[
      { label: "Material", render: (line) => `${text(line.material_code)} — ${text(line.material_name)}` },
      { label: "Quantity", right: true, render: (line) => `${num(line.qty)} ${text(line.unit_code, "")}` },
      { label: "Need by", render: (line) => day(line.need_by) }
    ]} />} actions={(row) => <>
      {(row.status === "Draft" || row.status === "Rejected") && can("requisitions.edit") && <button type="button" disabled={action.busy} className={linkButtonClass} onClick={() => void command(row, "submit")}>Submit</button>}
      {row.status === "Submitted" && can("requisitions.approve") && <>
        <button type="button" disabled={action.busy} className="text-xs font-bold text-emerald-700" onClick={() => void command(row, "approve")}>Approve</button>
        <button type="button" disabled={action.busy} className="text-xs font-bold text-red-600" onClick={() => setRejecting(row)}>Reject</button>
      </>}
      {row.status === "Approved" && can("purchase_orders.create") && <button type="button" className={linkButtonClass} onClick={() => setConverting(row)}>Raise purchase order</button>}
    </>} />
    {creating && <RequisitionDialog projectId={projectId} refs={refs} initial={[]} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); action.setNotice("Requisition saved as draft. Submit it when ready."); void list.reload(); }} />}
    {rejecting && <ReasonDialog title={`Reject ${text(rejecting.number, "requisition")}`} busy={action.busy} onClose={() => setRejecting(null)} onSubmit={(reason) => void command(rejecting, "reject", { reason })} />}
    {converting && <ConvertDialog projectId={projectId} refs={refs} requisition={converting} onClose={() => setConverting(null)} onSaved={() => { setConverting(null); action.setNotice("Purchase order raised. It now needs approval in the Purchase orders tab."); void list.reload(); onChanged(); }} />}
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
  return <Dialog title={`Purchase order from ${text(requisition.number, "requisition")}`} onClose={onClose} onSubmit={submit} submitLabel="Raise purchase order" busy={action.busy} wide error={action.error ?? lines.error}>
    <div className="grid gap-3 sm:grid-cols-3">
      <label className={labelClass}>Supplier<Select required value={supplier} onChange={setSupplier} options={refs.options("suppliers", true)} placeholder="Choose supplier…" /></label>
      <label className={labelClass}>Delivery required by<input type="date" value={requiredDate} onChange={(event) => setRequiredDate(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Cost code<Select value={costCode} onChange={setCostCode} options={refs.options("cost-codes")} placeholder="Not set" /></label>
    </div>
    <table className="w-full text-left"><thead><tr><th className={thClass}>Material</th><th className={`${thClass} text-right`}>Quantity</th><th className={thClass}>Rate</th><th className={`${thClass} text-right`}>Amount</th></tr></thead>
      <tbody>{lines.data.map((line) => <tr key={String(line.id)} className="border-t border-slate-100">
        <td className={tdClass}>{text(line.material_code)} — {text(line.material_name)}</td>
        <td className={`${tdClass} text-right`}>{num(line.qty)} {text(line.unit_code, "")}</td>
        <td className="px-2 py-1"><input type="number" min={0} step="any" required value={rates[String(line.id)] ?? ""} onChange={(event) => setRates((current) => ({ ...current, [String(line.id)]: event.target.value }))} className={inputClass} /></td>
        <td className={`${tdClass} text-right`}>{money(Number(line.qty) * Number(rates[String(line.id)] || 0))}</td>
      </tr>)}</tbody>
      <tfoot><tr className="border-t-2 border-slate-200"><td colSpan={3} className={`${tdClass} text-right font-bold`}>Order value</td><td className={`${tdClass} text-right font-extrabold`}>{money(total)}</td></tr></tfoot>
    </table>
    {refs.options("suppliers").length === 0 && <Hint>No suppliers yet. Add them in Company &amp; Project Setup.</Hint>}
  </Dialog>;
}

function PurchaseOrdersTab({ projectId, can, onChanged, onReceive }: TabProps & { onReceive: (po: Row) => void }) {
  const list = useLoader(() => api.listProcurementPurchaseOrders(projectId), [projectId], [] as Row[]);
  const action = useAction();
  async function approve(row: Row) {
    if (!window.confirm(`Approve ${text(row.po_number)} for ${money(row.lines_total)}? This commits the amount against the budget.`)) return;
    if (await action.run(() => api.approvePurchaseOrder(projectId, String(row.id)), "Purchase order approved and committed.")) { void list.reload(); onChanged(); }
  }
  return <Panel title="Purchase orders" icon={Package}>
    <div className="p-3"><Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} /></div>
    <RowsTable rows={list.data} empty="No purchase orders yet." columns={[
      { label: "PO", render: (row) => <strong className="text-slate-800">{text(row.po_number)}</strong> },
      { label: "Supplier", render: (row) => text(row.supplier_name) },
      { label: "For", render: (row) => text(row.material) },
      { label: "Required", render: (row) => day(row.required_date) },
      { label: "Value", right: true, render: (row) => money(Number(row.lines_total) || Number(row.order_value)) },
      { label: "Status", render: (row) => <Pill>{text(row.status)}</Pill> }
    ]} expand={(row) => <LinesPreview load={() => api.listPurchaseOrderLines(projectId, String(row.id))} columns={[
      { label: "Material", render: (line) => text(line.material_name ?? line.description) },
      { label: "Quantity", right: true, render: (line) => `${num(line.qty)} ${text(line.unit_code, "")}` },
      { label: "Rate", right: true, render: (line) => money(line.rate) },
      { label: "Amount", right: true, render: (line) => money(line.amount) }
    ]} />} actions={(row) => <>
      {row.status === "Requested" && can("purchase_orders.approve") && <button type="button" disabled={action.busy} className="text-xs font-bold text-emerald-700" onClick={() => void approve(row)}>Approve</button>}
      {(row.status === "Ordered" || row.status === "In transit") && can("goods_receipts.create") && <button type="button" className={linkButtonClass} onClick={() => onReceive(row)}>Receive goods</button>}
      <a href={`/api/resources/projects/${projectId}/purchase-orders/${String(row.id)}/pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-slate-600"><FileText size={13} />PDF</a>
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
    { key: "qty_received", label: "Received", type: "number" },
    { key: "qty_rejected", label: "Rejected (damaged / wrong)", type: "number" },
    { key: "unit_cost", label: "Unit cost", type: "number" }
  ];
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.store_id) { action.setError("Choose the store the goods go into. Add a store in the Stock tab first if there is none."); return; }
    if (lines.length === 0 || lines.some((line) => !line.material_id)) { action.setError("Every line needs a material."); return; }
    if (lines.some((line) => line.qty_rejected > line.qty_received)) { action.setError("Rejected quantity cannot be more than received."); return; }
    if (await action.run(() => api.createGoodsReceipt(projectId, { purchase_order_id: po ? po.id : null, store_id: form.store_id, receipt_date: form.receipt_date, delivery_note: form.delivery_note || null, lines }))) onSaved();
  }
  return <Dialog title={po ? `Receive goods for ${text(po.po_number)}` : "Record goods received"} onClose={onClose} onSubmit={submit} submitLabel="Save receipt" busy={action.busy} wide error={action.error}>
    <div className="grid gap-3 sm:grid-cols-3">
      <label className={labelClass}>Into store<Select required value={form.store_id} onChange={(value) => setForm((current) => ({ ...current, store_id: value }))} options={refs.options("stores")} placeholder="Choose store…" /></label>
      <label className={labelClass}>Date received<input type="date" required max={today()} value={form.receipt_date} onChange={(event) => setForm((current) => ({ ...current, receipt_date: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>Delivery note no.<input value={form.delivery_note} onChange={(event) => setForm((current) => ({ ...current, delivery_note: event.target.value }))} className={inputClass} /></label>
    </div>
    {loaded ? <LineGrid title="Lines" rows={lines} columns={columns} onChange={setLines} blank={() => ({ purchase_order_line_id: null, material_id: null, qty_received: 0, qty_rejected: 0, unit_cost: 0 })} /> : <p className="text-xs text-slate-500">Loading purchase order lines…</p>}
  </Dialog>;
}

function GoodsReceiptsTab({ projectId, can, refs, onChanged }: TabProps) {
  const list = useLoader(() => api.listGoodsReceipts(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  async function post(row: Row) {
    if (await action.run(() => api.postGoodsReceipt(projectId, String(row.id)), "Receipt posted. Stock updated.")) { void list.reload(); onChanged(); }
  }
  return <Panel title="Goods receipts" icon={Package} action={can("goods_receipts.create") ? "Receive without PO" : undefined} onAction={() => setCreating(true)} primaryAction>
    <div className="p-3"><Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} /></div>
    <RowsTable rows={list.data} empty="No goods received yet." columns={[
      { label: "Date", render: (row) => day(row.receipt_date) },
      { label: "PO", render: (row) => text(row.po_number) },
      { label: "Supplier", render: (row) => text(row.supplier_name) },
      { label: "Store", render: (row) => text(row.store_code) },
      { label: "Accepted", render: (row) => <span className="text-xs">{text(row.summary)}</span> },
      { label: "Value", right: true, render: (row) => money(row.accepted_value) },
      { label: "Status", render: (row) => <Pill>{text(row.status)}</Pill> }
    ]} actions={(row) => row.status === "Draft" && can("goods_receipts.approve") ? <button type="button" disabled={action.busy} className="text-xs font-bold text-emerald-700" onClick={() => void post(row)}>Post to stock</button> : null} />
    {creating && <ReceiptDialog projectId={projectId} refs={refs} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); void list.reload(); onChanged(); }} />}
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
  return <div className="grid gap-3">
    <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
    <Panel title="Stores" icon={Package} action={can("stores.create") ? "Add store" : undefined} onAction={() => setAddingStore(true)} primaryAction>
      {stores.length === 0 ? <Empty>No stores yet.</Empty> : <div className="flex flex-wrap gap-2 p-3">{stores.map((store) => <Pill key={store.value} tone="blue">{store.label}</Pill>)}</div>}
    </Panel>
    <Panel title={`Stock on hand · value ${money(total)}`} icon={Package} action={can("stock.edit") ? "Move stock" : undefined} onAction={() => setMoving({})} primaryAction>
      <RowsTable rows={list.data.map((row) => ({ ...row, id: `${String(row.store_id)}-${String(row.material_id)}` }))} empty="No stock yet." columns={[
        { label: "Store", render: (row) => text(row.store_code) },
        { label: "Material", render: (row) => `${text(row.material_code)} — ${text(row.material_name)}` },
        { label: "On hand", right: true, render: (row) => Number(row.qty) <= 0 ? <Pill tone="red">{num(row.qty)}</Pill> : num(row.qty) },
        { label: "Average cost", right: true, render: (row) => money(row.weighted_average_cost) },
        { label: "Value", right: true, render: (row) => money(Number(row.qty) * Number(row.weighted_average_cost)) }
      ]} actions={can("stock.edit") ? (row) => <button type="button" className={linkButtonClass} onClick={() => setMoving(row)}>Issue / transfer</button> : undefined} />
      {mismatches.data.length > 0 && <div className="border-t border-slate-100 p-3"><p className="mb-2 text-xs font-bold text-amber-700">Old stock records that could not be matched to a material ({mismatches.data.length})</p><ul className="list-disc pl-5 text-xs text-slate-600">{mismatches.data.slice(0, 10).map((row, index) => <li key={String(row.id ?? index)}>{text(row.material_text)}: {text(row.reason)}</li>)}</ul></div>}
    </Panel>
    {addingStore && <StoreDialog projectId={projectId} onClose={() => setAddingStore(false)} onSaved={() => { setAddingStore(false); refs.reload(); action.setNotice("Store added."); }} />}
    {moving && <MovementDialog projectId={projectId} refs={refs} row={moving} onClose={() => setMoving(null)} onSaved={(message) => { setMoving(null); action.setNotice(message); void list.reload(); onChanged(); }} />}
  </div>;
}

function StoreDialog({ projectId, onClose, onSaved }: { projectId: string; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ code: "", name: "" });
  const action = useAction();
  return <Dialog title="Add store" onClose={onClose} onSubmit={async (event) => { event.preventDefault(); if (await action.run(() => api.createStore(projectId, form))) onSaved(); }} busy={action.busy} error={action.error}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass}>Code<input required value={form.code} onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))} placeholder="e.g. MAIN" className={inputClass} /></label>
      <label className={labelClass}>Name<input required value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. Main site store" className={inputClass} /></label>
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
    const messages = { issue: "Issued from stock and charged to cost.", transfer: "Transferred between stores.", return: "Returned to stock and cost credited." };
    if (await action.run(() => api.postStockMovement(projectId, form.movement, input))) onSaved(messages[form.movement]);
  }
  return <Dialog title="Move stock" onClose={onClose} onSubmit={submit} submitLabel="Post" busy={action.busy} error={action.error}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}>Movement<Select value={form.movement} onChange={(value) => set("movement")(value)} options={[{ value: "issue", label: "Issue to work (charged to cost)" }, { value: "transfer", label: "Transfer to another store" }, { value: "return", label: "Return unused material to store" }]} /></label>
      <label className={labelClass}>{form.movement === "return" ? "Into store" : "From store"}<Select required value={form.store_id} onChange={set("store_id")} options={refs.options("stores")} placeholder="Choose store…" /></label>
      {form.movement === "transfer" && <label className={labelClass}>To store<Select required value={form.to_store_id} onChange={set("to_store_id")} options={refs.options("stores").filter((store) => store.value !== form.store_id)} placeholder="Choose store…" /></label>}
      <label className={labelClass}>Material<Select required value={form.material_id} onChange={set("material_id")} options={refs.options("materials")} placeholder="Choose material…" /></label>
      <label className={labelClass}>Quantity<input type="number" min={0} step="any" required value={form.qty} onChange={(event) => set("qty")(event.target.value)} className={inputClass} /></label>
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
  return <Panel title="Subcontracts" icon={Package} action={can("subcontracts.create") ? "New subcontract" : undefined} onAction={() => setCreating(true)} primaryAction>
    <div className="p-3"><Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} /></div>
    <RowsTable rows={list.data} empty="No subcontracts." columns={[
      { label: "Number", render: (row) => <strong className="text-slate-800">{text(row.number)}</strong> },
      { label: "Subcontractor", render: (row) => text(row.subcontractor_name) },
      { label: "Scope", render: (row) => text(row.description) },
      { label: "Cost code", render: (row) => row.cost_code_id ? text(row.cost_code) : can("subcontracts.edit") ? <button type="button" onClick={() => { setCode(""); setCoding(row); }}><Pill tone="amber">Uncoded — set</Pill></button> : <Pill tone="amber">Uncoded</Pill> },
      { label: "Value", right: true, render: (row) => money(row.value) },
      { label: "Claimed", render: (row) => <div className="grid gap-0.5"><ProgressBar value={Number(row.value) ? Number(row.claimed) / Number(row.value) : 0} /><small className="text-[10px] text-slate-500">{money(row.claimed)} · retention held {money(row.retention_held)}</small></div> },
      { label: "Status", render: (row) => <Pill>{text(row.status)}</Pill> }
    ]} expand={(row) => <LinesPreview load={() => api.listSubcontractClaims(projectId, String(row.id))} columns={[
      { label: "Date", render: (claim) => day(claim.claim_date) },
      { label: "Gross", right: true, render: (claim) => money(claim.gross_amount) },
      { label: "Retention", right: true, render: (claim) => money(claim.retention_amount) },
      { label: "Net payable", right: true, render: (claim) => money(claim.net_amount) },
      { label: "Status", render: (claim) => text(claim.status) }
    ]} />} actions={can("subcontracts.approve") ? (row) => <button type="button" className={linkButtonClass} onClick={() => setClaiming(row)}>Record claim</button> : undefined} />
    {creating && <SubcontractDialog projectId={projectId} refs={refs} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); action.setNotice("Subcontract added and committed."); void list.reload(); onChanged(); }} />}
    {claiming && <ClaimDialog projectId={projectId} subcontract={claiming} onClose={() => setClaiming(null)} onSaved={() => { setClaiming(null); action.setNotice("Claim recorded."); void list.reload(); onChanged(); }} />}
    {coding && <Dialog title={`Cost code for ${text(coding.number)}`} onClose={() => setCoding(null)} onSubmit={saveCode} busy={action.busy} error={action.error}>
      <Hint>The commitment and every claim already posted for this subcontract move to this code in the cost report.</Hint>
      <label className={labelClass}>Cost code<Select required value={code} onChange={setCode} options={refs.options("cost-codes")} placeholder="Choose…" /></label>
    </Dialog>}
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
  return <Dialog title="New subcontract" onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}>Subcontractor<Select required value={form.subcontractor_id} onChange={set("subcontractor_id")} options={refs.options("subcontractors", true)} placeholder="Choose subcontractor…" /></label>
      <label className={`${labelClass} sm:col-span-2`}>Scope of work<input required value={form.description} onChange={(event) => set("description")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Contract value<input type="number" min={0} step="any" required value={form.value} onChange={(event) => set("value")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Retention %<input type="number" min={0} max={100} step="any" value={form.retention_percent} onChange={(event) => set("retention_percent")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Cost code<Select required value={form.cost_code_id} onChange={set("cost_code_id")} options={refs.options("cost-codes")} placeholder="Choose…" /></label>
      <label className={labelClass}>WBS item<Select value={form.wbs_node_id} onChange={set("wbs_node_id")} options={refs.options("wbs")} placeholder="Whole project" /></label>
    </div>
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
  return <Dialog title={`Claim on ${text(subcontract.number)}`} onClose={onClose} onSubmit={submit} submitLabel="Record claim" busy={action.busy} error={action.error}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={labelClass}>Claim date<input type="date" required value={form.claim_date} onChange={(event) => setForm((current) => ({ ...current, claim_date: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>Gross amount (left: {money(left)})<input type="number" min={0} max={left} step="any" required value={form.gross_amount} onChange={(event) => setForm((current) => ({ ...current, gross_amount: event.target.value }))} className={inputClass} /></label>
    </div>
    <p className="text-sm text-slate-600">Retention {num(subcontract.retention_percent)}%: <strong>{money(retention)}</strong> · Net payable: <strong>{money(Number(form.gross_amount || 0) - retention)}</strong></p>
    <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={form.approve} onChange={(event) => setForm((current) => ({ ...current, approve: event.target.checked }))} />Approve now and post the cost</label>
  </Dialog>;
}

function ReasonDialog({ title, busy, onClose, onSubmit }: { title: string; busy: boolean; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return <Dialog title={title} onClose={onClose} onSubmit={(event) => { event.preventDefault(); onSubmit(reason.trim()); }} submitLabel="Reject" busy={busy}>
    <label className={labelClass}>Reason<textarea autoFocus required rows={3} value={reason} onChange={(event) => setReason(event.target.value)} className={inputClass} /></label>
  </Dialog>;
}
