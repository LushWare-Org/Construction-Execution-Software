export type ProgressMethod = "duration" | "budget" | "manual";
export type ProgressBasis = ProgressMethod;

export interface ProgressNode {
  id: string;
  parentId: string | null;
  storedStatus: string;
  budget?: number | null;
  manualWeight?: number | null;
  openHoldPoints?: number;
}

export interface ProgressActivity {
  id: string;
  nodeId: string;
  percent: number;
  durationDays: number | null;
  status: string;
  started: boolean;
}

export interface ProgressContributor {
  kind: "package" | "activity";
  id: string;
  progress: number;
  weight: number;
  share: number;
}

export interface NodeProgress {
  progress: number | null;
  status: string;
  basis: ProgressBasis;
  activities: number;
  open: number;
  completed: number;
  contributors: ProgressContributor[];
}

const MANUAL_STATUSES = new Set(["On hold", "Cancelled"]);
const done = (status: string) => status === "Completed" || status === "Complete";

interface Subtree {
  duration: number;
  budget: number;
  holds: number;
  started: boolean;
  allDone: boolean;
}

export function rollupWbsProgress(nodes: readonly ProgressNode[], activities: readonly ProgressActivity[], method: ProgressMethod = "duration") {
  const children = new Map<string | null, ProgressNode[]>();
  const ids = new Set(nodes.map((node) => node.id));
  for (const node of nodes) {
    const parent = node.parentId && ids.has(node.parentId) ? node.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), node]);
  }
  const direct = new Map<string, ProgressActivity[]>();
  for (const activity of activities) {
    if (activity.status === "Cancelled" || !ids.has(activity.nodeId)) continue;
    direct.set(activity.nodeId, [...(direct.get(activity.nodeId) ?? []), activity]);
  }

  const results = new Map<string, NodeProgress>();

  const visit = (node: ProgressNode): Subtree => {
    const own = direct.get(node.id) ?? [];
    const kids = (children.get(node.id) ?? []).map((child) => ({ child, tree: visit(child) }));
    const measured = kids.filter(({ child }) => results.get(child.id)!.progress !== null);

    const methodWeight = (child: ProgressNode, tree: Subtree) =>
      method === "budget" ? tree.budget : method === "manual" ? Number(child.manualWeight ?? 0) : tree.duration;
    const useMethod = method !== "duration" && own.length === 0 && measured.length > 0 && measured.every(({ child, tree }) => methodWeight(child, tree) > 0);
    const items = [
      ...measured.map(({ child, tree }) => ({
        kind: "package" as const, id: child.id, progress: results.get(child.id)!.progress!, weight: useMethod ? methodWeight(child, tree) : tree.duration
      })),
      ...own.map((activity) => ({ kind: "activity" as const, id: activity.id, progress: clamp(activity.percent), weight: Math.max(1, activity.durationDays ?? 1) }))
    ];
    const total = items.reduce((sum, item) => sum + item.weight, 0);
    const progress = items.length && total > 0 ? items.reduce((sum, item) => sum + item.progress * item.weight, 0) / total : null;

    const activityCount = own.length + kids.reduce((sum, { child }) => sum + results.get(child.id)!.activities, 0);
    const completed = own.filter((activity) => done(activity.status)).length + kids.reduce((sum, { child }) => sum + results.get(child.id)!.completed, 0);
    const tree: Subtree = {
      duration: own.reduce((sum, activity) => sum + Math.max(1, activity.durationDays ?? 1), 0) + kids.reduce((sum, { tree: kid }) => sum + kid.duration, 0),
      budget: Number(node.budget ?? 0) + kids.reduce((sum, { tree: kid }) => sum + kid.budget, 0),
      holds: Number(node.openHoldPoints ?? 0) + kids.reduce((sum, { tree: kid }) => sum + kid.holds, 0),
      started: own.some((activity) => activity.started || activity.percent > 0 || activity.status === "In progress" || done(activity.status)) || kids.some(({ tree: kid }) => kid.started),
      allDone: activityCount > 0 && completed === activityCount
    };

    const status = MANUAL_STATUSES.has(node.storedStatus) ? node.storedStatus
      : activityCount === 0 ? (node.storedStatus === "Complete" ? "Completed" : node.storedStatus)
      : tree.allDone && tree.holds === 0 ? "Completed"
      : tree.started || (progress ?? 0) > 0 ? "In progress"
      : "Not started";

    results.set(node.id, {
      progress: progress === null ? null : Math.round(progress * 10) / 10,
      status,
      basis: useMethod ? method : "duration",
      activities: activityCount,
      open: activityCount - completed,
      completed,
      contributors: items.map((item) => ({ ...item, progress: Math.round(item.progress * 10) / 10, share: total > 0 ? Math.round((item.weight / total) * 1000) / 10 : 0 }))
    });
    return tree;
  };

  for (const root of children.get(null) ?? []) visit(root);
  return results;
}

function clamp(value: number) {
  return Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
}
