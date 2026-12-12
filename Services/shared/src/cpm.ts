export interface CpmActivity {
  id: string;
  start: string;
  finish: string;
}

export interface CpmLink {
  predecessorId: string;
  successorId: string;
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

const DAY = 86_400_000;
const toDay = (value: string) => Math.round(Date.parse(`${value.slice(0, 10)}T00:00:00Z`) / DAY);
const toDate = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

export function calculateCriticalPath(activities: CpmActivity[], links: CpmLink[]): { activities: CpmResult[]; projectFinish: string | null } {
  if (activities.length === 0) return { activities: [], projectFinish: null };
  const ids = new Set(activities.map((activity) => activity.id));
  const validLinks = links.filter((link) => ids.has(link.predecessorId) && ids.has(link.successorId));
  const duration = new Map(activities.map((activity) => [activity.id, Math.max(1, toDay(activity.finish) - toDay(activity.start) + 1)]));
  const plannedStart = new Map(activities.map((activity) => [activity.id, toDay(activity.start)]));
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
    const start = Math.max(plannedStart.get(id)!, ...incoming.get(id)!.map((link) => earlyFinish.get(link.predecessorId)! + (link.lagDays ?? 0)));
    earlyStart.set(id, start);
    earlyFinish.set(id, start + duration.get(id)!);
  }

  const projectEnd = Math.max(...earlyFinish.values());
  const lateStart = new Map<string, number>();
  const lateFinish = new Map<string, number>();
  for (const id of [...order].reverse()) {
    const successors = outgoing.get(id)!;
    const finish = successors.length === 0 ? projectEnd : Math.min(...successors.map((link) => lateStart.get(link.successorId)! - (link.lagDays ?? 0)));
    lateFinish.set(id, finish);
    lateStart.set(id, finish - duration.get(id)!);
  }

  return {
    projectFinish: toDate(projectEnd - 1),
    activities: activities.map(({ id }) => {
      const totalFloat = lateStart.get(id)! - earlyStart.get(id)!;
      return {
        id,
        earlyStart: toDate(earlyStart.get(id)!),
        earlyFinish: toDate(earlyFinish.get(id)! - 1),
        lateStart: toDate(lateStart.get(id)!),
        lateFinish: toDate(lateFinish.get(id)! - 1),
        totalFloat,
        critical: totalFloat <= 0
      };
    })
  };
}
