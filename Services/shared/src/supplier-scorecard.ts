export interface SupplierStats { deliveries: number; on_time: number; received_qty: number; refused_qty: number; accepted_qty: number; returned_qty: number; invoices: number; invoice_problems: number }
export type SupplierGrade = "Good" | "Fair" | "Poor" | "New";

const pct = (part: number, whole: number) => whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

export function scoreSupplier(stats: SupplierStats) {
  const onTimePct = pct(stats.on_time, stats.deliveries);
  const refusedPct = pct(stats.refused_qty, stats.received_qty);
  const returnedPct = pct(stats.returned_qty, stats.accepted_qty);
  const invoiceProblemPct = pct(stats.invoice_problems, stats.invoices);
  if (stats.deliveries === 0) return { on_time_pct: null, refused_pct: null, returned_pct: null, invoice_problem_pct: stats.invoices ? invoiceProblemPct : null, score: null, grade: "New" as SupplierGrade };
  const quality = Math.max(100 - (refusedPct + returnedPct) * 5, 0);
  const billing = stats.invoices ? 100 - invoiceProblemPct : 100;
  const score = Math.round(onTimePct * 0.5 + quality * 0.3 + billing * 0.2);
  const grade: SupplierGrade = score >= 85 ? "Good" : score >= 65 ? "Fair" : "Poor";
  return { on_time_pct: onTimePct, refused_pct: refusedPct, returned_pct: returnedPct, invoice_problem_pct: stats.invoices ? invoiceProblemPct : null, score, grade };
}
