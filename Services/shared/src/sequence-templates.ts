import { DEFAULT_WORK_DAYS, finishFromDuration, nextWorkingDay } from "./calendar.js";
import { findLoop } from "./cpm.js";
import { shiftWorkingDays } from "./dependency-rules.js";

export type TemplateLinkType = "FS" | "SS";
export interface SequenceStep { title: string; duration_days: number; link_type: TemplateLinkType; lag_days: number; hold?: string | null }
export interface PackageActivity { id: string; title: string; start: string; finish: string; status: string }
export interface ExistingLink { predecessor_id: string; successor_id: string }

export interface SequencePlanStep { index: number; title: string; duration_days: number; existing_id: string | null; start: string; finish: string; hold: string | null }
export interface SequencePlanLink { from: number; to: number; link_type: TemplateLinkType; lag_days: number; status: "new" | "exists" | "loop" }
export interface SequencePlan { steps: SequencePlanStep[]; links: SequencePlanLink[]; create: number; reuse: number; new_links: number }

const nameKey = (title: string) => title.trim().toLowerCase().replace(/\s+/g, " ");
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function planSequence(steps: readonly SequenceStep[], activities: readonly PackageActivity[], links: readonly ExistingLink[], options: { start: string; workDays?: readonly number[] }): SequencePlan {
  const workDays = options.workDays ?? DEFAULT_WORK_DAYS;
  const unused = new Map<string, PackageActivity[]>();
  for (const activity of activities) {
    if (activity.status === "Cancelled") continue;
    const list = unused.get(nameKey(activity.title)) ?? [];
    list.push(activity);
    unused.set(nameKey(activity.title), list);
  }
  const planned: SequencePlanStep[] = [];
  steps.forEach((step, index) => {
    const match = unused.get(nameKey(step.title))?.shift();
    if (match) {
      planned.push({ index, title: match.title, duration_days: step.duration_days, existing_id: match.id, start: match.start, finish: match.finish, hold: step.hold?.trim() || null });
      return;
    }
    const previous = planned[index - 1];
    const lag = Math.max(0, step.lag_days);
    const start = !previous ? nextWorkingDay(options.start, workDays)
      : step.link_type === "SS" ? shiftWorkingDays(previous.start, lag, workDays) : shiftWorkingDays(addDays(previous.finish, 1), lag, workDays);
    planned.push({ index, title: step.title.trim(), duration_days: step.duration_days, existing_id: null, start, finish: finishFromDuration(start, step.duration_days, workDays), hold: step.hold?.trim() || null });
  });

  const idOf = (step: SequencePlanStep) => step.existing_id ?? `new:${step.index}`;
  const graph = links.map((link) => ({ predecessorId: link.predecessor_id, successorId: link.successor_id }));
  const ids = new Set([...graph.flatMap((link) => [link.predecessorId, link.successorId]), ...planned.map(idOf)]);
  const planLinks: SequencePlanLink[] = [];
  for (const step of planned.slice(1)) {
    const before = planned[step.index - 1];
    const from = idOf(before);
    const to = idOf(step);
    const template = steps[step.index];
    const base = { from: before.index, to: step.index, link_type: template.link_type, lag_days: Math.max(0, template.lag_days) };
    if (graph.some((link) => (link.predecessorId === from && link.successorId === to) || (link.predecessorId === to && link.successorId === from))) {
      planLinks.push({ ...base, status: "exists" });
      continue;
    }
    const next = { predecessorId: from, successorId: to };
    if (findLoop([...ids], [...graph, next])) { planLinks.push({ ...base, status: "loop" }); continue; }
    graph.push(next);
    planLinks.push({ ...base, status: "new" });
  }
  return {
    steps: planned,
    links: planLinks,
    create: planned.filter((step) => !step.existing_id).length,
    reuse: planned.filter((step) => step.existing_id).length,
    new_links: planLinks.filter((link) => link.status === "new").length
  };
}
