import { useState, type FormEvent } from "react";
import { api, type ScheduleActivity, type WorkOrder as ApiWorkOrder, type WorkOrderInput } from "../../../lib/api";
import { Dialog, FormTabs, Req, Select, inputClass, labelClass, useLoader } from "./components";
import { useRefs } from "./refs";

const priorities = ["Low", "Normal", "High", "Urgent"] as const;

export function WorkOrderDialog({ projectId, order, onClose, onSaved }: { projectId: string; order?: ApiWorkOrder; onClose: () => void; onSaved: (order: ApiWorkOrder, created: boolean) => void }) {
  const refs = useRefs(projectId, ["wbs", "locations", "crews", "cost-codes", "units"]);
  const [form, setForm] = useState({
    activity: order?.activity ?? "",
    wbs_node_id: order?.wbs_node_id ?? "",
    activity_id: order?.activity_id ?? "",
    location_id: order?.location_id ?? "",
    location: order?.location ?? "",
    crew_id: order?.crew_id ?? "",
    planned_quantity: order?.planned_quantity === null || order?.planned_quantity === undefined ? "" : String(order.planned_quantity),
    unit: order?.unit ?? "",
    cost_code_id: order?.cost_code_id ?? "",
    planned_start: order?.planned_start?.slice(0, 10) ?? "",
    planned_finish: order?.planned_finish?.slice(0, 10) ?? "",
    priority: order?.priority ?? "Normal",
    instructions: order?.instructions ?? ""
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const unitOptions = (refs.rows.units ?? []).map((row) => ({ value: String((row as Record<string, unknown>).code), label: String((row as Record<string, unknown>).code) }));
  const hasLocations = refs.options("locations").length > 0;
  const activities = useLoader(() => api.getSchedule(projectId).then((schedule) => schedule.activities), [projectId], [] as ScheduleActivity[]);
  function chooseActivity(id: string) {
    const picked = activities.data.find((item) => item.id === id);
    setForm((current) => ({
      ...current,
      activity_id: id,
      planned_start: current.planned_start || picked?.start_date || "",
      planned_finish: current.planned_finish || picked?.finish_date || "",
      wbs_node_id: current.wbs_node_id || picked?.wbs_node_id || ""
    }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (form.planned_start && form.planned_finish && form.planned_finish < form.planned_start) { setError("Planned finish must be on or after the planned start."); return; }
    const locationName = form.location_id ? String(refs.find("locations", form.location_id)?.name ?? form.location) : form.location;
    if (!locationName.trim()) { setError("Choose or type a location."); return; }
    const crew = form.crew_id ? String(refs.find("crews", form.crew_id)?.name ?? "") : "";
    const input: WorkOrderInput = {
      activity: form.activity.trim(),
      location: locationName,
      location_id: form.location_id || null,
      wbs_node_id: form.wbs_node_id || null,
      activity_id: form.activity_id || null,
      crew_id: form.crew_id || null,
      crew,
      planned_quantity: form.planned_quantity === "" ? null : Number(form.planned_quantity),
      unit: form.unit || null,
      cost_code_id: form.cost_code_id || null,
      planned_start: form.planned_start || null,
      planned_finish: form.planned_finish || null,
      priority: form.priority as WorkOrderInput["priority"],
      instructions: form.instructions || null
    };
    setBusy(true); setError(null);
    try {
      const saved = order ? await api.updateWorkOrder(projectId, order.id, input) : await api.createWorkOrder(projectId, input);
      onSaved(saved, !order);
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }

  const job = <div className="grid gap-4 sm:grid-cols-2">
    <label className={`${labelClass} sm:col-span-2`}><span>What needs to be done?<Req /></span><input autoFocus required value={form.activity} onChange={(event) => set("activity")(event.target.value)} placeholder="e.g. Pour level 4 slab" className={inputClass} /></label>
    <label className={labelClass}><span>Where?<Req /></span>{hasLocations
      ? <Select required value={form.location_id} onChange={set("location_id")} options={refs.options("locations")} placeholder="Choose a location…" />
      : <input required value={form.location} onChange={(event) => set("location")(event.target.value)} placeholder="e.g. Tower / Level 4" className={inputClass} />}</label>
    <label className={labelClass}>Which crew?<Select value={form.crew_id} onChange={set("crew_id")} options={refs.options("crews", true)} placeholder="Not given to a crew yet" /></label>
    <label className={labelClass}>Target quantity<input type="number" inputMode="decimal" min={0} step="any" value={form.planned_quantity} onChange={(event) => set("planned_quantity")(event.target.value)} placeholder="e.g. 120" className={inputClass} /></label>
    <label className={labelClass}>Unit{unitOptions.length > 0
      ? <Select value={form.unit} onChange={set("unit")} options={unitOptions} placeholder="Not set" />
      : <input value={form.unit} onChange={(event) => set("unit")(event.target.value)} placeholder="e.g. m3" className={inputClass} />}</label>
    <label className={`${labelClass} sm:col-span-2`}>Instructions for the crew<textarea rows={3} value={form.instructions} onChange={(event) => set("instructions")(event.target.value)} placeholder="Anything the crew needs to know" className={inputClass} /></label>
  </div>;
  const plan = <div className="grid gap-4 sm:grid-cols-2">
    <label className={`${labelClass} sm:col-span-2`}>Schedule activity<Select value={form.activity_id} onChange={chooseActivity} options={activities.data.map((item) => ({ value: item.id, label: `${item.title} · ${item.start_date} → ${item.finish_date}` }))} placeholder="Not linked" />
      <span className="font-normal text-slate-500">Progress from daily reports then moves the schedule forward. Its dates and work package are filled in for you.</span></label>
    <label className={`${labelClass} sm:col-span-2`}>Work breakdown item<Select value={form.wbs_node_id} onChange={set("wbs_node_id")} options={refs.options("wbs")} placeholder="Not linked" /></label>
    <label className={labelClass}>Start on<input type="date" value={form.planned_start} onChange={(event) => set("planned_start")(event.target.value)} className={inputClass} /></label>
    <label className={labelClass}>Finish by<input type="date" min={form.planned_start || undefined} value={form.planned_finish} onChange={(event) => set("planned_finish")(event.target.value)} className={inputClass} /></label>
    <label className={labelClass}>Priority<Select value={form.priority} onChange={set("priority")} options={priorities.map((value) => ({ value, label: value }))} /></label>
  </div>;
  const cost = <div className="grid gap-4 sm:grid-cols-2">
    <label className={labelClass}>Cost code<Select value={form.cost_code_id} onChange={set("cost_code_id")} options={refs.options("cost-codes")} placeholder="Not set" />
      <span className="font-normal text-slate-500">Labour, machine and material costs booked on this work order go to this cost code in Costs &amp; budget.</span></label>
  </div>;
  return <Dialog inline title={order ? `Edit work order ${order.code}` : "New work order"} onClose={onClose} onSubmit={submit} submitLabel={order ? "Save changes" : "Create work order"} busy={busy} error={error}>
    <FormTabs tabs={[
      { label: "The job", required: true, content: job },
      { label: "Schedule & plan", hint: "Link it to the schedule and work breakdown so progress and dates stay connected.", content: plan },
      { label: "Cost", hint: "So the cost of this work shows in the right budget line.", content: cost }
    ]} />
  </Dialog>;
}
