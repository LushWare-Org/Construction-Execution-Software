export type LinkType = "FS" | "SS" | "FF" | "SF";

export interface CpmActivity {
  id: string;
  start: string;
  finish: string;
  durationDays?: number;
}

export interface CpmLink {
  predecessorId: string;
  successorId: string;
  type?: LinkType;
  lagDays?: number;
}

export interface CpmResult {
  id: string;
  earlyStart: string;
  earlyFinish: string;
  lateStart: string;
  lateFinish: string;
  totalFloat: number;
  critical: boolean;
}

export interface CpmOptions {
  workDays?: readonly number[];
}

const DAY = 86_400_000;
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const toDay = (value: string) => Math.round(Date.parse(`${value.slice(0, 10)}T00:00:00Z`) / DAY);
const toDate = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
const isoWeekday = (day: number) => ((((day + 3) % 7) + 7) % 7) + 1;

export function workCalendar(workDays: readonly number[]) {
  const working = new Set(workDays.filter((day) => day >= 1 && day <= 7));
  if (working.size === 0) for (const day of ALL_DAYS) working.add(day);
  const perWeek = working.size;
  const isWorking = (day: number) => working.has(isoWeekday(day));
  const indexOf = (day: number) => {
    const weeks = Math.floor(day / 7);
    let count = weeks * perWeek;
    for (let current = weeks * 7; current < day; current += 1) if (isWorking(current)) count += 1;
    return count;
  };
  const dayOf = (index: number) => {
    const weeks = Math.floor(index / perWeek);
    let day = weeks * 7;
    let count = weeks * perWeek;
    for (;;) {
      if (isWorking(day)) {
        if (count === index) return day;
        count += 1;
      }
      day += 1;
    }
  };
  return { indexOf, dayOf };
}

export function findLoop(ids: readonly string[], links: readonly Pick<CpmLink, "predecessorId" | "successorId">[]): string[] | null {
  const outgoing = new Map(ids.map((id) => [id, [] as string[]]));
  for (const link of links) if (outgoing.has(link.predecessorId) && outgoing.has(link.successorId)) outgoing.get(link.predecessorId)!.push(link.successorId);
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (id: string): string[] | null => {
    state.set(id, 1);
    stack.push(id);
    for (const next of outgoing.get(id)!) {
      if (state.get(next) === 1) return [...stack.slice(stack.indexOf(next)), next];
      if (!state.has(next)) { const loop = visit(next); if (loop) return loop; }
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };
  for (const id of ids) if (!state.has(id)) { const loop = visit(id); if (loop) return loop; }
  return null;
}

export function calculateCriticalPath(activities: CpmActivity[], links: CpmLink[], options: CpmOptions = {}): { activities: CpmResult[]; projectFinish: string | null } {
  if (activities.length === 0) return { activities: [], projectFinish: null };
  const calendar = workCalendar(options.workDays ?? ALL_DAYS);
  const ids = new Set(activities.map((activity) => activity.id));
  const validLinks = links.filter((link) => ids.has(link.predecessorId) && ids.has(link.successorId) && link.predecessorId !== link.successorId);
  const plannedStart = new Map(activities.map((activity) => [activity.id, calendar.indexOf(toDay(activity.start))]));
  const duration = new Map(activities.map((activity) => {
    if (activity.durationDays !== undefined && activity.durationDays !== null) return [activity.id, Math.max(0, activity.durationDays)];
    const start = calendar.indexOf(toDay(activity.start));
    const finish = calendar.indexOf(toDay(activity.finish) + 1);
    return [activity.id, Math.max(1, finish - start)];
  }));
  const incoming = new Map(activities.map((activity) => [activity.id, [] as CpmLink[]]));
  const outgoing = new Map(activities.map((activity) => [activity.id, [] as CpmLink[]]));
  for (const link of validLinks) {
    incoming.get(link.successorId)!.push(link);
    outgoing.get(link.predecessorId)!.push(link);
  }

  const remaining = new Map(activities.map((activity) => [activity.id, incoming.get(activity.id)!.length]));
  const order: string[] = [];
  const queue = activities.filter((activity) => remaining.get(activity.id) === 0).map((activity) => activity.id);
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const link of outgoing.get(id)!) {
      const left = remaining.get(link.successorId)! - 1;
      remaining.set(link.successorId, left);
      if (left === 0) queue.push(link.successorId);
    }
  }
  if (order.length !== activities.length) throw new Error("Schedule links form a loop");

  const earlyStart = new Map<string, number>();
  const earlyFinish = new Map<string, number>();
  for (const id of order) {
    const own = duration.get(id)!;
    let start = plannedStart.get(id)!;
    for (const link of incoming.get(id)!) {
      const lag = link.lagDays ?? 0;
      const predStart = earlyStart.get(link.predecessorId)!;
      const predFinish = earlyFinish.get(link.predecessorId)!;
      const required = link.type === "SS" ? predStart + lag
        : link.type === "FF" ? predFinish + lag - own
        : link.type === "SF" ? predStart + lag - own
        : predFinish + lag;
      start = Math.max(start, required);
    }
    earlyStart.set(id, start);
    earlyFinish.set(id, start + own);
  }

  const projectEnd = Math.max(...earlyFinish.values());
  const lateStart = new Map<string, number>();
  const lateFinish = new Map<string, number>();
  for (const id of [...order].reverse()) {
    const own = duration.get(id)!;
    let finish = projectEnd;
    for (const link of outgoing.get(id)!) {
      const lag = link.lagDays ?? 0;
      const succStart = lateStart.get(link.successorId)!;
      const succFinish = lateFinish.get(link.successorId)!;
      const allowed = link.type === "SS" ? succStart - lag + own
        : link.type === "FF" ? succFinish - lag
        : link.type === "SF" ? succFinish - lag + own
        : succStart - lag;
      finish = Math.min(finish, allowed);
    }
    lateFinish.set(id, finish);
    lateStart.set(id, finish - own);
  }

  const startDate = (index: number) => toDate(calendar.dayOf(index));
  const finishDate = (start: number, finish: number) => toDate(calendar.dayOf(finish > start ? finish - 1 : start));
  const lastActivity = order.reduce((latest, id) => earlyFinish.get(id)! >= earlyFinish.get(latest)! ? id : latest, order[0]);
  return {
    projectFinish: finishDate(earlyStart.get(lastActivity)!, projectEnd),
    activities: activities.map(({ id }) => {
      const totalFloat = lateStart.get(id)! - earlyStart.get(id)!;
      return {
        id,
        earlyStart: startDate(earlyStart.get(id)!),
        earlyFinish: finishDate(earlyStart.get(id)!, earlyFinish.get(id)!),
        lateStart: startDate(lateStart.get(id)!),
        lateFinish: finishDate(lateStart.get(id)!, lateFinish.get(id)!),
        totalFloat,
        critical: totalFloat <= 0
      };
    })
  };
}
