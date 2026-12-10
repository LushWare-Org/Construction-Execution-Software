// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard } from "./Dashboard";
import type { WorkOrder } from "./modules/types";

const orders: WorkOrder[] = [
  { code: "WO-001", activity: "Excavate", location: "Zone A", crew: "Crew 1", planned: "100 m", actual: "80 m", status: "Complete", updatedAt: "2026-12-10T10:00:00Z" },
  { code: "WO-002", activity: "Pour concrete", location: "Zone B", crew: "Crew 2", planned: "50 m3", actual: "20 m3", status: "In progress", updatedAt: "2026-12-10T09:00:00Z" },
  { code: "WO-003", activity: "Install pipe", location: "Zone C", crew: "Crew 3", planned: "75 m", actual: "0 m", status: "Blocked", updatedAt: "2026-12-10T08:00:00Z" },
  { code: "WO-004", activity: "Survey", location: "Zone D", crew: "Crew 4", planned: "1 site", actual: "0 site", status: "Ready", updatedAt: "2026-12-10T07:00:00Z" }
];

afterEach(cleanup);

describe("Dashboard", () => {
  it("derives operational totals and completion from project work orders", () => {
    render(<Dashboard projectLabel="North Works" orders={orders} onStatus={vi.fn()} onNavigate={vi.fn()} onCreateOrder={vi.fn()} onSearch={vi.fn()} search="" onRefresh={vi.fn()} />);

    const workOrdersCard = screen.getByText("Work orders").closest("article");
    expect(workOrdersCard).not.toBeNull();
    expect(within(workOrdersCard!).getByText("4")).toBeInTheDocument();
    expect(screen.getByText("25%")).toBeInTheDocument();
    expect(screen.getByText("1 of 4 complete")).toBeInTheDocument();
  });

  it("renders a real empty state when there are no work orders", () => {
    render(<Dashboard projectLabel="New Project" orders={[]} onStatus={vi.fn()} onNavigate={vi.fn()} onCreateOrder={vi.fn()} onSearch={vi.fn()} search="" onRefresh={vi.fn()} />);

    expect(screen.getByText("0%")).toBeInTheDocument();
    expect(screen.getByText("No work-order activity yet.")).toBeInTheDocument();
  });
});
