export interface BaselineCurrent { id: string; start: string; finish: string; status: string }
export interface BaselineSaved { activityId: string; start: string; finish: string }
export interface BaselineLine { id: string; baselineStart: string | null; baselineFinish: string | null; startSlip: number | null; finishSlip: number | null }
export interface BaselineSummary {
  plannedFinish: string | null; forecastFinish: string | null; finishSlip: number | null;
  late: number; early: number; onPlan: number; added: number; removed: number;
}

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / DAY);
const latest = (dates: string[]) => dates.length ? dates.reduce((max, date) => date > max ? date : max) : null;

export function compareToBaseline(current: BaselineCurrent[], saved: BaselineSaved[]) {
  const byId = new Map(saved.map((row) => [row.activityId, row]));
  const live = current.filter((row) => row.status !== "Cancelled");
  const lines: BaselineLine[] = current.map((row) => {
    const base = byId.get(row.id);
    return base
      ? { id: row.id, baselineStart: base.start, baselineFinish: base.finish, startSlip: daysBetween(base.start, row.start), finishSlip: daysBetween(base.finish, row.finish) }
      : { id: row.id, baselineStart: null, baselineFinish: null, startSlip: null, finishSlip: null };
  });
  const compared = lines.filter((line) => line.finishSlip !== null && live.some((row) => row.id === line.id));
  const currentIds = new Set(live.map((row) => row.id));
  const plannedFinish = latest(saved.map((row) => row.finish));
  const forecastFinish = latest(live.map((row) => row.finish));
  const summary: BaselineSummary = {
    plannedFinish,
    forecastFinish,
    finishSlip: plannedFinish && forecastFinish ? daysBetween(plannedFinish, forecastFinish) : null,
    late: compared.filter((line) => line.finishSlip! > 0).length,
    early: compared.filter((line) => line.finishSlip! < 0).length,
    onPlan: compared.filter((line) => line.finishSlip === 0).length,
    added: live.filter((row) => !byId.has(row.id)).length,
    removed: saved.filter((row) => !currentIds.has(row.activityId)).length
  };
  return { lines, summary };
}
