import type { LinkType } from "./cpm.js";

export interface PredecessorState {
  type: LinkType;
  title: string;
  status: string;
  started: boolean;
}

export interface OpenHoldPoint {
  type: string;
  description: string;
}

const finished = (status: string) => status === "Completed" || status === "Complete" || status === "Cancelled";
const started = (predecessor: PredecessorState) => predecessor.started || finished(predecessor.status) || predecessor.status === "In progress";

export const LINK_TYPE_LABELS: Record<LinkType, string> = {
  FS: "Finish to start",
  SS: "Start to start",
  FF: "Finish to finish",
  SF: "Start to finish"
};

export function startBlockers(predecessors: readonly PredecessorState[], holds: readonly OpenHoldPoint[]) {
  const blockers: string[] = [];
  for (const predecessor of predecessors) {
    if (predecessor.type === "FS" && !finished(predecessor.status)) blockers.push(`${predecessor.title} must finish first (FS)`);
    if (predecessor.type === "SS" && !started(predecessor)) blockers.push(`${predecessor.title} must start first (SS)`);
  }
  for (const hold of holds) blockers.push(`${hold.type} not cleared: ${hold.description}`);
  return blockers;
}

export function finishBlockers(predecessors: readonly PredecessorState[], holds: readonly OpenHoldPoint[] = []) {
  const blockers: string[] = [];
  for (const predecessor of predecessors) {
    if (predecessor.type === "FF" && !finished(predecessor.status)) blockers.push(`${predecessor.title} must finish first (FF)`);
    if (predecessor.type === "SF" && !started(predecessor)) blockers.push(`${predecessor.title} must start first (SF)`);
  }
  for (const hold of holds) blockers.push(`${hold.type} not cleared: ${hold.description}`);
  return blockers;
}
