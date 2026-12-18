import { DEFAULT_WORK_DAYS } from "./calendar.js";
import { workCalendar, type LinkType } from "./cpm.js";

export interface MoveActivity { id: string; start: string; finish: string; durationDays: number; status: string; started: boolean }
export interface MoveLink { predecessorId: string; successorId: string; type: LinkType; lagDays: number }
export interface MoveRequest { id: string; start: string; durationDays: number }
export interface MoveChange { id: string; fromStart: string; fromFinish: string; toStart: string; toFinish: string; durationDays: number; pushed: boolean }
export interface MovePlan {
  changes: MoveChange[];
  held: Array<{ id: string; neededStart: string }>;
  tooEarly: Array<{ predecessorId: string; type: LinkType }>;
  finishBefore: string | null;
  finishAfter: string | null;
}

const DAY = 86_400_000;
const toDay = (value: string) => Math.round(Date.parse(`${value.slice(0, 10)}T00:00:00Z`) / DAY);
const toDate = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
const latest = (dates: string[]) => dates.length ? dates.reduce((max, date) => date > max ? date : max) : null;

export function isFixed(activity: Pick<MoveActivity, "status" | "started">) {
  return activity.status === "Completed" || activity.started;
}

export function planMove(activities: MoveActivity[], links: MoveLink[], move: MoveRequest, workDays: readonly number[] = DEFAULT_WORK_DAYS): MovePlan {
  const live = activities.filter((activity) => activity.status !== "Cancelled");
  const byId = new Map(live.map((activity) => [activity.id, activity]));
  const target = byId.get(move.id);
  if (!target) throw new Error("Activity not found");
  const calendar = workCalendar(workDays);
  const index = (date: string) => calendar.indexOf(toDay(date));
  const startOf = (value: number) => toDate(calendar.dayOf(value));
  const finishOf = (value: number, duration: number) => toDate(calendar.dayOf(duration > 0 ? value + duration - 1 : value));
  const valid = links.filter((link) => byId.has(link.predecessorId) && byId.has(link.successorId) && link.predecessorId !== link.successorId);

  const outgoing = new Map(live.map((activity) => [activity.id, [] as MoveLink[]]));
  const incoming = new Map(live.map((activity) => [activity.id, [] as MoveLink[]]));
  for (const link of valid) { outgoing.get(link.predecessorId)!.push(link); incoming.get(link.successorId)!.push(link); }

  const downstream = new Set([move.id]);
  const queue = [move.id];
  while (queue.length) for (const link of outgoing.get(queue.shift()!)!) if (!downstream.has(link.successorId)) { downstream.add(link.successorId); queue.push(link.successorId); }

  const remaining = new Map(live.map((activity) => [activity.id, incoming.get(activity.id)!.length]));
  const order: string[] = [];
  const ready = live.filter((activity) => remaining.get(activity.id) === 0).map((activity) => activity.id);
  while (ready.length) {
    const id = ready.shift()!;
    order.push(id);
    for (const link of outgoing.get(id)!) {
      const left = remaining.get(link.successorId)! - 1;
      remaining.set(link.successorId, left);
      if (left === 0) ready.push(link.successorId);
    }
  }
  if (order.length !== live.length) throw new Error("Schedule links form a loop");

  const duration = new Map(live.map((activity) => [activity.id, activity.id === move.id ? Math.max(0, move.durationDays) : Math.max(0, activity.durationDays)]));
  const start = new Map<string, number>();
  const pushed = new Set<string>();
  const plan: MovePlan = { changes: [], held: [], tooEarly: [], finishBefore: latest(live.map((activity) => activity.finish)), finishAfter: null };
  for (const id of order) {
    const activity = byId.get(id)!;
    const own = duration.get(id)!;
    const current = id === move.id ? index(move.start) : index(activity.start);
    let required = Number.NEGATIVE_INFINITY;
    const needs = (link: MoveLink) => {
      const predStart = start.get(link.predecessorId)!;
      const predFinish = predStart + duration.get(link.predecessorId)!;
      return link.type === "SS" ? predStart + link.lagDays
        : link.type === "FF" ? predFinish + link.lagDays - own
        : link.type === "SF" ? predStart + link.lagDays - own
        : predFinish + link.lagDays;
    };
    for (const link of incoming.get(id)!) {
      const need = needs(link);
      if (id === move.id && current < need) plan.tooEarly.push({ predecessorId: link.predecessorId, type: link.type });
      required = Math.max(required, need);
    }
    if (id === move.id || !downstream.has(id)) { start.set(id, current); continue; }
    if (isFixed(activity)) {
      if (required > current) plan.held.push({ id, neededStart: startOf(required) });
      start.set(id, current);
      continue;
    }
    start.set(id, Math.max(current, required));
    if (required > current) pushed.add(id);
  }

  const finishes: string[] = [];
  for (const activity of live) {
    const own = duration.get(activity.id)!;
    const moved = activity.id === move.id || pushed.has(activity.id);
    const toStart = moved ? startOf(start.get(activity.id)!) : activity.start;
    const toFinish = moved ? finishOf(start.get(activity.id)!, own) : activity.finish;
    finishes.push(toFinish);
    if (moved && (toStart !== activity.start || toFinish !== activity.finish || own !== activity.durationDays)) {
      plan.changes.push({ id: activity.id, fromStart: activity.start, fromFinish: activity.finish, toStart, toFinish, durationDays: own, pushed: activity.id !== move.id });
    }
  }
  plan.changes.sort((a, b) => Number(a.pushed) - Number(b.pushed) || a.toStart.localeCompare(b.toStart));
  plan.finishAfter = latest(finishes);
  return plan;
}
