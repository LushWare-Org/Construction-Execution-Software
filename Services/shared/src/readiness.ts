import type { LinkType } from "./cpm.js";
import { blockersFor, gapEnds, type Blocker } from "./dependency-rules.js";

type DateLike = string | Date | null | undefined;
const isoDay = (value: DateLike) => value ? (value instanceof Date ? value.toISOString() : value).slice(0, 10) : null;
const isDone = (status: string) => status === "Completed" || status === "Complete";

export interface ReadinessLink {
  predecessor_id: string;
  successor_id: string;
  predecessor_title: string;
  predecessor_status: string;
  predecessor_started?: boolean;
  predecessor_actual_start?: DateLike;
  predecessor_actual_finish?: DateLike;
  link_type?: LinkType;
  lag_days?: number;
}
export interface ReadinessHold { activity_id: string | null; type?: string; description?: string; required_for?: string }

export type ReadinessState = "Cancelled" | "Done" | "On hold" | "In execution" | "Waiting for predecessor" | "Waiting for material" | "Waiting for approval" | "Ready to start";
export interface Readiness { readiness: ReadinessState; waiting_on: string[]; blockers: Blocker[]; ready_from: string | null }

export function activityReadiness(
  activities: ReadonlyArray<{ id: string; status: string }>,
  links: readonly ReadinessLink[],
  holds: readonly ReadinessHold[],
  options: { today: string; workDays?: readonly number[]; materials?: ReadonlyMap<string, readonly Blocker[]> }
): Map<string, Readiness> {
  const predecessorsOf = new Map<string, ReadinessLink[]>();
  for (const link of links) predecessorsOf.set(link.successor_id, [...(predecessorsOf.get(link.successor_id) ?? []), link]);
  const startHolds = new Map<string, ReadinessHold[]>();
  for (const hold of holds) {
    if (!hold.activity_id || (hold.required_for ?? "start") !== "start") continue;
    startHolds.set(hold.activity_id, [...(startHolds.get(hold.activity_id) ?? []), hold]);
  }
  return new Map(activities.map((activity): [string, Readiness] => {
    const settled: ReadinessState | null = activity.status === "Cancelled" ? "Cancelled"
      : isDone(activity.status) ? "Done"
      : activity.status === "On hold" ? "On hold"
      : activity.status === "In progress" ? "In execution"
      : null;
    if (settled) return [activity.id, { readiness: settled, waiting_on: [], blockers: [], ready_from: null }];
    const linkBlockers = blockersFor("start", (predecessorsOf.get(activity.id) ?? []).map((link) => ({
      type: link.link_type ?? "FS", title: link.predecessor_title, status: link.predecessor_status, started: Boolean(link.predecessor_started),
      lagDays: link.lag_days ?? 0, actualStart: isoDay(link.predecessor_actual_start), actualFinish: isoDay(link.predecessor_actual_finish)
    })), (startHolds.get(activity.id) ?? []).map((hold) => ({ type: hold.type ?? "Hold point", description: hold.description ?? "" })), { on: options.today, workDays: options.workDays });
    const blockers = [...linkBlockers.filter((blocker) => blocker.kind !== "approval"), ...(options.materials?.get(activity.id) ?? []), ...linkBlockers.filter((blocker) => blocker.kind === "approval")];
    const has = (kind: Blocker["kind"]) => blockers.some((blocker) => blocker.kind === kind);
    const readiness: ReadinessState = has("predecessor") || has("gap") ? "Waiting for predecessor" : has("material") ? "Waiting for material" : has("approval") ? "Waiting for approval" : "Ready to start";
    const timed = blockers.filter((blocker) => blocker.kind === "gap" || blocker.kind === "material");
    const datesOnly = timed.length > 0 && timed.every((blocker) => blocker.until) && !has("predecessor");
    const readyFrom = datesOnly ? timed.map((blocker) => blocker.until!).sort()[timed.length - 1] : null;
    return [activity.id, { readiness, waiting_on: blockers.map((blocker) => blocker.text), blockers, ready_from: readyFrom }];
  }));
}

export interface ClearedEvent { activity_id: string; on: DateLike; text: string }
export interface Unblocked { on: string; because: string }

export function recentlyUnblocked(
  readiness: ReadonlyMap<string, Pick<Readiness, "readiness">>,
  links: readonly ReadinessLink[],
  cleared: readonly ClearedEvent[],
  options: { since: string; today: string; workDays?: readonly number[] }
): Map<string, Unblocked> {
  const events = new Map<string, Unblocked[]>();
  const add = (id: string, on: string | null, because: string) => { if (on) events.set(id, [...(events.get(id) ?? []), { on, because }]); };
  for (const link of links) {
    const type = link.link_type ?? "FS";
    if ((type !== "FS" && type !== "SS") || link.predecessor_status === "Cancelled") continue;
    const actualStart = isoDay(link.predecessor_actual_start);
    const actualFinish = isoDay(link.predecessor_actual_finish);
    const gap = gapEnds({ type, title: link.predecessor_title, status: link.predecessor_status, started: Boolean(link.predecessor_started), lagDays: link.lag_days ?? 0, actualStart, actualFinish }, options.workDays);
    if (gap) add(link.successor_id, gap, `Waiting time after ${link.predecessor_title} ended`);
    else add(link.successor_id, type === "SS" ? actualStart : actualFinish, `${link.predecessor_title} ${type === "SS" ? "started" : "finished"}`);
  }
  for (const event of cleared) add(event.activity_id, isoDay(event.on), event.text);
  const result = new Map<string, Unblocked>();
  for (const [id, state] of readiness) {
    if (state.readiness !== "Ready to start") continue;
    const latest = (events.get(id) ?? []).filter((event) => event.on <= options.today).sort((a, b) => b.on.localeCompare(a.on))[0];
    if (latest && latest.on >= options.since) result.set(id, latest);
  }
  return result;
}

export interface SequenceItem { id: string; code: string; start: DateLike }
export interface SequenceInfo { sequence_no: string | null; sequence_rank: number; after: string[] }

export function sequenceOrder(items: readonly SequenceItem[], links: ReadonlyArray<{ predecessor_id: string; successor_id: string }>): Map<string, SequenceInfo> {
  const ids = new Set(items.map((item) => item.id));
  const internal = links.filter((link) => ids.has(link.predecessor_id) && ids.has(link.successor_id) && link.predecessor_id !== link.successor_id);
  const incoming = new Map(items.map((item) => [item.id, [] as string[]]));
  const outgoing = new Map(items.map((item) => [item.id, [] as string[]]));
  for (const link of internal) {
    incoming.get(link.successor_id)!.push(link.predecessor_id);
    outgoing.get(link.predecessor_id)!.push(link.successor_id);
  }
  const linked = items.filter((item) => incoming.get(item.id)!.length + outgoing.get(item.id)!.length > 0);
  const level = new Map<string, number>();
  const remaining = new Map(linked.map((item) => [item.id, incoming.get(item.id)!.length]));
  const queue = linked.filter((item) => remaining.get(item.id) === 0).map((item) => item.id);
  for (const id of queue) level.set(id, 1);
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const next of outgoing.get(id)!) {
      level.set(next, Math.max(level.get(next) ?? 1, level.get(id)! + 1));
      const left = remaining.get(next)! - 1;
      remaining.set(next, left);
      if (left === 0) queue.push(next);
    }
  }
  const byStart = (a: SequenceItem, b: SequenceItem) => (isoDay(a.start) ?? "").localeCompare(isoDay(b.start) ?? "") || a.code.localeCompare(b.code, undefined, { numeric: true });
  const sequenced = linked.filter((item) => remaining.get(item.id) === 0).sort((a, b) => level.get(a.id)! - level.get(b.id)! || byStart(a, b));
  const numbered = new Set(sequenced.map((item) => item.id));
  const unsequenced = items.filter((item) => !numbered.has(item.id)).sort(byStart);
  const numbers = new Map<string, string>();
  const levelSize = new Map<number, number>();
  for (const item of sequenced) levelSize.set(level.get(item.id)!, (levelSize.get(level.get(item.id)!) ?? 0) + 1);
  const seen = new Map<number, number>();
  for (const item of sequenced) {
    const step = level.get(item.id)!;
    const index = seen.get(step) ?? 0;
    seen.set(step, index + 1);
    numbers.set(item.id, levelSize.get(step)! === 1 ? `${step}` : index < 26 ? `${step}${String.fromCharCode(97 + index)}` : `${step}-${index + 1}`);
  }
  return new Map([...sequenced, ...unsequenced].map((item, rank): [string, SequenceInfo] => [item.id, {
    sequence_no: numbers.get(item.id) ?? null,
    sequence_rank: rank + 1,
    after: incoming.get(item.id)!.map((id) => numbers.get(id)).filter((value): value is string => Boolean(value)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  }]));
}
