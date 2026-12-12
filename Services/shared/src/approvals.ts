export type DocumentCommand = "submit" | "approve" | "reject" | "reopen";
export type DocumentStatus = "Draft" | "Submitted" | "Approved" | "Rejected";

const documentTransitions: Record<DocumentCommand, { from: readonly string[]; to: DocumentStatus }> = {
  submit: { from: ["Draft", "Rejected"], to: "Submitted" },
  approve: { from: ["Submitted"], to: "Approved" },
  reject: { from: ["Submitted"], to: "Rejected" },
  reopen: { from: ["Approved"], to: "Draft" }
};

export function nextDocumentStatus(current: string, command: DocumentCommand): DocumentStatus | null {
  const transition = documentTransitions[command];
  return transition.from.includes(current) ? transition.to : null;
}

export function documentCommandPermission(module: string, command: DocumentCommand) {
  return `${module}.${command === "submit" ? "edit" : "approve"}` as const;
}

export type WorkOrderStatus = "ready" | "in_progress" | "blocked" | "completed";
export type WorkOrderCommand = "release" | "start" | "hold" | "complete" | "close" | "reopen";

const workOrderTransitions: Record<WorkOrderCommand, { from: readonly WorkOrderStatus[]; to: WorkOrderStatus }> = {
  release: { from: ["blocked"], to: "ready" },
  start: { from: ["ready", "blocked"], to: "in_progress" },
  hold: { from: ["ready", "in_progress"], to: "blocked" },
  complete: { from: ["in_progress"], to: "completed" },
  close: { from: ["in_progress"], to: "completed" },
  reopen: { from: ["completed"], to: "ready" }
};

export function nextWorkOrderStatus(current: WorkOrderStatus, command: WorkOrderCommand): WorkOrderStatus | null {
  const transition = workOrderTransitions[command];
  return transition.from.includes(current) ? transition.to : null;
}

export function workOrderCommandPermission(command: WorkOrderCommand) {
  return command === "reopen" || command === "close" ? "work_orders.approve" as const : "work_orders.edit" as const;
}
