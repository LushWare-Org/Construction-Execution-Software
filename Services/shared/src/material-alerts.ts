import type { MaterialAlert } from "./material-planning.js";

const URGENCY: Partial<Record<MaterialAlert, number>> = { "Order soon": 1, "Delivery late": 2, "Order now": 3, "Too late": 4 };

export interface AlertLine {
  id: string;
  status: MaterialAlert;
  material_name: string;
  unit_code: string | null;
  short_qty: number;
  order_by: string | null;
  need_by: string | null;
  arrives: string | null;
  activity_code: string | null;
  activity_title: string | null;
}

export function pickMaterialAlerts<T extends Pick<AlertLine, "id" | "status">>(lines: readonly T[], alreadySent: ReadonlyMap<string, string>) {
  const alerting = lines.filter((line) => URGENCY[line.status] !== undefined);
  const fresh = alerting.filter((line) => {
    const before = alreadySent.get(line.id);
    return !before || (URGENCY[before as MaterialAlert] ?? 0) < URGENCY[line.status]!;
  });
  return { alerting, fresh };
}

const readable = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const APPROVAL_OVERDUE = "Approval overdue";

export function pickApprovalAlerts<T extends Pick<AlertLine, "id" | "status" | "order_by">>(lines: readonly T[], today: string, alreadySent: ReadonlyMap<string, string>) {
  const stuck = lines.filter((line) => line.status === "Requested" && line.order_by !== null && line.order_by <= today);
  return { stuck, fresh: stuck.filter((line) => alreadySent.get(line.id) !== APPROVAL_OVERDUE) };
}

export type ApprovalStage = "requisition_submitted" | "requisition_approved" | "purchase_order_requested";
export interface OpenDocument { stage: ApprovalStage; number: string; material_id: string }
export interface StuckLine { material_id: string; material_name: string; order_by: string | null; need_by: string | null }

const STAGES: Record<ApprovalStage, { permission: string; waiting: string; action: string }> = {
  requisition_submitted: { permission: "requisitions.approve", waiting: "waiting for approval", action: "Open Materials → Requests to approve or send them back." },
  requisition_approved: { permission: "purchase_orders.create", waiting: "approved, no purchase order yet", action: "Open Materials → Requests and press Create purchase order." },
  purchase_order_requested: { permission: "purchase_orders.approve", waiting: "waiting for approval", action: "Open Materials → Purchase orders to approve them." }
};

export function approvalAlertMessages(projectName: string, lines: readonly StuckLine[], documents: readonly OpenDocument[]) {
  return (Object.keys(STAGES) as ApprovalStage[]).flatMap((stage) => {
    const docs = documents.filter((doc) => doc.stage === stage && lines.some((line) => line.material_id === doc.material_id));
    if (docs.length === 0) return [];
    const numbers = [...new Set(docs.map((doc) => doc.number))].sort();
    const body = numbers.map((number) => {
      const materials = lines.filter((line) => docs.some((doc) => doc.number === number && doc.material_id === line.material_id))
        .map((line) => `${line.material_name}${line.order_by ? ` (should have been ordered by ${readable(line.order_by)}${line.need_by ? `, needed ${readable(line.need_by)}` : ""})` : ""}`);
      return `• ${number} — ${STAGES[stage].waiting}: ${[...new Set(materials)].join("; ")}`;
    });
    const kind = stage === "purchase_order_requested" ? "purchase order" : "request";
    return [{
      permission: STAGES[stage].permission,
      title: `${numbers.length} ${kind}${numbers.length === 1 ? "" : "s"} holding up materials on ${projectName}`,
      message: [...body, "", "The order date has passed, so delivery may now be late.", STAGES[stage].action].join("\n")
    }];
  });
}

export interface ReorderAlertLine { material_name: string; unit_code: string | null; min_qty: number; projected: number; suggested_qty: number }

export function pickReorderAlerts<T extends { below: boolean; alerted_at: string | null }>(lines: readonly T[]) {
  return { fresh: lines.filter((line) => line.below && !line.alerted_at), cleared: lines.filter((line) => !line.below && line.alerted_at) };
}

export function materialAlertMessage(projectName: string, lines: readonly AlertLine[], reorders: readonly ReorderAlertLine[] = []) {
  const counts = (["Too late", "Order now", "Delivery late", "Order soon"] as MaterialAlert[])
    .map((status) => [status, lines.filter((line) => line.status === status).length] as const)
    .filter(([, count]) => count > 0)
    .map(([status, count]) => `${count} ${status.toLowerCase()}`);
  if (reorders.length > 0) counts.push(`${reorders.length} below minimum stock`);
  const unitOf = (line: { unit_code: string | null }) => line.unit_code ? ` ${line.unit_code}` : "";
  const reorderBody = reorders.map((line) => `• ${line.material_name}: will drop to ${+Math.max(line.projected, 0).toFixed(3)}${unitOf(line)}, minimum ${+line.min_qty.toFixed(3)}${unitOf(line)} — order ${+line.suggested_qty.toFixed(3)}${unitOf(line)}`);
  const ordered = [...lines].sort((a, b) => (URGENCY[b.status] ?? 0) - (URGENCY[a.status] ?? 0) || (a.order_by ?? "9999").localeCompare(b.order_by ?? "9999"));
  const body = ordered.map((line) => {
    const what = line.status === "Delivery late"
      ? `on order but arrives ${line.arrives ? readable(line.arrives) : "late"}`
      : `short ${+line.short_qty.toFixed(3)}${line.unit_code ? ` ${line.unit_code}` : ""}`;
    const when = [line.status !== "Delivery late" && line.order_by ? `order by ${readable(line.order_by)}` : "", line.need_by ? `needed ${readable(line.need_by)}` : ""].filter(Boolean).join(", ");
    const forWhat = line.activity_code ? ` for ${line.activity_code} ${line.activity_title ?? ""}`.trimEnd() : "";
    return `• ${line.material_name}: ${what} — ${line.status}${when ? ` (${when}${forWhat})` : forWhat}`;
  });
  return {
    title: `Materials to order on ${projectName}: ${counts.join(", ")}`,
    message: [...body, ...reorderBody, "", "Open Materials → What to order to raise the requests."].join("\n")
  };
}
