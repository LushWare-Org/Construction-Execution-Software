import { describe, expect, it } from "vitest";
import { documentCommandPermission, nextDocumentStatus, nextWorkOrderStatus, workOrderCommandPermission } from "./approvals.js";

describe("document approvals", () => {
  it("follows draft, submit, approve and reopen", () => {
    expect(nextDocumentStatus("Draft", "submit")).toBe("Submitted");
    expect(nextDocumentStatus("Submitted", "approve")).toBe("Approved");
    expect(nextDocumentStatus("Approved", "reopen")).toBe("Draft");
  });

  it("lets a rejected document be resubmitted", () => {
    expect(nextDocumentStatus("Submitted", "reject")).toBe("Rejected");
    expect(nextDocumentStatus("Rejected", "submit")).toBe("Submitted");
  });

  it("refuses out-of-order commands", () => {
    expect(nextDocumentStatus("Draft", "approve")).toBeNull();
    expect(nextDocumentStatus("Approved", "submit")).toBeNull();
    expect(nextDocumentStatus("Draft", "reject")).toBeNull();
    expect(nextDocumentStatus("Submitted", "reopen")).toBeNull();
  });

  it("needs edit to submit and approve for everything else", () => {
    expect(documentCommandPermission("daily_logs", "submit")).toBe("daily_logs.edit");
    expect(documentCommandPermission("daily_logs", "approve")).toBe("daily_logs.approve");
    expect(documentCommandPermission("timesheets", "reopen")).toBe("timesheets.approve");
  });
});

describe("work order commands", () => {
  it("moves through start, hold, release and complete", () => {
    expect(nextWorkOrderStatus("ready", "start")).toBe("in_progress");
    expect(nextWorkOrderStatus("in_progress", "hold")).toBe("blocked");
    expect(nextWorkOrderStatus("blocked", "release")).toBe("ready");
    expect(nextWorkOrderStatus("in_progress", "complete")).toBe("completed");
  });

  it("only reopens completed work and needs approval to do it", () => {
    expect(nextWorkOrderStatus("completed", "reopen")).toBe("ready");
    expect(nextWorkOrderStatus("ready", "reopen")).toBeNull();
    expect(nextWorkOrderStatus("ready", "complete")).toBeNull();
    expect(workOrderCommandPermission("reopen")).toBe("work_orders.approve");
    expect(workOrderCommandPermission("start")).toBe("work_orders.edit");
  });
});
