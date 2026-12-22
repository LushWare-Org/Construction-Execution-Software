export interface ChangeableLine { id: string; material: string; unit: string | null; qty: number; rate: number; agreed_rate: number | null; kept: number; cancelled: number; returned_for_credit: number }
export interface LineChange { id: string; qty: number; rate: number }
export interface LineDiff { id: string; material: string; qty_before: number; qty_after: number; rate_before: number; rate_after: number }

const EPSILON = 0.0005;
const show = (value: number, unit: string | null) => `${+value.toFixed(3)}${unit ? ` ${unit}` : ""}`;
const floor = (line: ChangeableLine) => line.kept + line.returned_for_credit + line.cancelled;

export function planPoChange(lines: readonly ChangeableLine[], changes: readonly LineChange[], dateChanged = false) {
  const byId = new Map(lines.map((line) => [line.id, line]));
  const problems: string[] = [];
  const diffs: LineDiff[] = [];
  for (const change of changes) {
    const line = byId.get(change.id);
    if (!line) { problems.push("A line is not on this purchase order"); continue; }
    if (change.qty + EPSILON < floor(line)) problems.push(`${line.material}: ${show(floor(line), line.unit)} is already delivered or closed, so the order cannot be less than that`);
    if (Math.abs(change.qty - line.qty) > EPSILON || Math.abs(change.rate - line.rate) > EPSILON / 10) {
      diffs.push({ id: line.id, material: line.material, qty_before: line.qty, qty_after: change.qty, rate_before: line.rate, rate_after: change.rate });
    }
  }
  if (diffs.length === 0 && !dateChanged && problems.length === 0) problems.push("Nothing was changed");
  const valueUp = diffs.some((diff) => diff.qty_after - diff.qty_before > EPSILON || diff.rate_after - diff.rate_before > EPSILON / 10);
  const priceRises = diffs.filter((diff) => {
    const agreed = byId.get(diff.id)?.agreed_rate;
    return agreed !== null && agreed !== undefined && diff.rate_after - agreed > EPSILON / 10 && diff.rate_after > diff.rate_before;
  }).map((diff) => diff.material);
  return { problems, diffs, needs_approval: valueUp, price_rises: priceRises };
}

export function planPoCancel(lines: readonly ChangeableLine[]) {
  const cancels = lines.map((line) => ({ id: line.id, material: line.material, cancel: Math.max(line.qty - floor(line), 0) })).filter((line) => line.cancel > EPSILON);
  const anyKept = lines.some((line) => line.kept > EPSILON);
  return { cancels, status: anyKept ? "Delivered" as const : "Cancelled" as const, problems: cancels.length === 0 ? ["Everything on this order is already delivered or closed"] : [] };
}
