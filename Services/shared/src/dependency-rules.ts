import type { LinkType } from "./cpm.js";
import { DEFAULT_WORK_DAYS, nextWorkingDay } from "./calendar.js";

export interface PredecessorState {
  type: LinkType;
  title: string;
  status: string;
  started: boolean;
  lagDays?: number;
  actualStart?: string | null;
  actualFinish?: string | null;
}

export interface OpenHoldPoint {
  type: string;
  description: string;
}

export type BlockerKind = "predecessor" | "gap" | "material" | "approval";
export interface Blocker { kind: BlockerKind; text: string; until?: string }
export interface BlockerOptions { on?: string; workDays?: readonly number[] }

const finished = (status: string) => status === "Completed" || status === "Complete" || status === "Cancelled";
const started = (predecessor: PredecessorState) => predecessor.started || finished(predecessor.status) || predecessor.status === "In progress";
const addDays = (date: string, days: number) => new Date(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const LINK_TYPE_LABELS: Record<LinkType, string> = {
  FS: "Finish to start",
  SS: "Start to start",
  FF: "Finish to finish",
  SF: "Start to finish"
};

export function shiftWorkingDays(date: string, count: number, workDays: readonly number[] = DEFAULT_WORK_DAYS) {
  let current = nextWorkingDay(date, workDays);
  for (let moved = 0; moved < count; moved += 1) current = nextWorkingDay(addDays(current, 1), workDays);
  return current;
}

export function gapEnds(predecessor: PredecessorState, workDays: readonly number[] = DEFAULT_WORK_DAYS): string | null {
  const lag = predecessor.lagDays ?? 0;
  if (lag <= 0 || predecessor.status === "Cancelled") return null;
  const base = predecessor.type === "FS" ? (predecessor.actualFinish ? addDays(predecessor.actualFinish, 1) : null)
    : predecessor.type === "FF" ? predecessor.actualFinish ?? null
    : predecessor.actualStart ?? null;
  return base ? shiftWorkingDays(base, lag, workDays) : null;
}

export function blockersFor(stage: "start" | "finish", predecessors: readonly PredecessorState[], holds: readonly OpenHoldPoint[], options: BlockerOptions = {}): Blocker[] {
  const blockers: Blocker[] = [];
  const [afterFinish, afterStart]: LinkType[] = stage === "start" ? ["FS", "SS"] : ["FF", "SF"];
  for (const predecessor of predecessors) {
    if (predecessor.type === afterFinish && !finished(predecessor.status)) blockers.push({ kind: "predecessor", text: `${predecessor.title} must finish first (${afterFinish})` });
    else if (predecessor.type === afterStart && !started(predecessor)) blockers.push({ kind: "predecessor", text: `${predecessor.title} must start first (${afterStart})` });
    else if ((predecessor.type === afterFinish || predecessor.type === afterStart) && options.on) {
      const until = gapEnds(predecessor, options.workDays);
      if (until && options.on < until) blockers.push({ kind: "gap", until, text: `${predecessor.title} + ${predecessor.lagDays} working day gap: not before ${until}` });
    }
  }
  for (const hold of holds) blockers.push({ kind: "approval", text: `${hold.type} not cleared: ${hold.description}` });
  return blockers;
}

export function startBlockers(predecessors: readonly PredecessorState[], holds: readonly OpenHoldPoint[], options: BlockerOptions = {}) {
  return blockersFor("start", predecessors, holds, options).map((blocker) => blocker.text);
}

export function finishBlockers(predecessors: readonly PredecessorState[], holds: readonly OpenHoldPoint[] = [], options: BlockerOptions = {}) {
  return blockersFor("finish", predecessors, holds, options).map((blocker) => blocker.text);
}
