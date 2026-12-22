import { Fragment, useEffect, useState, type FormEvent } from "react";
import { Ban, ChevronRight, FileText, HardHat, Mail, Package, Pencil, Plus, Star, Truck, Undo2 } from "lucide-react";
import { api, type ActivityRecord, type ChangeableLine, type MaterialAlert, type MaterialPlan, type MaterialPlanLine, type PoApprovalCheck, type ReorderLine, type ReturnableLine, type Row, type SupplierMaterial } from "../../lib/api";
import {
  Dialog, Empty, Hint, iconButtonClass, LineGrid, ModuleFrame, Notice, Pagination, Panel, Pill, primaryButtonClass, ProgressBar, SearchToolbar, Select, TabBar, day, inputClass, labelClass,
  RowsTable, money, num, remember, rowButton, secondaryButtonClass, takeRemembered, tdClass, text, today, useAction, useLoader, usePage, Req, FormTabs, type Column as SharedColumn, type GridColumn } from "./modules/components";
import { useRefs, type Refs } from "./modules/refs";
import { allowedSubTabs, allowedTabs, featureCatalog } from "./modules/features";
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

interface MaterialsTab { key: string; label: string; step?: boolean }
const tabs: MaterialsTab[] = featureCatalog.find((page) => page.module === "Materials & Procurement")!.tabs
  .map((item) => ({ key: item.key, label: item.label, step: !["Subcontracts", "Returns", "Supplier report card"].includes(item.key) }));

function FlowTabs({ items, active, onChange, counts }: { items: MaterialsTab[]; active: string; onChange: (key: string) => void; counts: Record<string, number | undefined> }) {
  const steps = items.filter((tab) => tab.step);
  const others = items.filter((tab) => !tab.step);
  const button = (tab: MaterialsTab, number?: number) => {
    const on = tab.key === active;
    return <button key={tab.key} type="button" aria-current={on ? "page" : undefined} onClick={() => onChange(tab.key)} className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold transition ${on ? "bg-[#173b63] text-white" : "text-slate-700 hover:bg-slate-100"}`}>
      {number === undefined && (tab.key === "Returns" ? <Undo2 size={16} className="shrink-0" /> : tab.key === "Supplier report card" ? <Star size={16} className="shrink-0" /> : <HardHat size={16} className="shrink-0" />)}
      {number !== undefined && <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${on ? "bg-white/20" : "bg-slate-100 text-slate-700"}`}>{number}</span>}
      {tab.label}
      {counts[tab.key] ? <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${on ? "bg-amber-300 text-amber-950" : "bg-amber-100 text-amber-800"}`}>{counts[tab.key]}</span> : null}
    </button>;
  };
  return <nav aria-label="Materials steps" className="flex flex-wrap items-center gap-x-0.5 gap-y-2 rounded-xl border border-slate-200 bg-white p-2">
    {steps.map((tab, index) => <Fragment key={tab.key}>{index > 0 && <ChevronRight size={14} aria-hidden className="hidden shrink-0 text-slate-400 sm:block" />}{button(tab, index + 1)}</Fragment>)}
    {others.length > 0 && <span aria-hidden className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />}
    {others.map((tab) => button(tab))}
  </nav>;
}

export function MaterialsProcurement({ projectLabel, selectedProjectId, can, summary, onRefresh, onNavigate, user }: ModulePageProps) {
  const allowed = allowedTabs("Materials & Procurement", can);
  const visible = tabs.filter((tab) => allowed.includes(tab.key));
  const approvals = summary?.approvals;
  const [savedTab, setTab] = useState(() => takeRemembered("tab.materials") ?? visible[0]?.key ?? "Requirements");
  const tab = visible.some((item) => item.key === savedTab) ? savedTab : visible[0]?.key;
  const [receiveFrom, setReceiveFrom] = useState<Row | null>(null);
  const [startRequest] = useState(() => Boolean(takeRemembered("materials.newRequest")));
  const refs = useRefs(selectedProjectId, ["materials", "units", "cost-codes", "wbs", "stores", "suppliers", "subcontractors", "members", "locations"]);
  const counts = {
    Requisitions: can("requisitions.approve") ? approvals?.requisitions : undefined,
    "Purchase orders": can("purchase_orders.approve") ? approvals?.purchase_orders : undefined,
    "Goods receipts": can("goods_receipts.approve") ? approvals?.goods_receipts : undefined,
    Requirements: summary?.materials_to_order
  };
  const props = { projectId: selectedProjectId, can, refs, onChanged: onRefresh };

  if (receiveFrom && selectedProjectId) return <ReceiptDialog {...props} po={receiveFrom} onClose={() => setReceiveFrom(null)} onSaved={() => { setReceiveFrom(null); setTab("Goods receipts"); onRefresh(); }} />;

  return <ModuleFrame title="Materials" description="Work out what to order, ask for it, order it, receive it and keep track of stock." projectLabel={projectLabel}
    download={selectedProjectId ? `/api/resources/projects/${selectedProjectId}/procurement/export.xlsx` : undefined} downloadLabel="Download all to Excel">
    {!selectedProjectId ? <Panel title="Materials" icon={Package}><Empty>Select a project first.</Empty></Panel> : <>
      <FlowTabs items={visible} active={tab ?? ""} onChange={setTab} counts={counts} />
      {tab === "Requirements" && <RequirementsTab {...props} onNavigate={onNavigate} userId={user?.id ?? null} />}
      {tab === "Requisitions" && <RequisitionsTab {...props} startNew={startRequest} />}
      {tab === "Purchase orders" && <PurchaseOrdersTab {...props} onReceive={(po) => setReceiveFrom(po)} />}
      {tab === "Goods receipts" && <GoodsReceiptsTab {...props} />}
      {tab === "Invoices" && <InvoicesTab {...props} />}
      {tab === "Returns" && <ReturnsTab {...props} />}
      {tab === "Supplier report card" && <SupplierScorecardTab {...props} />}
      {tab === "Stock" && <StockTab {...props} />}
      {tab === "Subcontracts" && <SubcontractsTab {...props} />}
    </>}
  </ModuleFrame>;
}

interface TabProps { projectId: string; can: Can; refs: Refs; onChanged: () => void }

const alertTone = materialAlertTone;
const alertHelp = materialAlertHelp;
const alertOrder: MaterialAlert[] = ["Too late", "Overdue", "Order now", "Delivery late", "Order soon", "No date", "Not due yet", "Requested", "On order", "Covered"];
const addDays = (date: string, days: number) => new Date(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const deliveryCell = (row: Row) => <span>{num(row.lead_time_days)} days{row.supplier_name ? <small className="block text-xs text-slate-600">{text(row.supplier_name)}</small> : null}</span>;
const requestable = needsOrdering;
const blankRequirement = { material_id: "", qty: "", need_by: "", boq_item_id: "", activity_id: "" };
type RequirementForm = typeof blankRequirement;

const linkClass = "font-semibold text-blue-700 underline-offset-2 hover:underline";

const REQUEST_STAGE = new Set<MaterialAlert>(["Not due yet", "Order soon", "Order now"]);
const ownerSourceText: Record<NonNullable<MaterialPlanLine["owner_source"]>, string> = { line: "set for this line", category: "buyer for this category", project: "project's default buyer" };

function RequirementsTab({ projectId, can, refs, onChanged, onNavigate, userId }: TabProps & { onNavigate: ModulePageProps["onNavigate"]; userId: string | null }) {
  const go = (module: Parameters<typeof onNavigate>[0], memory: Array<[string, string]>) => { for (const [key, value] of memory) remember(key, value); onNavigate(module); };
  const list = useLoader(() => can("material_needs_list.view") ? api.listMaterialRequirements(projectId) : Promise.resolve([] as Row[]), [projectId], [] as Row[]);
  const plan = useLoader(() => can("material_order_plan.view") ? api.getMaterialPlan(projectId) : Promise.resolve(null), [projectId], null as MaterialPlan | null);
  const boq = useLoader(() => can("boq.view") ? api.listBoq(projectId) : Promise.resolve([] as Row[]), [projectId], [] as Row[]);
  const activities = useLoader(() => can("schedule_activities.view") ? api.listActivities(projectId) : Promise.resolve([] as ActivityRecord[]), [projectId], [] as ActivityRecord[]);
  const action = useAction();
  const [form, setForm] = useState(blankRequirement);
  const [adding, setAdding] = useState(false);
  const subTabs = allowedSubTabs("Materials & Procurement", "Requirements", can);
  const [savedRequirementTab, setRequirementTab] = useState(subTabs[0] ?? "Material needs");
  const requirementTab = subTabs.includes(savedRequirementTab) ? savedRequirementTab : subTabs[0] ?? "Material needs";
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<MaterialAlert | "">("");
  const [requestLines, setRequestLines] = useState<RequisitionLine[] | null>(null);
  const [mineOnly, setMineOnly] = useState(false);
  const [ownerFor, setOwnerFor] = useState<MaterialPlanLine | null>(null);
  const [ownerChoice, setOwnerChoice] = useState("");
  const lines = plan.data?.lines ?? [];
  const urgent = lines.filter(requestable);
  const belowMinimum = (plan.data?.reorders ?? []).filter((line) => line.below);
  const countOf = (status: MaterialAlert) => lines.filter((line) => line.status === status).length;
  const mineCount = lines.filter((line) => line.owner_id === userId && line.short_qty > 0).length;
  const shownLines = lines.filter((line) => (!statusFilter || line.status === statusFilter) && (!mineOnly || line.owner_id === userId)
    && `${line.material_code} ${line.material_name} ${line.activity_code ?? ""} ${line.activity_title ?? ""} ${line.boq_item_no ?? ""} ${line.wbs_code ?? ""} ${line.wbs_name ?? ""} ${line.owner_name ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const shownRequirements = list.data.filter((row) => `${row.material_code ?? ""} ${row.material_name ?? ""} ${row.boq_item_no ?? ""} ${row.activity_title ?? ""} ${row.wbs_code ?? ""} ${row.wbs_name ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const openStep = (wbsId: string) => go("WBS & Work Packages", [["wbs.open", wbsId]]);
  const fromPlan = (line: MaterialPlanLine): RequisitionLine => ({ material_id: line.material_id, qty: line.short_qty, need_by: line.need_by, material_requirement_id: line.id });
  const canSetOwner = can("material_requirements.create");
  async function saveOwner(event: FormEvent) {
    event.preventDefault();
    if (!ownerFor) return;
    if (await action.run(() => api.setRequirementOwner(projectId, ownerFor.id, ownerChoice || null), ownerChoice ? "Owner changed. Reminders for this line now go to them." : "Line owner cleared. It now follows the category or project buyer.") !== undefined) { setOwnerFor(null); void plan.reload(); }
  }
  const fromReorder = (line: ReorderLine): RequisitionLine => ({ material_id: line.material_id, qty: line.suggested_qty, need_by: null });
  const urgentCount = urgent.length + belowMinimum.length;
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
  if (requestLines) return <RequisitionDialog projectId={projectId} refs={refs} initial={requestLines} canSend={can("requisitions.edit")} onClose={() => setRequestLines(null)} onSaved={(sent) => { setRequestLines(null); action.setNotice(sent ? "Request sent for approval. The order plan now shows it as Requested." : "Request saved as a draft. Open Requests and press Send for approval."); reloadAll(); }} />;

  return <div className="grid gap-4">
    <Notice error={action.error ?? list.error ?? plan.error} notice={action.notice} onClose={action.clear} />
    <section className="rounded-xl border border-slate-200 bg-white"><TabBar tabs={subTabs} active={requirementTab} onChange={(value) => { setRequirementTab(value); setSearch(""); }} counts={{ "Order plan": urgentCount }} /></section>
    {requirementTab === "Order plan" && belowMinimum.length > 0 && <Panel title={`Below minimum stock · ${belowMinimum.length}`} icon={Package}>
      <RowsTable rows={belowMinimum.map((line) => ({ ...line, id: line.material_id })) as unknown as Row[]} empty="" columns={[
        { label: "Material", render: (row) => `${text(row.material_code)} — ${text(row.material_name)}` },
        { label: "In store", right: true, render: (row) => `${num(row.on_hand)} ${text(row.unit_code, "")}` },
        { label: "Coming in", right: true, render: (row) => Number(row.incoming) > 0 ? num(row.incoming) : "—" },
        { label: "Used before a new order arrives", right: true, render: (row) => Number(row.due_use) > 0 ? num(row.due_use) : "—" },
        { label: "Minimum", right: true, render: (row) => num(row.min_qty) },
        { label: "Order", right: true, render: (row) => <strong className="text-red-700">{num(row.suggested_qty)} {text(row.unit_code, "")}</strong> },
        { label: "Delivery time", right: true, render: deliveryCell }
      ]} actions={can("requisitions.create") ? (row) => <button type="button" className={rowButton()} onClick={() => setRequestLines([fromReorder(row as unknown as ReorderLine)])}>Request this</button> : undefined} />
    </Panel>}
    {requirementTab === "Order plan" && <Panel title="Order plan" icon={Package} action={urgentCount && can("requisitions.create") ? `Request all ${urgentCount} urgent` : undefined} onAction={() => setRequestLines([...urgent.map(fromPlan), ...belowMinimum.map(fromReorder)])} primaryAction>
      <div className="grid gap-3 p-4">
        <p className="text-sm text-slate-700"><strong>Order by</strong> = needed on site − delivery time − {num(plan.data?.buffer_days ?? 0)} safety days.{" "}
          <strong>Raise by</strong> = order by − {num(plan.data?.quote_days ?? 0)} days for prices − {num(plan.data?.approval_days ?? 0)} days for approval. The owner of each line is reminded by email every morning until it is done.{" "}
          <button type="button" className={linkClass} onClick={() => go("Company & Project Setup", [["tab.setup", "All lists"], ["setup.list", "materials"]])}>Change delivery times →</button>{" "}
          <button type="button" className={linkClass} onClick={() => go("Settings", [["tab.settings", "Project configuration"]])}>Change the rules and buyers →</button></p>
        <div className="flex flex-wrap gap-2">
          {userId && mineCount > 0 && <button type="button" aria-pressed={mineOnly} onClick={() => setMineOnly(!mineOnly)} className={`inline-flex min-h-10 items-center rounded-full ${mineOnly ? "ring-2 ring-[#173b63] ring-offset-1" : ""}`}><Pill tone="blue">Mine · {mineCount}</Pill></button>}
          {alertOrder.filter((status) => countOf(status) > 0).map((status) => <button key={status} type="button" title={alertHelp[status]} aria-pressed={statusFilter === status} onClick={() => setStatusFilter(statusFilter === status ? "" : status)} className={`inline-flex min-h-10 items-center rounded-full ${statusFilter === status ? "ring-2 ring-[#173b63] ring-offset-1" : ""}`}>
            <Pill tone={alertTone[status]}>{status} · {countOf(status)}</Pill>
          </button>)}
        </div>
        {ownerFor && <form onSubmit={saveOwner} className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <label className={labelClass}>Who orders {ownerFor.material_name}{ownerFor.activity_code ? ` for ${ownerFor.activity_code}` : ""}?
            <Select value={ownerChoice} onChange={setOwnerChoice} options={refs.options("members")} placeholder="Follow the category or project buyer" /></label>
          <span className="flex gap-2"><button type="submit" disabled={action.busy} className={primaryButtonClass}>Save</button><button type="button" onClick={() => setOwnerFor(null)} className={secondaryButtonClass}>Cancel</button></span>
        </form>}
        <SearchToolbar value={search} onChange={setSearch} placeholder="Search material or activity" />
      </div>
      <RowsTable rows={shownLines as unknown as Row[]} empty={plan.loading ? "Loading…" : lines.length ? "Nothing matches." : "No material needs yet. Add them under Material needs."} columns={[
        { label: "Material", render: (row) => `${text(row.material_code)} — ${text(row.material_name)}` },
        { label: "Status", render: (row) => { const line = row as unknown as MaterialPlanLine; return <span title={alertHelp[line.status]}><Pill tone={alertTone[line.status]}>{line.status}</Pill></span>; } },
        { label: "Work package", render: (row) => <StepFor row={row} onOpen={openStep} /> },
        { label: "Needed", right: true, render: (row) => `${num(row.qty)} ${text(row.unit_code, "")}` },
        { label: "Still to order", right: true, render: (row) => <span>{Number(row.short_qty) > 0 ? <strong className="text-red-700">{num(row.short_qty)}</strong> : "—"}{Number(row.requested_qty) > 0 ? <small className="block text-xs text-slate-600">{num(row.requested_qty)} requested</small> : null}</span> },
        { label: "Needed on site", render: (row) => <span>{day(row.need_by)}{Boolean(row.activity_code && row.need_by) && <small className="block text-xs text-slate-600">activity start</small>}</span> },
        { label: "Deadline", render: (row) => {
          const line = row as unknown as MaterialPlanLine;
          if (line.short_qty <= 0 || !line.order_by) return "—";
          const raising = REQUEST_STAGE.has(line.status) && line.request_by;
          const date = raising ? line.request_by! : line.order_by;
          return <span className={date <= (plan.data?.today ?? today()) ? "font-semibold text-red-700" : ""}>{day(date)}<small className="block text-xs font-normal text-slate-600">{raising ? `raise by · order by ${day(line.order_by)}` : "order by"}</small></span>;
        } },
        { label: "Owner", render: (row) => { const line = row as unknown as MaterialPlanLine; return line.owner_name
          ? <span>{line.owner_name}{line.owner_source && <small className="block text-xs text-slate-600">{ownerSourceText[line.owner_source]}</small>}</span>
          : <span className="text-amber-700">No owner<small className="block text-xs text-slate-600">everyone who can request is told</small></span>; } },
        { label: "Delivery time", right: true, render: deliveryCell },
        { label: "Arrives", render: (row) => row.arrives ? day(row.arrives) : "—" }
      ]} actions={can("requisitions.create") || canSetOwner ? (row) => { const line = row as unknown as MaterialPlanLine; return <span className="flex flex-wrap justify-end gap-2">
        {canSetOwner && <button type="button" className={rowButton()} onClick={() => { setOwnerFor(line); setOwnerChoice(line.owner_source === "line" ? line.owner_id ?? "" : ""); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Owner</button>}
        {can("requisitions.create") && line.short_qty > 0 && <button type="button" className={rowButton()} onClick={() => setRequestLines([fromPlan(line)])}>Request this</button>}
      </span>; } : undefined} />
    </Panel>}
    {requirementTab === "Material needs" && <Panel title="Material needs" icon={Package} action={can("material_requirements.create") ? "Add a material need" : undefined} onAction={() => setAdding(true)} primaryAction>
      <div className="grid gap-3 p-4">
        <p className="text-sm text-slate-700">Needs come from two places: added here, or listed as materials on an activity in Schedule. Both feed the order plan.</p>
        <SearchToolbar value={search} onChange={setSearch} placeholder="Search material needs" />
      </div>
      <RowsTable rows={shownRequirements} empty="No material needs match." columns={[
        { label: "Material", render: (row) => `${text(row.material_code)} — ${text(row.material_name)}` },
        { label: "Quantity", right: true, render: (row) => `${num(row.qty)} ${text(row.unit_code, "")}` },
        { label: "Needed on site", render: (row) => row.activity_id ? <span className="text-slate-600">When the activity starts</span> : day(row.need_by) },
        { label: "Work package", render: (row) => <StepFor row={row} onOpen={openStep} /> },
        { label: "Added in", render: (row) => row.from_schedule ? <Pill tone="blue">Schedule</Pill> : "Here" }
      ]} actions={(row) => row.from_schedule
        ? <button type="button" className={rowButton()} onClick={() => go("Planning & Schedule", [])}>Change in Schedule</button>
        : can("material_requirements.delete") ? <button type="button" className={rowButton("red")} onClick={() => void remove(row)}>Remove</button> : null} />
    </Panel>}
  </div>;
}

function StepFor({ row, onOpen }: { row: Row; onOpen: (wbsId: string) => void }) {
  const detail = row.activity_code || row.activity_title ? `${text(row.activity_code, "")} ${text(row.activity_title, "")}`.trim() : row.boq_item_no ? `BOQ ${text(row.boq_item_no)}` : "";
  if (!row.wbs_node_id) return detail ? <span>{detail}<small className="block text-xs text-amber-700">Not in a work package</small></span> : <span className="text-slate-500">Not linked</span>;
  return <span><button type="button" title="Open this work package" className="text-left font-semibold text-blue-700 hover:underline" onClick={() => onOpen(String(row.wbs_node_id))}>{text(row.wbs_code)} {text(row.wbs_name)}</button>
    {detail && <small className="block text-xs text-slate-600">{detail}</small>}</span>;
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

type RequisitionLine = { material_id: string | null; qty: number; need_by: string | null; material_requirement_id?: string | null; company_supplier_id?: string | null };

function RequisitionDialog({ projectId, refs, initial, canSend = false, onClose, onSaved }: { projectId: string; refs: Refs; initial: RequisitionLine[]; canSend?: boolean; onClose: () => void; onSaved: (sent: boolean) => void }) {
  const [lines, setLines] = useState<RequisitionLine[]>(initial.length ? initial : [{ material_id: null, qty: 0, need_by: null }]);
  const [needBy, setNeedBy] = useState("");
  const [send, setSend] = useState(canSend && initial.length > 0);
  const action = useAction();
  const links = useLoader(() => api.listSupplierMaterials().catch(() => [] as SupplierMaterial[]), [], [] as SupplierMaterial[]);
  const usualFor = (materialId: string | null) => links.data.find((link) => link.material_id === materialId && link.preferred)?.supplier_id ?? null;
  useEffect(() => {
    if (links.data.length) setLines((current) => current.map((line) => line.company_supplier_id ? line : { ...line, company_supplier_id: usualFor(line.material_id) }));
  }, [links.data]);
  const supplierOptions = refs.options("suppliers").map((option) => ({ ...option, label: links.data.some((link) => link.supplier_id === option.value && link.preferred && lines.some((line) => line.material_id === link.material_id)) ? `${option.label} · usual` : option.label }));
  const columns: GridColumn<RequisitionLine>[] = [
    { key: "material_id", label: "Material", type: "select", options: refs.options("materials"), width: "34%", onChange: (_row, value) => ({ company_supplier_id: usualFor(value || null) }) },
    { key: "qty", label: "Quantity", type: "number" },
    { key: "company_supplier_id", label: "Buy from", type: "select", options: supplierOptions, placeholder: "Usual supplier", width: "26%" },
    { key: "need_by", label: "Needed by, if different", placeholder: "YYYY-MM-DD" }
  ];
  const suppliersChosen = new Set(lines.map((line) => line.company_supplier_id).filter(Boolean)).size;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lines.length === 0 || lines.some((line) => !line.material_id || line.qty <= 0)) { action.setError("Every line needs a material and a quantity above zero."); return; }
    const saved = await action.run(async () => {
      const created = await api.createRequisition(projectId, { need_by: needBy || null, lines: lines.map((line) => ({ material_id: line.material_id, qty: line.qty, need_by: line.need_by || null, material_requirement_id: line.material_requirement_id ?? null, company_supplier_id: line.company_supplier_id ?? null })) });
      if (send) await api.commandRequisition(projectId, String(created.id), "submit");
      return created;
    });
    if (saved) onSaved(send);
  }
  return <Dialog inline title="Request materials" onClose={onClose} onSubmit={submit} submitLabel={send ? "Send for approval" : "Save as draft"} busy={action.busy} error={action.error}>
    <p className="max-w-3xl text-sm text-slate-600">{send ? "List what you need. It goes straight to the approver." : "List what you need. It is saved as a draft; send it for approval when it is complete."} Choose who to buy each line from — when the request is approved, a purchase order is made for {suppliersChosen > 1 ? `each of the ${suppliersChosen} suppliers` : "the supplier"} automatically, with the agreed prices.</p>
    <label className={`${labelClass} max-w-xs`}>Needed on site by<input type="date" min={today()} value={needBy} onChange={(event) => setNeedBy(event.target.value)} className={inputClass} /></label>
    <LineGrid title="Materials" rows={lines} columns={columns} onChange={setLines} blank={() => ({ material_id: null, qty: 0, need_by: null })} />
    {canSend && <label className="flex min-h-11 items-center gap-3 text-sm text-slate-800"><input type="checkbox" className="size-5" checked={send} onChange={(event) => setSend(event.target.checked)} />Send for approval now</label>}
  </Dialog>;
}

function RequisitionsTab({ projectId, can, refs, onChanged, startNew = false }: TabProps & { startNew?: boolean }) {
  const list = useLoader(() => api.listRequisitions(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [creating, setCreating] = useState(startNew && can("requisitions.create"));
  const [rejecting, setRejecting] = useState<Row | null>(null);
  const [converting, setConverting] = useState<Row | null>(null);
  async function command(row: Row, name: "submit" | "approve" | "reject", body?: Row) {
    const labels = { submit: "Sent for approval.", approve: "Approved.", reject: "Sent back with your note." };
    const result = await action.run(() => api.commandRequisition(projectId, String(row.id), name, body), labels[name]);
    if (!result) return;
    if (name === "approve") {
      const orders = Array.isArray(result.purchase_orders) ? result.purchase_orders as Array<{ po_number: string | null; unpriced: number }> : [];
      const unpriced = orders.reduce((sum, order) => sum + Number(order.unpriced || 0), 0);
      action.setNotice(orders.length
        ? `Approved. Purchase order${orders.length > 1 ? "s" : ""} ${orders.map((order) => order.po_number ?? "").join(", ")} made automatically${result.status === "Approved" ? " for the lines with a supplier; press Create purchase order for the rest" : ""}. ${unpriced ? `${unpriced} line(s) have no agreed price — open Purchase orders, press Edit and put the price in, then approve and email it.` : "Open Purchase orders to check, approve and email it to the supplier."}`
        : "Approved. No supplier was chosen, so press Create purchase order to make the order.");
    }
    setRejecting(null); void list.reload(); onChanged();
  }
  if (creating) return <RequisitionDialog projectId={projectId} refs={refs} initial={[]} canSend={can("requisitions.edit")} onClose={() => setCreating(false)} onSaved={(sent) => { setCreating(false); action.setNotice(sent ? "Request sent for approval." : "Request saved as a draft. Press Send for approval when it is ready."); void list.reload(); onChanged(); }} />;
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
      { label: "Status", render: (row) => <div><Pill tone={row.status === "Draft" && row.auto_drafted ? "amber" : undefined}>{text(row.status)}</Pill>{row.status === "Draft" && row.auto_drafted ? <small className="mt-1 block text-xs text-amber-800">Made for you from the order plan — check it and send it</small> : null}{row.status === "Rejected" && row.rejected_reason ? <small className="mt-1 block text-xs text-rose-700">{text(row.rejected_reason)}</small> : null}</div> }
    ]} expand={(row) => <LinesPreview load={() => api.listRequisitionLines(projectId, String(row.id))} columns={[
      { label: "Material", render: (line) => `${text(line.material_code)} — ${text(line.material_name)}` },
      { label: "Quantity", right: true, render: (line) => `${num(line.qty)} ${text(line.unit_code, "")}` },
      { label: "Needed by", render: (line) => day(line.need_by) },
      { label: "Buy from", render: (line) => line.supplier_name ? text(line.supplier_name) : <span className="text-slate-500">Not chosen</span> },
      { label: "Purchase order", render: (line) => line.po_number ? <strong className="text-slate-800">{text(line.po_number)}</strong> : <span className="text-slate-500">Not ordered yet</span> }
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
  const [supplier, setSupplierValue] = useState("");
  const [requiredDate, setRequiredDate] = useState(text(requisition.need_by, "").slice(0, 10));
  const [costCode, setCostCode] = useState("");
  const [deliverTo, setDeliverTo] = useState(refs.options("stores")[0]?.value ?? "");
  const [rates, setRates] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const supplierOptions = refs.options("suppliers", true);
  const loaded = useLoader(async () => {
    const [allRows, known] = await Promise.all([api.listRequisitionLines(projectId, String(requisition.id)), api.listSupplierMaterials().catch(() => [] as SupplierMaterial[])]);
    const rows = allRows.filter((line) => !line.po_number);
    const usual = [...new Set(rows.map((line) => known.find((link) => link.material_id === line.material_id && link.preferred)?.supplier_id))];
    if (usual.length === 1 && usual[0] && supplierOptions.some((option) => option.value === usual[0])) chooseSupplier(usual[0], rows, known);
    if (!requisition.need_by) {
      const dates = rows.map((line) => text(line.need_by, "").slice(0, 10)).filter(Boolean).sort();
      if (dates[0]) setRequiredDate(dates[0]);
    }
    return { rows, known };
  }, [projectId, requisition.id], { rows: [] as Row[], known: [] as SupplierMaterial[] });
  const lines = { data: loaded.data.rows, error: loaded.error };
  const action = useAction();
  const total = lines.data.reduce((sum, line) => sum + Number(line.qty) * Number(rates[String(line.id)] || 0), 0);
  const linkFor = (line: Row, supplierId = supplier, known = loaded.data.known) => known.find((link) => link.supplier_id === supplierId && link.material_id === line.material_id);
  function chooseSupplier(value: string, rows = lines.data, known = loaded.data.known) {
    setSupplierValue(value);
    setRates((current) => {
      const next = { ...current };
      for (const line of rows) {
        const rate = linkFor(line, value, known)?.rate;
        if (rate !== null && rate !== undefined && !next[String(line.id)]) next[String(line.id)] = String(rate);
      }
      return next;
    });
  }
  const agreedFor = (line: Row) => { const rate = linkFor(line)?.rate; return rate === null || rate === undefined ? null : Number(rate); };
  const isRise = (line: Row) => { const agreed = agreedFor(line); return agreed !== null && Number(rates[String(line.id)] || 0) - agreed > 0.00005; };
  const slowest = Math.max(0, ...lines.data.map((line) => linkFor(line)?.lead_time_days ?? 0));
  const earliest = supplier && slowest > 0 ? addDays(today(), slowest) : null;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supplier) { action.setError("Choose a supplier."); return; }
    const body = { company_supplier_id: supplier, required_date: requiredDate || null, cost_code_id: costCode || null, deliver_to_store_id: deliverTo || null, rates: Object.fromEntries(lines.data.map((line) => [String(line.id), Number(rates[String(line.id)] || 0)])),
      price_notes: Object.fromEntries(lines.data.filter(isRise).map((line) => [String(line.id), notes[String(line.id)] ?? ""])) };
    if (await action.run(() => api.commandRequisition(projectId, String(requisition.id), "convert-to-po", body))) onSaved();
  }
  return <Dialog inline title={`Purchase order from ${text(requisition.number, "request")}`} onClose={onClose} onSubmit={submit} submitLabel="Create purchase order" busy={action.busy} error={action.error ?? lines.error}>
    {refs.options("suppliers").length === 0 && <Hint>No suppliers yet. Add them in Company lists → Suppliers, then put them on this project.</Hint>}
    <FormTabs tabs={[
    { label: "Supplier and delivery", required: true, content: <div className="grid gap-4 sm:grid-cols-3">
      <label className={labelClass}><span>Supplier<Req /></span><Select required value={supplier} onChange={(value) => chooseSupplier(value)} options={supplierOptions.map((option) => ({ ...option, label: loaded.data.known.some((link) => link.supplier_id === option.value && link.preferred && lines.data.some((line) => line.material_id === link.material_id)) ? `${option.label} · usual` : option.label }))} placeholder="Choose supplier…" /></label>
      <label className={labelClass}>Deliver by<input type="date" value={requiredDate} onChange={(event) => setRequiredDate(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Cost code<Select value={costCode} onChange={setCostCode} options={refs.options("cost-codes")} placeholder="Not set" /></label>
      <label className={`${labelClass} sm:col-span-3`}>Deliver to<Select value={deliverTo} onChange={setDeliverTo} options={refs.options("stores")} placeholder="Site — not into a store (e.g. ready-mix, sand)" />
        <span className="font-normal text-slate-600">The address, contact and receiving hours of this store, or of the site, are printed on the purchase order.</span></label>
      {earliest && <p className={`text-sm sm:col-span-3 ${requiredDate && earliest > requiredDate ? "font-semibold text-red-700" : "text-slate-600"}`}>
        This supplier takes up to {slowest} days, so ordered today it arrives around {day(earliest)}.{requiredDate && earliest > requiredDate ? " That is after the deliver-by date — choose a faster supplier or agree a quicker delivery." : ""}
      </p>}
    </div> },
    { label: "Prices", required: true, count: lines.data.length, content: <section className="rounded-xl border border-slate-200">
      <header className="border-b border-slate-100 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800">Prices</header>
      <ul className="divide-y divide-slate-100">{lines.data.map((line) => <li key={String(line.id)} className="grid items-center gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_8rem_10rem_8rem]">
        <span className="text-sm font-semibold text-slate-800">{text(line.material_code)} — {text(line.material_name)}{linkFor(line) ? <small className="block text-xs font-normal text-slate-600">{linkFor(line)!.lead_time_days} days from this supplier</small> : null}</span>
        <span className="text-sm text-slate-700 sm:text-right">{num(line.qty)} {text(line.unit_code, "")}</span>
        <label className="grid gap-1 text-xs font-semibold text-slate-600 sm:block"><span className="sm:sr-only">Price per unit</span><input type="number" inputMode="decimal" min={0} step="any" required placeholder="Price per unit" value={rates[String(line.id)] ?? ""} onChange={(event) => setRates((current) => ({ ...current, [String(line.id)]: event.target.value }))} className={`${inputClass} ${isRise(line) ? "border-rose-400" : ""}`} />
          {agreedFor(line) !== null && <small className={`mt-1 block font-normal ${isRise(line) ? "text-rose-700" : "text-slate-500"}`}>Agreed {money(agreedFor(line))}</small>}</label>
        <strong className="text-sm text-slate-900 sm:text-right">{money(Number(line.qty) * Number(rates[String(line.id)] || 0))}</strong>
        {isRise(line) && <label className={`${labelClass} sm:col-span-4`}><span>Why is the price higher than agreed?<Req /></span><input required maxLength={500} value={notes[String(line.id)] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [String(line.id)]: event.target.value }))} placeholder="e.g. Supplier's new price from January, confirmed by phone" className={inputClass} /></label>}
      </li>)}</ul>
      <footer className="flex justify-between gap-3 border-t-2 border-slate-200 px-4 py-3 text-base"><span className="font-semibold text-slate-700">Order value</span><strong>{money(total)}</strong></footer>
    </section> }
    ]} />
  </Dialog>;
}

function PurchaseOrdersTab({ projectId, can, refs, onChanged, onReceive }: TabProps & { onReceive: (po: Row) => void }) {
  const list = useLoader(() => api.listProcurementPurchaseOrders(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [routing, setRouting] = useState<Row | null>(null);
  const [routeTo, setRouteTo] = useState("");
  const [picking, setPicking] = useState(false);
  const [approving, setApproving] = useState<Row | null>(null);
  const [changing, setChanging] = useState<Row | null>(null);
  const [cancelling, setCancelling] = useState<Row | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [pickedId, setPickedId] = useState("");
  const [emailing, setEmailing] = useState<Row | null>(null);
  const open = list.data.filter((row) => row.status === "Ordered" || row.status === "In transit");
  async function saveRoute(event: FormEvent) {
    event.preventDefault();
    if (!routing) return;
    if (await action.run(() => api.setPurchaseOrderDeliverTo(projectId, String(routing.id), routeTo || null), "Delivery place saved. Download the PDF again to send the supplier the new address.")) { setRouting(null); void list.reload(); }
  }
  if (routing) return <Dialog inline title={`Where should ${text(routing.po_number)} be delivered?`} onClose={() => { setRouting(null); action.clear(); }} onSubmit={saveRoute} busy={action.busy} error={action.error}>
    <label className={`${labelClass} max-w-xl`}>Deliver to<Select value={routeTo} onChange={setRouteTo} options={refs.options("stores")} placeholder="Site — not into a store (e.g. ready-mix, sand)" /></label>
  </Dialog>;
  if (picking) return <Dialog inline title="Record a delivery" submitLabel="Next" onClose={() => { setPicking(false); setPickedId(""); }} onSubmit={(event) => {
    event.preventDefault();
    const po = open.find((row) => String(row.id) === pickedId);
    if (po) { setPicking(false); setPickedId(""); onReceive(po); }
  }}>
    {open.length === 0
      ? <p className="max-w-xl text-sm text-slate-600">No purchase order is waiting for goods. An order must be approved before a delivery can be recorded against it. For goods that came without an order, use Deliveries → Record a delivery without an order.</p>
      : <label className={`${labelClass} max-w-xl`}><span>Which purchase order arrived?<Req /></span><Select required value={pickedId} onChange={setPickedId} options={open.map((row) => ({ value: String(row.id), label: `${text(row.po_number)} · ${text(row.supplier_name)}${row.required_date ? ` · due ${day(row.required_date)}` : ""}` }))} placeholder="Choose the order…" /></label>}
  </Dialog>;
  if (changing) return <ChangeOrderDialog projectId={projectId} po={changing} onClose={() => setChanging(null)} onSaved={(message) => { setChanging(null); action.setNotice(message); void list.reload(); onChanged(); }} />;
  if (cancelling) return <Dialog inline title={`Cancel ${text(cancelling.po_number)}`} onClose={() => { setCancelling(null); action.clear(); }} busy={action.busy} error={action.error} submitLabel="Cancel the order"
    onSubmit={async (event) => {
      event.preventDefault();
      const result = await action.run(() => api.cancelPurchaseOrder(projectId, String(cancelling.id), cancelReason));
      if (result) { setCancelling(null); action.setNotice(result.status === "Cancelled" ? "Order cancelled. Its money is no longer counted against the budget. Tell the supplier." : "What was not delivered yet is cancelled. The order is closed with what arrived. Tell the supplier."); void list.reload(); onChanged(); }
    }}>
    <p className="max-w-xl text-sm text-slate-700">{text(cancelling.supplier_name)} · {text(cancelling.material)}. Anything already delivered stays; only what is still to come is cancelled. The store is told not to accept more on this order.</p>
    <label className={`${labelClass} max-w-xl`}><span>Why is it cancelled?<Req /></span><textarea required rows={2} maxLength={1000} value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} placeholder="e.g. Design changed — slab no longer needed" className={inputClass} /></label>
  </Dialog>;
  if (approving) return <ApproveOrderDialog projectId={projectId} po={approving} onClose={() => setApproving(null)} onApproved={() => {
    const po = approving;
    setApproving(null); void list.reload(); onChanged();
    if (can("purchase_orders.edit")) { action.clear(); setEmailing({ ...po, status: "Ordered" }); }
    else action.setNotice("Purchase order approved. The amount is now counted against the budget. The buyer can now email it to the supplier.");
  }} />;
  return <Panel title="Purchase orders" icon={Package} action={can("goods_receipts.create") ? `Record a delivery${open.length ? ` · ${open.length} waiting` : ""}` : undefined} onAction={() => setPicking(true)} primaryAction>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
      {can("goods_receipts.create") && <p className="text-sm text-slate-600">When goods arrive, press Record a delivery and choose the order — or use Record delivery on its row. Only approved orders (Ordered or In transit) can receive goods.</p>}
    </div>
    <RowsTable rows={list.data} expandLabel="Order lines" empty="No purchase orders yet. Create one from an approved request." columns={[
      { label: "Purchase order", render: (row) => <span><strong className="whitespace-nowrap text-slate-800">{text(row.po_number)}</strong>{Number(row.revision) > 0 ? <small className="block text-xs text-amber-700">Changed {num(row.revision)}×</small> : null}</span> },
      { label: "Supplier", render: (row) => text(row.supplier_name) },
      { label: "For", render: (row) => text(row.material) },
      { label: "Deliver by", render: (row) => day(row.required_date) },
      { label: "Deliver to", render: (row) => row.deliver_to_code ? text(row.deliver_to_name ?? row.deliver_to_code) : <span className="text-slate-500">Site</span> },
      { label: "Value", right: true, render: (row) => money(Number(row.lines_total) || Number(row.order_value)) },
      { label: "Status", render: (row) => <div><Pill>{text(row.status)}</Pill><SentNote row={row} /></div> }
    ]} expand={(row) => <LinesPreview load={() => api.listPurchaseOrderLines(projectId, String(row.id))} columns={[
      { label: "Material", render: (line) => text(line.material_name ?? line.description) },
      { label: "Quantity", right: true, render: (line) => `${num(line.qty)} ${text(line.unit_code, "")}` },
      { label: "Price", right: true, render: (line) => {
        const agreed = line.agreed_rate === null || line.agreed_rate === undefined ? null : Number(line.agreed_rate);
        const rise = agreed !== null && Number(line.rate) - agreed > 0.00005;
        return <span className={rise ? "text-rose-700" : undefined}>{money(line.rate)}{agreed !== null && <small className="block text-xs text-slate-500">agreed {money(agreed)}</small>}{rise && text(line.price_note, "") && <small className="block text-xs">{text(line.price_note)}</small>}</span>;
      } },
      { label: "Delivered", right: true, render: (line) => <span>{num(line.received_qty)}{Number(line.cancelled_qty) > 0 ? <small className="block text-xs text-slate-500">{num(line.cancelled_qty)} cancelled</small> : null}</span> },
      { label: "Amount", right: true, render: (line) => money(line.amount) }
    ]} />} actions={(row) => {
      const live = row.status === "Ordered" || row.status === "In transit";
      const open = live || row.status === "Requested";
      const canEdit = can("purchase_orders.edit");
      const sentCurrent = Boolean(row.emailed_at) && Number(row.emailed_revision) === Number(row.revision);
      return <>
        <a href={`/api/resources/projects/${projectId}/purchase-orders/${String(row.id)}/pdf`} target="_blank" rel="noreferrer" className={iconButtonClass} title="See the PDF" aria-label="See the PDF"><FileText size={16} /></a>
        {open && canEdit && !(row.status === "Requested" && row.unpriced) && <button type="button" className={iconButtonClass} title={live ? "Change the order" : "Edit quantities, prices or date"} aria-label={live ? "Change" : "Edit"} onClick={() => { action.clear(); setChanging(row); }}><Pencil size={15} /></button>}
        {open && canEdit && <button type="button" className={iconButtonClass} title="Where to deliver" aria-label="Deliver to" onClick={() => { setRouteTo(text(row.deliver_to_store_id, "")); setRouting(row); }}><Truck size={16} /></button>}
        {live && canEdit && sentCurrent && <button type="button" className={iconButtonClass} title="Email the supplier again" aria-label="Email again" onClick={() => { action.clear(); setEmailing(row); }}><Mail size={16} /></button>}
        {open && canEdit && <button type="button" className={`${iconButtonClass} hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700`} title="Cancel the order" aria-label="Cancel the order" onClick={() => { action.clear(); setCancelReason(""); setCancelling(row); }}><Ban size={16} /></button>}
        {row.status === "Requested" && canEdit && row.unpriced && <button type="button" className={rowButton()} onClick={() => { action.clear(); setChanging(row); }}>Put prices in</button>}
        {row.status === "Requested" && !row.unpriced && can("purchase_orders.approve") && <button type="button" disabled={action.busy} className={rowButton("green")} onClick={() => { action.clear(); setApproving(row); }}>Approve</button>}
        {live && canEdit && !sentCurrent && <button type="button" className={rowButton()} onClick={() => { action.clear(); setEmailing(row); }}><Mail size={16} />{row.emailed_at ? "Email again" : "Email supplier"}</button>}
        {live && (sentCurrent || !canEdit) && can("goods_receipts.create") && <button type="button" className={rowButton()} onClick={() => onReceive(row)}>Record delivery</button>}
      </>;
    }} />
    {emailing && <EmailOrderDialog projectId={projectId} po={emailing} onClose={() => setEmailing(null)} onSent={(to) => { action.setNotice(`${text(emailing.po_number)} emailed to ${to} with the PDF attached.`); setEmailing(null); void list.reload(); }} />}
  </Panel>;
}

function SentNote({ row }: { row: Row }) {
  if (row.status === "Requested") return row.unpriced ? <small className="mt-1 block text-xs font-semibold text-rose-700">Needs prices</small> : <small className="mt-1 block text-xs text-slate-600">Waiting for approval</small>;
  if (row.status !== "Ordered" && row.status !== "In transit") return null;
  if (!row.emailed_at) return <small className="mt-1 block text-xs font-semibold text-amber-700">Not sent to supplier yet</small>;
  if (Number(row.emailed_revision ?? 0) < Number(row.revision ?? 0)) return <small className="mt-1 block text-xs font-semibold text-amber-700">Changed since it was sent — email again</small>;
  return <small className="mt-1 block text-xs text-green-700" title={text(row.emailed_to)}>Emailed {day(row.emailed_at)}</small>;
}

function EmailOrderDialog({ projectId, po, onClose, onSent }: { projectId: string; po: Row; onClose: () => void; onSent: (to: string) => void }) {
  const number = text(po.po_number);
  const changed = Number(po.revision ?? 0) > 0;
  const [message, setMessage] = useState(`Dear ${text(po.supplier_contact, "") || text(po.supplier_name, "Sir/Madam")},\n\n${changed ? `Please find attached the changed purchase order ${number} (change ${num(po.revision)}). It replaces all earlier copies.` : `Please find attached our purchase order ${number}.`}\n${po.required_date ? `Kindly confirm you can deliver by ${day(po.required_date)}.` : "Kindly confirm the delivery date."}\n\nThank you.`);
  const [copyMe, setCopyMe] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const people = useLoader(() => api.getPoEmailRecipients(projectId, String(po.id)), [projectId, po.id], { to: [] as string[], me: null as string | null, supplier_name: null as string | null });
  const status = useLoader(() => api.getEmailStatus().catch(() => ({ configured: true })), [], { configured: true });
  const action = useAction();
  const pdfUrl = `/api/resources/projects/${projectId}/purchase-orders/${String(po.id)}/pdf`;
  const subject = `Purchase order ${number}${changed ? ` — change ${num(po.revision)}` : ""}`;
  const noEmail = !people.loading && people.data.to.length === 0;
  const blocked = noEmail || !status.data.configured;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (blocked) { onClose(); return; }
    if (!confirming) { action.clear(); setConfirming(true); return; }
    const result = await action.run(() => api.emailPurchaseOrder(projectId, String(po.id), { message, copy_me: copyMe }));
    if (result) onSent(result.emailed_to);
    else setConfirming(false);
  }
  const readOnly = `${inputClass} bg-slate-50 text-slate-700`;
  return <Dialog wide title={confirming ? `Send ${number} now?` : `Email ${number} to the supplier`} onClose={confirming ? () => setConfirming(false) : onClose} onSubmit={submit}
    submitLabel={blocked ? "Close" : confirming ? "Yes, send it" : "Send…"} busy={action.busy || people.loading} error={action.error ?? people.error}>
    {confirming
      ? <div className="grid gap-3 text-sm text-slate-800">
        <p>This emails <strong>{number}.pdf</strong> to <strong>{text(po.supplier_name)}</strong> at:</p>
        <ul className="grid gap-1 rounded-lg bg-slate-50 px-4 py-3 font-semibold">{people.data.to.map((email) => <li key={email}>{email}</li>)}</ul>
        {copyMe && people.data.me && <p className="text-slate-600">A copy goes to you ({people.data.me}).</p>}
        <p className="text-slate-600">Once sent it cannot be taken back. Press Cancel to go back and change the message.</p>
      </div>
      : <>
        {!status.data.configured && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Email is not set up on this system yet, so it cannot be sent from here. <a className={linkClass} href={pdfUrl} target="_blank" rel="noreferrer">Download the PDF</a> and send it from your own email.</p>}
        {noEmail && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{text(po.supplier_name)} has no email address saved. Add it in Company lists → Suppliers, then come back and send.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>To<input disabled value={people.loading ? "Loading…" : people.data.to.join(", ") || "No email saved"} className={readOnly} />
            <span className="font-normal text-slate-500">From the supplier's details</span></label>
          <label className={labelClass}>Subject<input disabled value={subject} className={readOnly} /></label>
          <label className={`${labelClass} sm:col-span-2`}>Message<textarea rows={7} maxLength={5000} value={message} onChange={(event) => setMessage(event.target.value)} className={inputClass} /></label>
        </div>
        {people.data.me && <label className="flex items-center gap-3 text-sm text-slate-800"><input type="checkbox" className="size-5" checked={copyMe} onChange={(event) => setCopyMe(event.target.checked)} />Send me a copy ({people.data.me})</label>}
        <p className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"><FileText size={16} className="text-slate-500" />Attached: <strong>{number}.pdf</strong><a className={linkClass} href={pdfUrl} target="_blank" rel="noreferrer">See it</a><span className="text-slate-500">· Replies come to your email.</span></p>
      </>}
  </Dialog>;
}

type ChangeLineDraft = ChangeableLine & { newQty: string; newRate: string };

function ChangeOrderDialog({ projectId, po, onClose, onSaved }: { projectId: string; po: Row; onClose: () => void; onSaved: (message: string) => void }) {
  const [lines, setLines] = useState<ChangeLineDraft[]>([]);
  const history = useLoader(() => api.listPoRevisions(projectId, String(po.id)), [projectId, po.id], [] as Row[]);
  useLoader(async () => {
    const rows = await api.listPoChangeable(projectId, String(po.id));
    setLines(rows.map((line) => ({ ...line, newQty: String(line.qty), newRate: String(line.rate) })));
    return rows;
  }, [projectId, po.id], [] as ChangeableLine[]);
  const [requiredDate, setRequiredDate] = useState(String(po.required_date ?? "").slice(0, 10));
  const [reason, setReason] = useState("");
  const action = useAction();
  const floor = (line: ChangeLineDraft) => line.kept + line.cancelled + line.returned_for_credit;
  const valueUp = lines.some((line) => Number(line.newQty || 0) > line.qty + 0.0005 || Number(line.newRate || 0) > line.rate + 0.00005);
  const before = lines.reduce((sum, line) => sum + line.qty * line.rate, 0);
  const after = lines.reduce((sum, line) => sum + Number(line.newQty || 0) * Number(line.newRate || 0), 0);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await action.run(() => api.changePurchaseOrder(projectId, String(po.id), {
      reason, required_date: requiredDate || null, lines: lines.map((line) => ({ id: line.id, qty: Number(line.newQty || 0), rate: Number(line.newRate || 0) }))
    }));
    if (result) onSaved(draft ? "Saved. Approve the order, then email it to the supplier." : result.needs_approval ? `Change saved. The order now costs more, so it went back for approval. Email the supplier the changed order once it is approved.` : `Change saved and the budget updated. Press Email again to send the supplier the changed order.`);
  }
  const change = (id: string, patch: Partial<ChangeLineDraft>) => setLines((current) => current.map((line) => line.id === id ? { ...line, ...patch } : line));
  const draft = po.status === "Requested";
  const aboveAgreed = lines.some((line) => line.agreed_rate !== null && Number(line.newRate || 0) > line.agreed_rate + 0.00005 && Number(line.newRate || 0) > line.rate + 0.00005);
  return <Dialog inline title={`${draft ? "Edit" : "Change"} ${text(po.po_number)}`} onClose={onClose} onSubmit={submit} submitLabel={draft ? "Save" : "Save change"} busy={action.busy} error={action.error}>
    <p className="max-w-3xl text-sm text-slate-700">{text(po.supplier_name)}. {draft ? "Not approved yet, so you can change quantities, prices and the date freely. Prices start from the agreed price list." : "Lower quantities or a new date are saved straight away. More quantity or a higher price goes back for approval."}</p>
    <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <label className={labelClass}>Deliver by<input type="date" value={requiredDate} onChange={(event) => setRequiredDate(event.target.value)} className={inputClass} /></label>
      {!draft && <label className={labelClass}>Change number<input disabled value={`Change ${num(Number(po.revision ?? 0) + 1)} — given automatically`} className={`${inputClass} bg-slate-50 text-slate-500`} /></label>}
      {(!draft || aboveAgreed) && <label className={`${labelClass} sm:col-span-2`}><span>{draft ? "Why is the price higher than agreed?" : "Why is it changing?"}<Req /></span><textarea required rows={2} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={draft ? "e.g. Supplier's new price from January, confirmed by phone" : "e.g. Slab redesigned — 100 bags fewer needed"} className={inputClass} /></label>}
    </div>
    {lines.length > 0 && <section className="max-w-4xl overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full min-w-[640px] text-sm">
        <thead><tr className="bg-slate-50 text-left text-xs text-slate-600"><th className="px-3 py-2">Material</th><th className="px-3 py-2 text-right">Delivered</th><th className="px-3 py-2">Quantity</th><th className="px-3 py-2">Price</th><th className="px-3 py-2 text-right">Amount</th></tr></thead>
        <tbody>{lines.map((line) => {
          const low = Number(line.newQty || 0) + 0.0005 < floor(line);
          const overAgreed = line.agreed_rate !== null && Number(line.newRate || 0) > line.agreed_rate + 0.00005;
          return <tr key={line.id} className="border-t border-slate-100 align-top">
            <td className="px-3 py-2 font-semibold text-slate-800">{line.material}{low && <small className="block text-xs font-semibold text-rose-700">Cannot be less than {num(floor(line))} already delivered or closed</small>}</td>
            <td className="px-3 py-2 text-right">{num(line.kept)} {line.unit ?? ""}</td>
            <td className="px-3 py-2"><input type="number" min={0} step="any" value={line.newQty} onChange={(event) => change(line.id, { newQty: event.target.value })} className={`${inputClass} w-28`} /></td>
            <td className="px-3 py-2"><input type="number" min={0} step="any" value={line.newRate} onChange={(event) => change(line.id, { newRate: event.target.value })} className={`${inputClass} w-28`} />
              {line.agreed_rate !== null && <small className={`block text-xs ${overAgreed ? "font-semibold text-rose-700" : "text-slate-500"}`}>agreed {money(line.agreed_rate)}</small>}</td>
            <td className="px-3 py-2 text-right tabular-nums">{money(Number(line.newQty || 0) * Number(line.newRate || 0))}</td>
          </tr>;
        })}</tbody>
        <tfoot className="border-t-2 border-slate-200"><tr><td colSpan={4} className="px-3 py-2 text-right text-slate-600">Was {money(before)} → now</td><td className="px-3 py-2 text-right font-bold tabular-nums">{money(after)}</td></tr></tfoot>
      </table>
    </section>}
    {valueUp && !draft && <p className="max-w-3xl rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">This order will cost more, so it goes back for approval. No deliveries can be recorded until it is approved again.</p>}
    {history.data.length > 0 && <section className="max-w-3xl text-sm">
      <h3 className="mb-1 font-semibold text-slate-800">Earlier changes</h3>
      <ul className="grid gap-1 text-slate-700">{history.data.map((item) => <li key={String(item.id)}>Change {num(item.revision)} · {text(item.kind) === "Cancel" ? "Cancelled the rest" : "Changed"} · {day(item.created_at)} by {text(item.created_by_name)} — {text(item.reason)}</li>)}</ul>
    </section>}
  </Dialog>;
}

function SupplierScorecardTab({ projectId }: TabProps) {
  const list = useLoader(() => api.getSupplierScorecard(projectId), [projectId], [] as Row[]);
  const gradeTone: Record<string, string> = { Good: "green", Fair: "amber", Poor: "red", New: "" };
  const pctText = (value: unknown) => value === null || value === undefined ? "—" : `${num(value)}%`;
  return <Panel title="Supplier rating" icon={Star}>
    <div className="grid gap-3 p-4">
      <Notice error={list.error} />
      <p className="text-sm text-slate-600">How each supplier on this project has done across all company projects: on time, goods refused or sent back, and bills that did not match. Use it when choosing who to order from.</p>
    </div>
    <RowsTable rows={list.data} empty="No suppliers on this project yet." columns={[
      { label: "Supplier", render: (row) => <span><strong className="text-slate-800">{text(row.name)}</strong><small className="block text-xs text-slate-600">{num(row.orders)} orders · {money(row.ordered_value)}</small></span> },
      { label: "Rating", render: (row) => <span><Pill tone={gradeTone[String(row.grade)]}>{row.grade === "New" ? "No deliveries yet" : `${text(row.grade)} · ${num(row.score)}`}</Pill></span> },
      { label: "On time", right: true, render: (row) => <span>{pctText(row.on_time_pct)}{Number(row.avg_days_late) > 0 ? <small className="block text-xs text-slate-600">late by {num(Math.round(Number(row.avg_days_late)))} days on average</small> : null}</span> },
      { label: "Late now", right: true, render: (row) => Number(row.late_open) > 0 ? <span className="font-semibold text-rose-700">{num(row.late_open)} order{Number(row.late_open) === 1 ? "" : "s"}</span> : "—" },
      { label: "Refused at gate", right: true, render: (row) => pctText(row.refused_pct) },
      { label: "Sent back", right: true, render: (row) => pctText(row.returned_pct) },
      { label: "Bills not matching", right: true, render: (row) => pctText(row.invoice_problem_pct) },
      { label: "Above agreed price", right: true, render: (row) => Number(row.price_rises) > 0 ? `${num(row.price_rises)} line${Number(row.price_rises) === 1 ? "" : "s"}` : "—" }
    ]} />
  </Panel>;
}

function ApproveOrderDialog({ projectId, po, onClose, onApproved }: { projectId: string; po: Row; onClose: () => void; onApproved: () => void }) {
  const check = useLoader(() => api.getPoApprovalCheck(projectId, String(po.id)), [projectId, po.id], null as PoApprovalCheck | null);
  const action = useAction();
  const [note, setNote] = useState("");
  const data = check.data;
  const blocked = Boolean(data && !data.can_approve);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (blocked) { onClose(); return; }
    if (!data) return;
    if (await action.run(() => api.approvePurchaseOrder(projectId, String(po.id), note))) onApproved();
  }
  return <Dialog inline title={`Approve ${text(po.po_number)}`} onClose={onClose} onSubmit={submit} submitLabel={blocked ? "OK — leave it for the director" : "Approve purchase order"} busy={action.busy} error={action.error ?? check.error}>
    {!data ? <p className="text-sm text-slate-600">Checking the budget…</p> : <div className="grid max-w-3xl gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-slate-700">{text(po.supplier_name)} · {text(po.material)}</p>
        <strong className="font-display text-2xl text-[#173b63]">{money(data.total)}</strong>
      </div>
      {data.needs_director
        ? <div className={`rounded-lg p-3 text-sm ${blocked ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-900"}`}>
            <strong className="block">{blocked ? "This order needs a company admin (director) to approve it" : "You are approving as company admin"}</strong>
            <ul className="mt-1 list-disc pl-5">{data.reasons.map((reason) => <li key={reason}>{reason.charAt(0).toUpperCase() + reason.slice(1)}</li>)}</ul>
          </div>
        : <p className="rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">Within budget{data.limit !== null ? ` and within the ${money(data.limit)} approval limit` : ""}.</p>}
      {data.has_budget && data.codes.length > 0 && <table className="w-full text-sm">
        <thead><tr className="border-b border-slate-200 text-left text-xs text-slate-500"><th className="py-2">Cost code</th><th className="py-2 text-right">Budget</th><th className="py-2 text-right">Ordered + spent</th><th className="py-2 text-right">This order</th><th className="py-2 text-right">Left after</th></tr></thead>
        <tbody>{data.codes.map((code) => <tr key={code.cost_code_id ?? "none"} className="border-b border-slate-100">
          <td className="py-2">{code.cost_code_id ? `${text(code.code)} ${text(code.name, "")}` : <span className="text-rose-700">No cost code</span>}</td>
          <td className="py-2 text-right">{money(code.budget)}</td>
          <td className="py-2 text-right">{money(code.committed + code.actual)}</td>
          <td className="py-2 text-right">{money(code.this_po)}</td>
          <td className={`py-2 text-right font-semibold ${code.over ? "text-rose-700" : "text-emerald-700"}`}>{money(code.left_after)}</td>
        </tr>)}</tbody>
      </table>}
      {data.price_rises.length > 0 && <div className="rounded-lg border border-rose-200 p-3 text-sm">
        <strong className="block text-rose-800">Prices above the agreed price</strong>
        <ul className="mt-1 grid gap-1">{data.price_rises.map((line) => <li key={line.line_id}>{line.material}: {money(line.rate)} instead of {money(line.agreed_rate)}{line.price_note ? <span className="text-slate-600"> — {line.price_note}</span> : null}</li>)}</ul>
      </div>}
      {data.over_budget && !blocked && <label className={labelClass}><span>Why approve it over budget?<Req /></span><textarea required rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Extra slab thickness agreed with the client — budget revision to follow" className={inputClass} /></label>}
      {!data.over_budget && !blocked && <label className={labelClass}>Note (optional)<input maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} className={inputClass} /></label>}
    </div>}
  </Dialog>;
}

type ReceiptLine = { purchase_order_line_id: string | null; material_id: string | null; qty_received: number; qty_rejected: number; unit_cost: number; price_note: string };

function ReceiptDialog({ projectId, refs, po, onClose, onSaved }: { projectId: string; refs: Refs; po?: Row; onClose: () => void; onSaved: () => void }) {
  const [lines, setLines] = useState<ReceiptLine[]>([]);
  const [loaded, setLoaded] = useState(!po);
  const [form, setForm] = useState({ store_id: text(po?.deliver_to_store_id, "") || (refs.options("stores")[0]?.value ?? ""), receipt_date: today(), delivery_note: "" });
  const action = useAction();
  useLoader(async () => {
    if (!po) return [];
    const poLines = await api.listPurchaseOrderLines(projectId, String(po.id));
    setLines(poLines.map((line) => ({ purchase_order_line_id: String(line.id), material_id: line.material_id ? String(line.material_id) : null, qty_received: Number(line.to_come_qty ?? Math.max(Number(line.qty) - Number(line.received_qty ?? 0), 0)), qty_rejected: 0, unit_cost: Number(line.rate), price_note: "" }))
      .filter((line) => line.qty_received > 0));
    setLoaded(true);
    return poLines;
  }, [projectId, po?.id], [] as Row[]);
  const columns: GridColumn<ReceiptLine>[] = [
    { key: "material_id", label: "Material", type: "select", options: refs.options("materials"), width: "36%" },
    { key: "qty_received", label: "Arrived", type: "number" },
    { key: "qty_rejected", label: "Refused — damaged or wrong", type: "number" },
    { key: "unit_cost", label: "Price per unit", type: "number" },
    ...(po ? [{ key: "price_note" as const, label: "Why the price differs", placeholder: "Only if not the order price" }] : [])
  ];
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form.store_id) { action.setError("Choose the store the goods go into. Add a store under Stock if there is none."); return; }
    if (po && lines.length === 0) { action.setError("Everything on this order has already arrived. Record anything extra as a delivery without an order."); return; }
    if (lines.length === 0 || lines.some((line) => !line.material_id)) { action.setError("Every line needs a material."); return; }
    if (lines.some((line) => line.qty_rejected > line.qty_received)) { action.setError("Refused quantity cannot be more than what arrived."); return; }
    if (await action.run(() => api.createGoodsReceipt(projectId, { purchase_order_id: po ? po.id : null, store_id: form.store_id, receipt_date: form.receipt_date, delivery_note: form.delivery_note || null, lines }))) onSaved();
  }
  return <Dialog inline title={po ? `Record delivery for ${text(po.po_number)}` : "Record a delivery"} onClose={onClose} onSubmit={submit} submitLabel="Save delivery" busy={action.busy} error={action.error}>
    <p className="max-w-3xl text-sm text-slate-600">Check what arrived against the delivery note. The quantities show what is still to come on the order — change them if something is short, and enter anything damaged or wrong as refused.{po ? " Prices come from the order; changing one needs someone who can approve deliveries, and a reason." : ""}</p>
    <FormTabs wide tabs={[
    { label: "The delivery", required: true, content: <div className="grid max-w-4xl gap-4 sm:grid-cols-3">
      <label className={labelClass}><span>Into which store?<Req /></span><Select required value={form.store_id} onChange={(value) => setForm((current) => ({ ...current, store_id: value }))} options={refs.options("stores")} placeholder="Choose store…" /></label>
      <label className={labelClass}><span>Date it arrived<Req /></span><input type="date" required max={today()} value={form.receipt_date} onChange={(event) => setForm((current) => ({ ...current, receipt_date: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>Delivery number<input disabled value="Given automatically when you save" className={`${inputClass} bg-slate-50 text-slate-500`} /></label>
      {po && <label className={labelClass}>For purchase order<input disabled value={`${text(po.po_number)} · ${text(po.supplier_name)}`} className={`${inputClass} bg-slate-50 text-slate-500`} /></label>}
    </div> },
    { label: "What arrived", required: true, count: lines.length, content: loaded ? <LineGrid title="What arrived" rows={lines} columns={columns} onChange={setLines} blank={() => ({ purchase_order_line_id: null, material_id: null, qty_received: 0, qty_rejected: 0, unit_cost: 0, price_note: "" })} /> : <p className="text-sm text-slate-600">Loading the order lines…</p> }
    ]} />
  </Dialog>;
}

function GoodsReceiptsTab({ projectId, can, refs, onChanged }: TabProps) {
  const list = useLoader(() => api.listGoodsReceipts(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  const [returning, setReturning] = useState<string | null>(null);
  async function post(row: Row) {
    if (await action.run(() => api.postGoodsReceipt(projectId, String(row.id)), "Added to stock.")) { void list.reload(); onChanged(); }
  }
  if (returning) return <ReturnDialog projectId={projectId} refs={refs} poId={returning} onClose={() => setReturning(null)} onSaved={(message) => { setReturning(null); action.setNotice(message); void list.reload(); onChanged(); }} />;
  if (creating) return <ReceiptDialog projectId={projectId} refs={refs} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); action.setNotice("Delivery saved. Press Add to stock to put it into the store."); void list.reload(); onChanged(); }} />;
  return <Panel title="Deliveries" icon={Package} action={can("goods_receipts.create") ? "Record a delivery without an order" : undefined} onAction={() => setCreating(true)} primaryAction>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
    </div>
    <RowsTable rows={list.data} empty="No deliveries yet. Use Record delivery on a purchase order." columns={[
      { label: "Delivery", render: (row) => <span><strong className="text-slate-800">{text(row.number, "—")}</strong><small className="block text-xs text-slate-600">{day(row.receipt_date)}</small></span> },
      { label: "Purchase order", render: (row) => text(row.po_number) },
      { label: "Supplier", render: (row) => text(row.supplier_name) },
      { label: "Store", render: (row) => text(row.store_code) },
      { label: "Accepted", render: (row) => <span className="text-sm">{text(row.summary)}</span> },
      { label: "Value", right: true, render: (row) => money(row.accepted_value) },
      { label: "Status", render: (row) => <Pill>{text(row.status)}</Pill> }
    ]} actions={(row) => row.status === "Draft" && can("goods_receipts.approve") ? <button type="button" disabled={action.busy} className={rowButton("green")} onClick={() => void post(row)}>Add to stock</button>
      : row.status === "Posted" && row.purchase_order_id && can("supplier_returns.create") ? <button type="button" className={rowButton("slate")} onClick={() => { action.clear(); setReturning(String(row.purchase_order_id)); }}>Send back to supplier</button> : null} />
  </Panel>;
}

const invoiceTone: Record<string, string> = { Matched: "green", "On hold": "red", Approved: "blue", Paid: "", Rejected: "" };
type InvoiceCommand = { row: Row; command: "approve" | "reject" | "pay" };

function InvoicesTab({ projectId, can, onChanged }: TabProps) {
  const list = useLoader(() => api.listSupplierInvoices(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState("");
  const [doing, setDoing] = useState<InvoiceCommand | null>(null);
  const [note, setNote] = useState("");
  const [paidOn, setPaidOn] = useState(today());
  const [paymentRef, setPaymentRef] = useState("");
  const reload = () => { void list.reload(); onChanged(); };
  if (creating) return <InvoiceDialog projectId={projectId} onClose={() => setCreating(false)} onSaved={(status) => { setCreating(false); action.setNotice(status === "Matched" ? "Invoice saved. It matches the order and the deliveries, so it is ready to approve for payment." : "Invoice saved but put on hold — it does not match the order or the deliveries. Open it to see why."); reload(); }} />;
  if (doing) {
    const { row, command } = doing;
    const held = row.status === "On hold";
    const title = command === "approve" ? `Approve ${text(row.number)} for payment` : command === "reject" ? `Reject ${text(row.number)}` : `Mark ${text(row.number)} as paid`;
    return <Dialog inline title={title} onClose={() => { setDoing(null); action.clear(); }} busy={action.busy} error={action.error}
      submitLabel={command === "approve" ? "Approve for payment" : command === "reject" ? "Reject invoice" : "Mark as paid"}
      onSubmit={async (event) => {
        event.preventDefault();
        const body = command === "pay" ? { paid_on: paidOn, payment_ref: paymentRef } : { note };
        const done = { approve: "Approved for payment.", reject: "Invoice rejected.", pay: "Marked as paid." }[command];
        if (await action.run(() => api.commandSupplierInvoice(projectId, String(row.id), command, body), done)) { setDoing(null); reload(); }
      }}>
      <p className="text-sm text-slate-700">{text(row.supplier_name)}{text(row.supplier_invoice_no, "") ? ` · their invoice ${text(row.supplier_invoice_no)}` : ""} · {money(row.total)}</p>
      {command === "approve" && held && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">This invoice does not match the order or the deliveries. Only approve it if you have checked with the supplier.</p>}
      {command === "pay" ? <div className="grid max-w-xl gap-4 sm:grid-cols-2">
        <label className={labelClass}><span>Paid on<Req /></span><input type="date" required max={today()} value={paidOn} onChange={(event) => setPaidOn(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Payment reference<input maxLength={200} value={paymentRef} onChange={(event) => setPaymentRef(event.target.value)} placeholder="e.g. Cheque 004512" className={inputClass} /></label>
      </div> : <label className={`${labelClass} max-w-xl`}><span>{command === "reject" ? "Why is it rejected?" : held ? "Why pay it anyway?" : "Note"}{(command === "reject" || held) && <Req />}</span>
        <textarea rows={2} maxLength={1000} required={command === "reject" || held} value={note} onChange={(event) => setNote(event.target.value)} className={inputClass} /></label>}
    </Dialog>;
  }
  const open = (row: Row, command: InvoiceCommand["command"]) => { action.clear(); setNote(""); setPaymentRef(""); setPaidOn(today()); setDoing({ row, command }); };
  async function recheck(row: Row) {
    const result = await action.run(() => api.commandSupplierInvoice(projectId, String(row.id), "recheck"));
    if (result) { action.setNotice(result.status === "Matched" ? "It matches now." : "Still does not match."); void list.reload(); }
  }
  const statuses = ["On hold", "Matched", "Approved", "Paid", "Rejected"];
  const rows = filter ? list.data.filter((row) => row.status === filter) : list.data;
  return <Panel title="Supplier invoices" icon={FileText} action={can("supplier_invoices.create") ? "Enter a supplier invoice" : undefined} onAction={() => setCreating(true)} primaryAction>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
      <div className="flex flex-wrap gap-2">{["", ...statuses].map((status) => {
        const count = status ? list.data.filter((row) => row.status === status).length : list.data.length;
        return <button key={status || "all"} type="button" onClick={() => setFilter(status)} className={filter === status ? primaryButtonClass : secondaryButtonClass}>{status || "All"} · {count}</button>;
      })}</div>
    </div>
    <RowsTable rows={rows} expandLabel="Check against order and deliveries" empty="No supplier invoices yet. Enter one when a bill comes from a supplier." columns={[
      { label: "Invoice", render: (row) => <span><strong className="text-slate-800">{text(row.number, "—")}</strong>{text(row.supplier_invoice_no, "") ? <small className="block text-xs text-slate-600">Bill {text(row.supplier_invoice_no)}</small> : null}</span> },
      { label: "Supplier", render: (row) => <span>{text(row.supplier_name)}<small className="block text-xs text-slate-600">{text(row.po_number)}</small></span> },
      { label: "Date", render: (row) => <span>{day(row.invoice_date)}{row.due_date ? <small className={`block text-xs ${String(row.due_date).slice(0, 10) < today() && !["Paid", "Rejected"].includes(String(row.status)) ? "font-semibold text-rose-700" : "text-slate-600"}`}>due {day(row.due_date)}</small> : null}</span> },
      { label: "Total", right: true, render: (row) => <span>{money(row.total)}{Number(row.tax_amount) > 0 ? <small className="block text-xs text-slate-600">incl. tax {money(row.tax_amount)}</small> : null}</span> },
      { label: "Status", render: (row) => <span><Pill tone={invoiceTone[String(row.status)]}>{text(row.status)}</Pill>{row.status === "On hold" ? <small className="mt-1 block text-xs text-rose-700">{num(row.problem_lines)} line{Number(row.problem_lines) === 1 ? "" : "s"} don't match</small> : row.status === "Paid" ? <small className="mt-1 block text-xs text-slate-600">{day(row.paid_on)}{row.payment_ref ? ` · ${text(row.payment_ref)}` : ""}</small> : text(row.note, "") ? <small className="mt-1 block max-w-48 truncate text-xs text-slate-600" title={text(row.note)}>{text(row.note)}</small> : null}</span> }
    ]} expand={(row) => <LinesPreview load={() => api.listSupplierInvoiceLines(projectId, String(row.id))} columns={[
      { label: "Material", render: (line) => text(line.material) },
      { label: "Ordered", right: true, render: (line) => `${num(line.ordered)} ${text(line.unit, "")}` },
      { label: "Delivered", right: true, render: (line) => num(line.received) },
      { label: "Billed before", right: true, render: (line) => num(line.billed_before) },
      { label: "On this invoice", right: true, render: (line) => <strong>{num(line.qty)}</strong> },
      { label: "Order price", right: true, render: (line) => money(line.order_rate) },
      { label: "Invoice price", right: true, render: (line) => <span className={Number(line.rate) > Number(line.order_rate) ? "font-semibold text-rose-700" : undefined}>{money(line.rate)}</span> },
      { label: "Match", render: (line) => text(line.problems, "") ? <span className="text-xs font-semibold text-rose-700">{text(line.problems)}</span> : <span className="text-xs font-semibold text-emerald-700">✓ Matches</span> }
    ]} />} actions={(row) => {
      const live = row.status === "Matched" || row.status === "On hold";
      return <>
        {live && can("supplier_invoices.approve") && <button type="button" className={rowButton("green")} onClick={() => open(row, "approve")}>Approve for payment</button>}
        {row.status === "On hold" && can("supplier_invoices.edit") && <button type="button" disabled={action.busy} className={rowButton("slate")} onClick={() => void recheck(row)}>Check again</button>}
        {live && can("supplier_invoices.approve") && <button type="button" className={rowButton("slate")} onClick={() => open(row, "reject")}>Reject</button>}
        {row.status === "Approved" && can("supplier_invoices.approve") && <button type="button" className={rowButton()} onClick={() => open(row, "pay")}>Mark paid</button>}
      </>;
    }} />
  </Panel>;
}

type InvoiceLineDraft = { id: string; material: string; unit: string | null; ordered: number; received: number; billed_before: number; order_rate: number; qty: string; rate: string };

function invoiceLineProblems(line: InvoiceLineDraft) {
  const qty = Number(line.qty || 0);
  const open = Math.max(line.received - line.billed_before, 0);
  const problems: string[] = [];
  if (qty - open > 0.0005) problems.push(open <= 0.0005 ? "Nothing delivered is left to bill" : `Only ${num(open)} delivered and not yet billed`);
  if (Number(line.rate || 0) - line.order_rate > 0.00005) problems.push(`Above the order price ${money(line.order_rate)}`);
  return problems;
}

function InvoiceDialog({ projectId, onClose, onSaved }: { projectId: string; onClose: () => void; onSaved: (status: string) => void }) {
  const orders = useLoader(() => api.listProcurementPurchaseOrders(projectId), [projectId], [] as Row[]);
  const billable = orders.data.filter((row) => ["Ordered", "In transit", "Delivered"].includes(String(row.status)));
  const [poId, setPoId] = useState("");
  const invoices = useLoader(() => api.listSupplierInvoices(projectId), [projectId], [] as Row[]);
  const chosenPo = billable.find((row) => String(row.id) === poId);
  const billsOnPo = invoices.data.filter((row) => String(row.purchase_order_id) === poId).length;
  const [lines, setLines] = useState<InvoiceLineDraft[]>([]);
  const [loadingLines, setLoadingLines] = useState(false);
  const [form, setForm] = useState({ invoice_date: today(), due_date: "", tax_amount: "" });
  const action = useAction();
  async function choose(value: string) {
    setPoId(value);
    setLines([]);
    if (!value) return;
    setLoadingLines(true);
    try {
      const rows = await api.listPurchaseOrderToBill(projectId, value);
      setLines(rows.map((row) => ({ id: row.id, material: row.material, unit: row.unit, ordered: row.ordered, received: row.received, billed_before: row.billed_before, order_rate: row.rate, qty: String(+Math.max(row.received - row.billed_before, 0).toFixed(3)), rate: String(row.rate) })));
    } catch (error) { action.setError((error as Error).message); } finally { setLoadingLines(false); }
  }
  const billed = lines.filter((line) => Number(line.qty || 0) > 0);
  const subtotal = billed.reduce((sum, line) => sum + Number(line.qty) * Number(line.rate || 0), 0);
  const mismatched = billed.filter((line) => invoiceLineProblems(line).length > 0).length;
  const change = (id: string, patch: Partial<InvoiceLineDraft>) => setLines((current) => current.map((line) => line.id === id ? { ...line, ...patch } : line));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!poId) { action.setError("Choose the purchase order this invoice is for."); return; }
    if (billed.length === 0) { action.setError("Enter the quantity billed on at least one line."); return; }
    const result = await action.run(() => api.createSupplierInvoice(projectId, {
      purchase_order_id: poId, invoice_date: form.invoice_date, due_date: form.due_date || null, tax_amount: Number(form.tax_amount || 0),
      lines: billed.map((line) => ({ purchase_order_line_id: line.id, qty: Number(line.qty), rate: Number(line.rate || 0) }))
    }));
    if (result) onSaved(result.status);
  }
  return <Dialog inline title="Enter a supplier invoice" onClose={onClose} onSubmit={submit} submitLabel="Save invoice" busy={action.busy} error={action.error ?? orders.error}>
    <div className="grid max-w-4xl gap-4 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}><span>Purchase order<Req /></span><Select required value={poId} onChange={(value) => void choose(value)} options={billable.map((row) => ({ value: String(row.id), label: `${text(row.po_number)} · ${text(row.supplier_name)} · ${money(row.lines_total)}` }))} placeholder={billable.length ? "Choose the order…" : "No approved purchase orders yet"} /></label>
      <label className={labelClass}>Our invoice number<input disabled value="Given automatically when you save" className={`${inputClass} bg-slate-50 text-slate-500`} /></label>
      <label className={labelClass}>Supplier bill reference<input disabled value={chosenPo ? `${text(chosenPo.po_number)}-B${billsOnPo + 1}` : "Filled from the purchase order"} className={`${inputClass} bg-slate-50 text-slate-500`} /></label>
      <label className={labelClass}>Supplier<input disabled value={chosenPo ? text(chosenPo.supplier_name) : "Filled from the purchase order"} className={`${inputClass} bg-slate-50 text-slate-500`} /></label>
      <label className={labelClass}><span>Invoice date<Req /></span><input type="date" required max={today()} value={form.invoice_date} onChange={(event) => setForm({ ...form, invoice_date: event.target.value })} className={inputClass} /></label>
      <label className={labelClass}>Pay by<input type="date" min={form.invoice_date} value={form.due_date} onChange={(event) => setForm({ ...form, due_date: event.target.value })} className={inputClass} /></label>
      <label className={labelClass}>Tax on the invoice<input type="number" min={0} step="any" value={form.tax_amount} onChange={(event) => setForm({ ...form, tax_amount: event.target.value })} placeholder="0" className={inputClass} /></label>
    </div>
    {loadingLines && <p className="text-sm text-slate-600">Loading the order lines…</p>}
    {lines.length > 0 && <section className="max-w-5xl overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full min-w-[760px] text-sm">
        <thead><tr className="bg-slate-50 text-left text-xs text-slate-600"><th className="px-3 py-2">Material</th><th className="px-3 py-2 text-right">Ordered</th><th className="px-3 py-2 text-right">Delivered</th><th className="px-3 py-2 text-right">Billed before</th><th className="px-3 py-2">Billed now</th><th className="px-3 py-2">Price on invoice</th><th className="px-3 py-2 text-right">Amount</th></tr></thead>
        <tbody>{lines.map((line) => {
          const problems = Number(line.qty || 0) > 0 ? invoiceLineProblems(line) : [];
          return <tr key={line.id} className="border-t border-slate-100 align-top">
            <td className="px-3 py-2 font-semibold text-slate-800">{line.material}{problems.length > 0 && <small className="block text-xs font-semibold text-rose-700">{problems.join(" · ")}</small>}</td>
            <td className="px-3 py-2 text-right">{num(line.ordered)} {line.unit ?? ""}</td>
            <td className="px-3 py-2 text-right">{num(line.received)}</td>
            <td className="px-3 py-2 text-right">{num(line.billed_before)}</td>
            <td className="px-3 py-2"><input type="number" min={0} step="any" value={line.qty} onChange={(event) => change(line.id, { qty: event.target.value })} className={`${inputClass} w-28`} /></td>
            <td className="px-3 py-2"><input type="number" min={0} step="any" value={line.rate} onChange={(event) => change(line.id, { rate: event.target.value })} className={`${inputClass} w-28`} /></td>
            <td className="px-3 py-2 text-right tabular-nums">{money(Number(line.qty || 0) * Number(line.rate || 0))}</td>
          </tr>;
        })}</tbody>
        <tfoot className="border-t-2 border-slate-200">
          <tr><td colSpan={6} className="px-3 py-2 text-right text-slate-600">Lines</td><td className="px-3 py-2 text-right tabular-nums">{money(subtotal)}</td></tr>
          <tr><td colSpan={6} className="px-3 py-2 text-right font-semibold text-slate-800">Invoice total</td><td className="px-3 py-2 text-right font-bold tabular-nums">{money(subtotal + Number(form.tax_amount || 0))}</td></tr>
        </tfoot>
      </table>
    </section>}
    {lines.length > 0 && <p className={`max-w-4xl rounded-lg p-3 text-sm font-semibold ${mismatched ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>
      {mismatched ? `${mismatched} line${mismatched === 1 ? "" : "s"} do not match — the invoice will be put on hold until someone checks it.` : "Everything matches the order and the deliveries."}
    </p>}
  </Dialog>;
}

const returnTone: Record<string, string> = { "Replacement due": "amber", "Credit due": "red", Replaced: "green", Credited: "green", Closed: "" };
const returnHelp: Record<string, string> = {
  "Replacement due": "Waiting for the supplier to send new goods",
  "Credit due": "Ask the supplier for a credit note",
  Replaced: "New goods received",
  Credited: "Credit note received",
  Closed: "Not billed yet, so no credit note is needed"
};

function ReturnsTab({ projectId, can, refs, onChanged }: TabProps) {
  const list = useLoader(() => api.listSupplierReturns(projectId), [projectId], [] as Row[]);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  const [crediting, setCrediting] = useState<Row | null>(null);
  const [credit, setCredit] = useState({ credit_note_date: today(), credit_amount: "" });
  const reload = () => { void list.reload(); onChanged(); };
  if (creating) return <ReturnDialog projectId={projectId} refs={refs} onClose={() => setCreating(false)} onSaved={(message) => { setCreating(false); action.setNotice(message); reload(); }} />;
  if (crediting) return <Dialog inline title={`Credit note for ${text(crediting.number)}`} onClose={() => { setCrediting(null); action.clear(); }} busy={action.busy} error={action.error} submitLabel="Save credit note"
    onSubmit={async (event) => {
      event.preventDefault();
      const input = { credit_note_date: credit.credit_note_date, credit_amount: Number(credit.credit_amount || 0) };
      if (await action.run(() => api.recordReturnCredit(projectId, String(crediting.id), input), "Credit note saved. The supplier's invoices for this order now count it.")) { setCrediting(null); reload(); }
    }}>
    <p className="text-sm text-slate-700">{text(crediting.supplier_name)} · {text(crediting.po_number)} · credit expected {money(crediting.credit_expected)}</p>
    <div className="grid max-w-xl gap-4 sm:grid-cols-2">
      <label className={labelClass}>Credit note number<input disabled value="Given automatically when you save" className={`${inputClass} bg-slate-50 text-slate-500`} /></label>
      <label className={labelClass}>For return<input disabled value={text(crediting.number)} className={`${inputClass} bg-slate-50 text-slate-500`} /></label>
      <label className={labelClass}><span>Credit note date<Req /></span><input type="date" required max={today()} value={credit.credit_note_date} onChange={(event) => setCredit({ ...credit, credit_note_date: event.target.value })} className={inputClass} /></label>
      <label className={labelClass}><span>Amount credited<Req /></span><input type="number" required min={0} step="any" value={credit.credit_amount} onChange={(event) => setCredit({ ...credit, credit_amount: event.target.value })} className={inputClass} /></label>
    </div>
    {credit.credit_amount !== "" && Math.abs(Number(credit.credit_amount) - Number(crediting.credit_expected)) > 0.005 && <p className="max-w-xl rounded-lg bg-amber-50 p-3 text-sm text-amber-900">This is different from the {money(crediting.credit_expected)} expected. Check it with the supplier.</p>}
  </Dialog>;
  const due = list.data.filter((row) => row.status === "Credit due" || row.status === "Replacement due").length;
  return <Panel title="Returns to supplier" icon={Undo2} action={can("supplier_returns.create") ? "Send goods back" : undefined} onAction={() => setCreating(true)} primaryAction>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
      {due > 0 && <p className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">{due} return{due === 1 ? " is" : "s are"} still waiting on the supplier.</p>}
    </div>
    <RowsTable rows={list.data} expandLabel="What was sent back" empty="Nothing sent back yet. Use Send goods back when delivered goods are damaged, wrong or extra." columns={[
      { label: "Return", render: (row) => <span><strong className="text-slate-800">{text(row.number, "—")}</strong><small className="block text-xs text-slate-600">{day(row.return_date)}</small></span> },
      { label: "Supplier", render: (row) => <span>{text(row.supplier_name)}<small className="block text-xs text-slate-600">{text(row.po_number)} · from {text(row.store_name)}</small></span> },
      { label: "Goods", render: (row) => <span className="text-sm">{text(row.summary)}<small className="block max-w-64 truncate text-xs text-slate-600" title={text(row.reason)}>{text(row.reason)}</small></span> },
      { label: "Value", right: true, render: (row) => money(row.value) },
      { label: "Supplier will", render: (row) => row.remedy === "Replace" ? "Send new goods" : "Give a credit" },
      { label: "Status", render: (row) => <span><Pill tone={returnTone[String(row.status)]}>{text(row.status)}</Pill>
        <small className="mt-1 block text-xs text-slate-600">{row.status === "Credit due" ? `${money(row.credit_expected)} expected` : row.status === "Credited" ? `${text(row.credit_note_no, "") ? `${text(row.credit_note_no)} · ` : ""}${money(row.credit_amount)} credited` : returnHelp[String(row.status)]}</small></span> }
    ]} expand={(row) => <LinesPreview load={() => api.listSupplierReturnLines(projectId, String(row.id))} columns={[
      { label: "Material", render: (line) => text(line.material) },
      { label: "Sent back", right: true, render: (line) => `${num(line.qty)} ${text(line.unit, "")}` },
      { label: "Cost", right: true, render: (line) => money(line.unit_cost) },
      { label: "Value", right: true, render: (line) => money(line.value) },
      { label: "Already billed, to be credited", right: true, render: (line) => Number(line.credit_qty) > 0 ? `${num(line.credit_qty)} × ${money(line.rate)}` : "—" }
    ]} />} actions={(row) => row.status === "Credit due" && can("supplier_returns.edit")
      ? <button type="button" className={rowButton("green")} onClick={() => { action.clear(); setCredit({ credit_note_date: today(), credit_amount: String(row.credit_expected ?? "") }); setCrediting(row); }}>Record credit note</button> : null} />
  </Panel>;
}

type ReturnLineDraft = ReturnableLine & { qty: string };

function returnCredit(line: ReturnLineDraft) {
  const qty = Number(line.qty || 0);
  return Math.min(Math.max(line.billed - line.credited - (line.kept + line.awaiting_replacement - qty), 0), qty);
}

function ReturnDialog({ projectId, refs, poId: initialPo = "", onClose, onSaved }: { projectId: string; refs: Refs; poId?: string; onClose: () => void; onSaved: (message: string) => void }) {
  const orders = useLoader(() => api.listProcurementPurchaseOrders(projectId), [projectId], [] as Row[]);
  const returnable = orders.data.filter((row) => ["Ordered", "In transit", "Delivered"].includes(String(row.status)));
  const [poId, setPoId] = useState("");
  const [storeId, setStoreId] = useState("");
  const [lines, setLines] = useState<ReturnLineDraft[]>([]);
  const [loadingLines, setLoadingLines] = useState(false);
  const [form, setForm] = useState({ return_date: today(), reason: "", remedy: "Replace" as "Replace" | "Credit" });
  const action = useAction();
  async function load(po: string, store?: string) {
    setPoId(po);
    setLines([]);
    if (!po) return;
    setLoadingLines(true);
    try {
      const result = await api.listReturnable(projectId, po, store || undefined);
      setStoreId(result.store_id ?? store ?? "");
      setLines(result.lines.map((line) => ({ ...line, qty: "" })));
    } catch (error) { action.setError((error as Error).message); } finally { setLoadingLines(false); }
  }
  useEffect(() => { if (initialPo) void load(initialPo); }, [initialPo]);
  const chosen = lines.filter((line) => Number(line.qty || 0) > 0);
  const value = chosen.reduce((sum, line) => sum + Number(line.qty) * line.unit_cost, 0);
  const creditExpected = chosen.reduce((sum, line) => sum + returnCredit(line) * line.rate, 0);
  const tooMuch = (line: ReturnLineDraft) => {
    const qty = Number(line.qty || 0);
    if (qty - line.kept > 0.0005) return `Only ${num(line.kept)} kept from this order`;
    if (qty - line.on_hand > 0.0005) return `Only ${num(Math.max(line.on_hand, 0))} left in this store`;
    return "";
  };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!poId) { action.setError("Choose the purchase order the goods came on."); return; }
    if (!storeId) { action.setError("Choose the store the goods are taken from."); return; }
    if (chosen.length === 0) { action.setError("Enter how much is sent back on at least one line."); return; }
    const result = await action.run(() => api.createSupplierReturn(projectId, {
      purchase_order_id: poId, store_id: storeId, return_date: form.return_date, reason: form.reason, remedy: form.remedy,
      lines: chosen.map((line) => ({ purchase_order_line_id: line.id, qty: Number(line.qty) }))
    }));
    if (!result) return;
    onSaved(result.status === "Replacement due" ? `${result.number ?? "Return"} saved and taken out of stock. The order is open again for the replacement delivery, and the buyer has been told to chase it.`
      : result.status === "Credit due" ? `${result.number ?? "Return"} saved and taken out of stock. These goods were already billed, so a credit note of ${money(result.credit_expected)} is expected from the supplier.`
      : `${result.number ?? "Return"} saved and taken out of stock. Nothing was billed for these goods yet, so the supplier's invoice must leave them out.`);
  }
  return <Dialog inline title="Send goods back to the supplier" onClose={onClose} onSubmit={submit} submitLabel="Send back and take out of stock" busy={action.busy} error={action.error ?? orders.error}>
    <div className="grid max-w-4xl gap-4 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}><span>Purchase order the goods came on<Req /></span><Select required value={poId} onChange={(next) => void load(next, storeId)} options={returnable.map((row) => ({ value: String(row.id), label: `${text(row.po_number)} · ${text(row.supplier_name)}` }))} placeholder={returnable.length ? "Choose the order…" : "No approved purchase orders yet"} /></label>
      <label className={labelClass}>Return number<input disabled value="Given automatically when you save" className={`${inputClass} bg-slate-50 text-slate-500`} /></label>
      <label className={labelClass}><span>Taken from store<Req /></span><Select required value={storeId} onChange={(next) => { setStoreId(next); if (poId) void load(poId, next); }} options={refs.options("stores")} placeholder="Choose the store…" /></label>
      <label className={labelClass}><span>Date sent back<Req /></span><input type="date" required max={today()} value={form.return_date} onChange={(event) => setForm({ ...form, return_date: event.target.value })} className={inputClass} /></label>
      <fieldset className="grid gap-2 text-sm font-semibold text-slate-700"><legend className="mb-1">What should the supplier do?<Req /></legend>
        {([["Replace", "Send new goods to replace them"], ["Credit", "Take them back and give us a credit — we don't need them"]] as const).map(([key, label]) =>
          <label key={key} className="flex items-center gap-2 font-normal"><input type="radio" name="remedy" checked={form.remedy === key} onChange={() => setForm({ ...form, remedy: key })} />{label}</label>)}
      </fieldset>
      <label className={`${labelClass} sm:col-span-2`}><span>Why are they going back?<Req /></span><textarea required rows={2} maxLength={1000} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} placeholder="e.g. 20 bags wet and set hard, found when opened" className={inputClass} /></label>
    </div>
    {loadingLines && <p className="text-sm text-slate-600">Loading the order lines…</p>}
    {!loadingLines && poId && lines.length === 0 && <p className="text-sm text-slate-600">Nothing from this order has been added to stock yet.</p>}
    {lines.length > 0 && <section className="max-w-5xl overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full min-w-[700px] text-sm">
        <thead><tr className="bg-slate-50 text-left text-xs text-slate-600"><th className="px-3 py-2">Material</th><th className="px-3 py-2 text-right">Kept from this order</th><th className="px-3 py-2 text-right">In this store</th><th className="px-3 py-2">Send back</th><th className="px-3 py-2 text-right">Value</th></tr></thead>
        <tbody>{lines.map((line) => {
          const problem = tooMuch(line);
          return <tr key={line.id} className="border-t border-slate-100 align-top">
            <td className="px-3 py-2 font-semibold text-slate-800">{line.material}{problem && <small className="block text-xs font-semibold text-rose-700">{problem}</small>}</td>
            <td className="px-3 py-2 text-right">{num(line.kept)} {line.unit ?? ""}</td>
            <td className="px-3 py-2 text-right">{num(line.on_hand)}</td>
            <td className="px-3 py-2"><input type="number" min={0} step="any" value={line.qty} onChange={(event) => setLines((current) => current.map((item) => item.id === line.id ? { ...item, qty: event.target.value } : item))} className={`${inputClass} w-28`} /></td>
            <td className="px-3 py-2 text-right tabular-nums">{money(Number(line.qty || 0) * line.unit_cost)}</td>
          </tr>;
        })}</tbody>
        <tfoot className="border-t-2 border-slate-200"><tr><td colSpan={4} className="px-3 py-2 text-right font-semibold text-slate-800">Value sent back</td><td className="px-3 py-2 text-right font-bold tabular-nums">{money(value)}</td></tr></tfoot>
      </table>
    </section>}
    {chosen.length > 0 && <p className="max-w-4xl rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
      {form.remedy === "Replace" ? "The goods leave stock now. The order opens again so the replacement can be recorded as a normal delivery."
        : creditExpected > 0 ? <>The supplier has already been paid or approved for some of these goods — a credit note of <strong>{money(creditExpected)}</strong> will be expected.</>
        : "Nothing was billed for these goods yet, so no credit note is needed — the supplier's invoice must leave them out."}
    </p>}
  </Dialog>;
}

function StockTab({ projectId, can, refs, onChanged }: TabProps) {
  const list = useLoader(() => api.listStock(projectId), [projectId], [] as Row[]);
  const mismatches = useLoader(() => api.getLegacyStockMismatches(projectId).catch(() => [] as Row[]), [projectId], [] as Row[]);
  const action = useAction();
  const [addingStore, setAddingStore] = useState(false);
  const [editingStore, setEditingStore] = useState<Row | null>(null);
  const [moving, setMoving] = useState<Row | null>(null);
  const levels = useLoader(() => api.listReorderLevels(projectId), [projectId], [] as ReorderLine[]);
  const [minimum, setMinimum] = useState<Partial<ReorderLine> | null>(null);
  const stores = refs.options("stores");
  const stockTabs = ["Stock on hand", "Minimum stock levels", "Stores"];
  const [stockTab, setStockTab] = useState(stockTabs[0]);
  const [storeId, setStoreId] = useState("");
  const store = stores.find((option) => option.value === storeId);
  const inStore = (id: string) => list.data.filter((row) => String(row.store_id) === id);
  const worth = (rows: Row[]) => rows.reduce((sum, row) => sum + Number(row.qty) * Number(row.weighted_average_cost), 0);
  const shown = store ? inStore(store.value) : list.data;
  const total = worth(shown);
  const belowCount = levels.data.filter((line) => line.below).length;
  const storeButton = (value: string, label: string, count: number) => <button key={value || "all"} type="button" aria-pressed={storeId === value} onClick={() => setStoreId(value)} className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm font-semibold ${storeId === value ? "border-[#173b63] bg-[#173b63] text-white" : "border-slate-300 bg-white text-slate-700 hover:border-[#173b63]"}`}>{label}<span className={`rounded-full px-2 text-xs ${storeId === value ? "bg-white/20" : "bg-slate-100 text-slate-600"}`}>{count}</span></button>;
  if (minimum) return <MinimumDialog projectId={projectId} refs={refs} line={minimum} taken={levels.data.map((line) => line.material_id)} onClose={() => setMinimum(null)} onSaved={() => { setMinimum(null); action.setNotice("Minimum saved. The order plan checks it every day."); void levels.reload(); onChanged(); }} />;
  if (addingStore || editingStore) return <StoreDialog projectId={projectId} refs={refs} store={editingStore ?? undefined} onClose={() => { setAddingStore(false); setEditingStore(null); }} onSaved={() => { action.setNotice(editingStore ? "Store saved." : "Store added."); setAddingStore(false); setEditingStore(null); refs.reload(); }} />;
  if (moving) return <MovementDialog projectId={projectId} refs={refs} row={moving} onClose={() => setMoving(null)} onSaved={(message) => { setMoving(null); action.setNotice(message); void list.reload(); onChanged(); }} />;
  return <div className="grid gap-4">
    <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
    <section className="flex flex-wrap items-center rounded-xl border border-slate-200 bg-white">
      <div className="min-w-0 flex-1"><TabBar tabs={stockTabs} active={stockTab} onChange={setStockTab} counts={{ "Minimum stock levels": belowCount }} /></div>
      {can("stores.create") && <button type="button" className={`${primaryButtonClass} m-2`} onClick={() => setAddingStore(true)}><Plus size={16} />Add store</button>}
    </section>
    {stockTab === "Stock on hand" && stores.length === 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">There are no stores yet. Add one so deliveries have somewhere to go.<button type="button" className={secondaryButtonClass} onClick={() => setStockTab("Stores")}>Go to Stores</button></div>}
    {stockTab === "Stock on hand" && <Panel title={`${store ? store.label : "All stores"} · worth ${money(total)}`} icon={Package} action={can("stock.edit") ? "Issue or move stock" : undefined} onAction={() => setMoving(store ? { store_id: store.value } : {})} primaryAction>
      {stores.length > 1 && <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-4"><span className="text-xs font-semibold text-slate-500">Show</span>{storeButton("", "All stores", list.data.length)}{stores.map((option) => storeButton(option.value, option.label, inStore(option.value).length))}</div>}
      <RowsTable rows={shown.map((row): Row => ({ ...row, id: `${String(row.store_id)}-${String(row.material_id)}` }))} empty={store ? "Nothing in this store yet." : "No stock yet. Stock appears here when a delivery is added to stock."} columns={[
        { label: "Material", render: (row) => `${text(row.material_code)} — ${text(row.material_name)}` },
        ...(store ? [] : [{ label: "Store", render: (row: Row) => text(row.store_code) }]),
        { label: "On hand", right: true, render: (row) => Number(row.qty) <= 0 ? <Pill tone="red">{num(row.qty)}</Pill> : num(row.qty) },
        { label: "Average price", right: true, render: (row) => money(row.weighted_average_cost) },
        { label: "Worth", right: true, render: (row) => money(Number(row.qty) * Number(row.weighted_average_cost)) }
      ]} actions={can("stock.edit") ? (row) => <button type="button" className={rowButton()} onClick={() => setMoving(row)}>Issue or move</button> : undefined} />
      {mismatches.data.length > 0 && <div className="border-t border-slate-100 p-4"><p className="mb-2 text-sm font-semibold text-amber-800">Old stock records that could not be matched to a material ({mismatches.data.length})</p><ul className="list-disc pl-5 text-sm text-slate-700">{mismatches.data.slice(0, 10).map((row, index) => <li key={String(row.id ?? index)}>{text(row.material_text)}: {text(row.reason)}</li>)}</ul></div>}
    </Panel>}
    {stockTab === "Minimum stock levels" && <MinimumLevels projectId={projectId} can={can} list={levels} onEdit={setMinimum} onChanged={onChanged} />}
    {stockTab === "Stores" && <Panel title={`Stores · ${stores.length}`} icon={Package} action={can("stores.create") ? "Add store" : undefined} onAction={() => setAddingStore(true)} primaryAction>
      <RowsTable rows={stores.map((option): Row => ({ ...refs.find("stores", option.value), id: option.value, label: option.label }))} empty="No stores yet. Add one so deliveries have somewhere to go." columns={[
        { label: "Store", render: (row) => <span><strong>{text(row.label)}</strong>{row.location_name ? <small className="block text-xs text-slate-600">{text(row.location_name)}</small> : null}</span> },
        { label: "Kept by", render: (row) => row.keeper_name ? <span>{text(row.keeper_name)}{row.contact_phone ? <small className="block text-xs text-slate-600">{text(row.contact_phone)}</small> : null}</span> : <span className="text-slate-500">Not set</span> },
        { label: "Deliveries to", render: (row) => row.delivery_address ? <span className="text-sm">{text(row.delivery_address)}</span> : <span className="text-sm text-slate-500">Site address</span> },
        { label: "Materials held", right: true, render: (row) => num(inStore(String(row.id)).filter((line) => Number(line.qty) > 0).length) },
        { label: "Worth", right: true, render: (row) => money(worth(inStore(String(row.id)))) }
      ]} actions={(row) => <>
        <button type="button" className={rowButton()} onClick={() => { setStoreId(String(row.id)); setStockTab("Stock on hand"); }}>View stock</button>
        {can("stores.create") && <button type="button" className={rowButton("slate")} onClick={() => setEditingStore(row)}>Change</button>}
      </>} />
    </Panel>}
  </div>;
}

function MinimumLevels({ projectId, can, list, onEdit, onChanged }: { projectId: string; can: Can; list: { data: ReorderLine[]; error: string | null; loading: boolean; reload: () => Promise<unknown> | void }; onEdit: (line: Partial<ReorderLine>) => void; onChanged: () => void }) {
  const action = useAction();
  const editable = can("stock.edit");
  async function remove(line: ReorderLine) {
    if (!window.confirm(`Stop watching the minimum for ${line.material_name}?`)) return;
    if (await action.run(() => api.deleteReorderLevel(projectId, line.material_id), "Minimum removed.") !== undefined) { void list.reload(); onChanged(); }
  }
  return <Panel title="Minimum stock levels" icon={Package} action={editable ? "Set a minimum" : undefined} onAction={() => onEdit({})}>
    <div className="grid gap-3 p-4">
      <Notice error={action.error ?? list.error} notice={action.notice} onClose={action.clear} />
      <p className="text-sm text-slate-600">For materials used every day that are not tied to one activity, such as cement for patching, nails or diesel. When stock in hand plus what is coming in, less what the schedule uses before a new order can arrive, drops below the minimum, it shows under What to order and in the daily alert.</p>
    </div>
    <RowsTable rows={list.data.map((line) => ({ ...line, id: line.material_id })) as unknown as Row[]} empty={list.loading ? "Loading…" : "No minimums set."} columns={[
      { label: "Material", render: (row) => `${text(row.material_code)} — ${text(row.material_name)}` },
      { label: "In store", right: true, render: (row) => `${num(row.on_hand)} ${text(row.unit_code, "")}` },
      { label: "Coming in", right: true, render: (row) => Number(row.incoming) > 0 ? num(row.incoming) : "—" },
      { label: "Minimum", right: true, render: (row) => num(row.min_qty) },
      { label: "Usual order", right: true, render: (row) => row.reorder_qty ? num(row.reorder_qty) : "—" },
      { label: "Status", render: (row) => row.below ? <Pill tone="red">Order {num(row.suggested_qty)}</Pill> : <Pill tone="green">OK</Pill> }
    ]} onEdit={editable ? (row) => onEdit(row as unknown as ReorderLine) : undefined} actions={editable ? (row) => <button type="button" className={rowButton("red")} onClick={() => void remove(row as unknown as ReorderLine)}>Remove</button> : undefined} />
  </Panel>;
}

function MinimumDialog({ projectId, refs, line, taken, onClose, onSaved }: { projectId: string; refs: Refs; line: Partial<ReorderLine>; taken: string[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ material_id: line.material_id ?? "", min_qty: line.min_qty === undefined ? "" : String(line.min_qty), reorder_qty: line.reorder_qty ? String(line.reorder_qty) : "" });
  const action = useAction();
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => api.setReorderLevel(projectId, form.material_id, { min_qty: Number(form.min_qty), reorder_qty: form.reorder_qty ? Number(form.reorder_qty) : null }))) onSaved();
  }
  return <Dialog inline title={line.material_id ? `Minimum for ${text(line.material_name)}` : "Set a minimum stock level"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid max-w-3xl gap-4 sm:grid-cols-3">
      <label className={`${labelClass} sm:col-span-3`}><span>Material<Req /></span><Select required disabled={Boolean(line.material_id)} value={form.material_id} onChange={(value) => setForm((current) => ({ ...current, material_id: value }))} options={refs.options("materials").filter((option) => option.value === line.material_id || !taken.includes(option.value))} placeholder="Choose material…" /></label>
      <label className={labelClass}><span>Keep at least<Req /></span><input type="number" inputMode="decimal" min={0} step="any" required value={form.min_qty} onChange={(event) => setForm((current) => ({ ...current, min_qty: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>Usual order quantity<input type="number" inputMode="decimal" min={0} step="any" value={form.reorder_qty} onChange={(event) => setForm((current) => ({ ...current, reorder_qty: event.target.value }))} placeholder="Just top up" className={inputClass} /></label>
    </div>
    <Hint>Leave the usual order quantity empty to order only enough to get back to the minimum.</Hint>
  </Dialog>;
}

function StoreDialog({ projectId, refs, store, onClose, onSaved }: { projectId: string; refs: Refs; store?: Row; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ name: text(store?.name, ""), keeper_user_id: text(store?.keeper_user_id, ""), location_id: text(store?.location_id, ""), contact_phone: text(store?.contact_phone, ""), delivery_address: text(store?.delivery_address, "") });
  const [ownAddress, setOwnAddress] = useState(Boolean(store?.delivery_address));
  const action = useAction();
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const members = refs.options("members");
  const keeperOptions = form.keeper_user_id && !members.some((option) => option.value === form.keeper_user_id) ? [{ value: form.keeper_user_id, label: text(store?.keeper_name) }, ...members] : members;
  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = { name: form.name, keeper_user_id: form.keeper_user_id || null, location_id: form.location_id || null, contact_phone: form.contact_phone || null, delivery_address: ownAddress ? form.delivery_address || null : null };
    if (await action.run(() => store ? api.updateStore(projectId, String(store.id), input) : api.createStore(projectId, input))) onSaved();
  }
  return <Dialog inline title={store ? `Change ${text(store.name)}` : "Add a store"} onClose={onClose} onSubmit={submit} busy={action.busy} error={action.error}>
    <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}><span>Name<Req /></span><input required value={form.name} onChange={(event) => set("name")(event.target.value)} placeholder="e.g. Main site store" className={inputClass} /></label>
      <label className={labelClass}>Kept by<Select value={form.keeper_user_id} onChange={set("keeper_user_id")} options={keeperOptions} placeholder="Not set" />
        <span className="font-normal text-slate-600">The storekeeper. Printed on purchase orders as the person to call.</span></label>
      <label className={labelClass}>Contact phone<input type="tel" value={form.contact_phone} onChange={(event) => set("contact_phone")(event.target.value)} placeholder="Uses the site phone if empty" className={inputClass} /></label>
      <label className={`${labelClass} sm:col-span-2`}>Where on site<Select value={form.location_id} onChange={set("location_id")} options={refs.options("locations")} placeholder="Not set" /></label>
    </div>
    <fieldset className="grid max-w-3xl gap-2">
      <legend className="mb-2 text-sm font-semibold text-slate-700">Where do suppliers deliver?</legend>
      <label className="flex min-h-11 items-center gap-3 text-sm text-slate-800"><input type="radio" name="address" className="size-5" checked={!ownAddress} onChange={() => setOwnAddress(false)} />Same as the site address (Settings → Project details)</label>
      <label className="flex min-h-11 items-center gap-3 text-sm text-slate-800"><input type="radio" name="address" className="size-5" checked={ownAddress} onChange={() => setOwnAddress(true)} />This store has its own gate or address</label>
      {ownAddress && <textarea required rows={2} value={form.delivery_address} onChange={(event) => set("delivery_address")(event.target.value)} placeholder="e.g. Camp B, 12 km post, Kandy Rd — turn left after the bridge" className={inputClass} />}
    </fieldset>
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
