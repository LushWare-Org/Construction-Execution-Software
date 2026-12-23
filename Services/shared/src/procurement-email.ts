import { STAGE_LABELS, type DigestItem, type ProcurementStage } from "./procurement-actions.js";

export interface RenderedEmail { subject: string; text: string; html: string }

const STAGE_TABS: Record<ProcurementStage | "data", string> = {
  raise: "Requirements", reorder: "Requirements", data: "Requirements",
  approve_request: "Requisitions", create_po: "Requisitions",
  approve_po: "Purchase orders", confirm_delivery: "Purchase orders", delivery_overdue: "Purchase orders"
};

const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const readable = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export const itemLink = (appUrl: string, item: Pick<DigestItem, "project_id" | "stage">) =>
  `${appUrl.replace(/\/+$/, "")}/materials-procurement?project=${item.project_id}&tab=${encodeURIComponent(STAGE_TABS[item.stage])}`;
export const actionsLink = (appUrl: string, projectId?: string) => `${appUrl.replace(/\/+$/, "")}/${projectId ? `?project=${projectId}` : ""}`;

export function whenText(item: Pick<DigestItem, "days_late" | "due_on" | "too_late">) {
  if (item.too_late) return "Too late to arrive in time — talk to the project manager today";
  if (item.days_late > 0) return `${plural(item.days_late, "day")} late (was due ${readable(item.due_on)})`;
  if (item.days_late === 0) return "Due today";
  return `Due ${readable(item.due_on)}`;
}

const label = (item: DigestItem) => item.stage === "data" ? "Check your data" : STAGE_LABELS[item.stage];
const order = (a: DigestItem, b: DigestItem) => b.days_late - a.days_late || a.due_on.localeCompare(b.due_on);

export function digestEmail(personName: string, items: readonly DigestItem[], appUrl: string): RenderedEmail {
  const mine = items.filter((item) => !item.escalated).sort(order);
  const escalated = items.filter((item) => item.escalated).sort(order);
  const late = items.filter((item) => item.days_late > 0 || item.too_late).length;
  const due = items.filter((item) => item.days_late === 0 && !item.too_late).length;
  const counts = [late ? `${late} late` : "", due ? `${due} due today` : "", escalated.length ? `${escalated.length} escalated to you` : ""].filter(Boolean);
  const subject = `Materials today: ${plural(items.length, "action")}${counts.length ? ` (${counts.join(", ")})` : ""}`;

  const textRows = (list: DigestItem[]) => list.map((item) => `• ${label(item)} — ${item.what}${item.document ? ` [${item.document}]` : ""} · ${item.project_name} · ${whenText(item)}${item.escalated && item.owner_name ? ` · owner ${item.owner_name}` : ""}\n  ${itemLink(appUrl, item)}`);
  const text = [
    `Hello ${personName},`, "",
    ...(mine.length ? ["For you:", ...textRows(mine), ""] : []),
    ...(escalated.length ? ["Escalated to you (the owner has not acted):", ...textRows(escalated), ""] : []),
    `Open My work today: ${actionsLink(appUrl)}`
  ].join("\n");

  const tone = (item: DigestItem) => item.too_late || item.days_late > 0 ? "#b91c1c" : item.days_late === 0 ? "#b45309" : "#475569";
  const htmlRows = (list: DigestItem[]) => list.map((item) => `<tr>
    <td style="padding:8px 10px;border-top:1px solid #e2e8f0;vertical-align:top"><strong>${escape(label(item))}</strong><br><span style="color:#334155">${escape(item.what)}</span>${item.document ? `<br><span style="color:#64748b">${escape(item.document)}</span>` : ""}${item.escalated && item.owner_name ? `<br><span style="color:#64748b">Owner: ${escape(item.owner_name)}</span>` : ""}</td>
    <td style="padding:8px 10px;border-top:1px solid #e2e8f0;vertical-align:top;color:#475569">${escape(item.project_name)}</td>
    <td style="padding:8px 10px;border-top:1px solid #e2e8f0;vertical-align:top;color:${tone(item)};font-weight:600">${escape(whenText(item))}</td>
    <td style="padding:8px 10px;border-top:1px solid #e2e8f0;vertical-align:top"><a href="${escape(itemLink(appUrl, item))}" style="color:#1d4ed8">Open</a></td>
  </tr>`).join("");
  const table = (title: string, list: DigestItem[]) => list.length ? `<h3 style="margin:20px 0 6px;font-size:15px;color:#173b63">${escape(title)}</h3>
    <table style="border-collapse:collapse;width:100%;font-size:14px"><thead><tr style="text-align:left;color:#64748b;font-size:12px"><th style="padding:4px 10px">What</th><th style="padding:4px 10px">Project</th><th style="padding:4px 10px">When</th><th></th></tr></thead><tbody>${htmlRows(list)}</tbody></table>` : "";
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:760px">
    <p>Hello ${escape(personName)},</p>
    <p>${escape(subject.replace("Materials today: ", "You have "))}.</p>
    ${table("For you", mine)}
    ${table("Escalated to you — the owner has not acted", escalated)}
    <p style="margin-top:20px"><a href="${escape(actionsLink(appUrl))}" style="display:inline-block;background:#173b63;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600">Open My work today</a></p>
    <p style="color:#64748b;font-size:12px">You get one email a day while something needs you. Press "Remind me later" in the app if you are already on it.</p>
  </div>`;
  return { subject, text, html };
}

export function escalationEmail(item: DigestItem, appUrl: string): RenderedEmail {
  const who = item.owner_name ? ` · owner ${item.owner_name}` : "";
  const subject = `${item.level === 2 ? "Director alert" : "Escalated"}: ${STAGE_LABELS[item.stage as ProcurementStage] ?? "Materials"} on ${item.project_name} — ${whenText(item)}`;
  const text = [`${label(item)} — ${item.what}${item.document ? ` [${item.document}]` : ""}${who}`, whenText(item), "", `Open: ${itemLink(appUrl, item)}`].join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:640px">
    <p style="color:#b91c1c;font-weight:700">${escape(whenText(item))}</p>
    <p><strong>${escape(label(item))}</strong><br>${escape(item.what)}${item.document ? `<br>${escape(item.document)}` : ""}${item.owner_name ? `<br>Owner: ${escape(item.owner_name)}` : ""}<br>Project: ${escape(item.project_name)}</p>
    <p><a href="${escape(itemLink(appUrl, item))}" style="display:inline-block;background:#b91c1c;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600">Open it</a></p>
  </div>`;
  return { subject, text, html };
}
