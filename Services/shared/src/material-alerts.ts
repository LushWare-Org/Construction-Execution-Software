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

export function materialAlertMessage(projectName: string, lines: readonly AlertLine[]) {
  const counts = (["Too late", "Order now", "Delivery late", "Order soon"] as MaterialAlert[])
    .map((status) => [status, lines.filter((line) => line.status === status).length] as const)
    .filter(([, count]) => count > 0)
    .map(([status, count]) => `${count} ${status.toLowerCase()}`);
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
    message: [...body, "", "Open Materials & Procurement → Requirements to raise the requests."].join("\n")
  };
}
