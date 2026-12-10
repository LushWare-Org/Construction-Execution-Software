// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type WorkspaceModuleRecord } from "../../lib/api";
import { DatabaseModule } from "./DatabaseModule";
import type { ModulePageProps } from "./modules/types";

vi.mock("../../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      listModuleRecords: vi.fn().mockResolvedValue([]),
      createModuleRecord: vi.fn()
    }
  };
});

const props: ModulePageProps = {
  projectLabel: "North Works",
  selectedProjectId: "11111111-1111-4111-8111-111111111111",
  projects: [],
  orders: [],
  search: "",
  onSearch: () => undefined,
  statusFilter: "All statuses",
  onStatusFilter: () => undefined,
  onStatus: () => undefined,
  onCreateProject: () => undefined,
  onCreateOrder: () => undefined
};

afterEach(cleanup);

describe("DatabaseModule", () => {
  it("loads records for the selected project and module", async () => {
    render(<DatabaseModule {...props} module="workforce" title="Workforce" description="Crew records" />);

    await waitFor(() => expect(screen.getByText("No records have been added to this module yet.")).toBeInTheDocument());
    expect(api.listModuleRecords).toHaveBeenCalledWith(props.selectedProjectId, "workforce");
  });

  it("creates a database record from the module form", async () => {
    const created: WorkspaceModuleRecord = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      project_id: props.selectedProjectId,
      module: "workforce",
      title: "Concrete crew",
      subtitle: "Zone B",
      status: "active",
      details: { headcount: 12 },
      created_by: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      updated_by: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      created_at: "2026-12-10T10:00:00Z",
      updated_at: "2026-12-10T10:00:00Z"
    };
    vi.mocked(api.createModuleRecord).mockResolvedValue(created);

    render(<DatabaseModule {...props} module="workforce" title="Workforce" description="Crew records" />);
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Concrete crew" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Zone B" } });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "active" } });
    fireEvent.change(screen.getByLabelText("Details JSON"), { target: { value: '{"headcount":12}' } });
    fireEvent.click(screen.getByRole("button", { name: "Save record" }));

    await waitFor(() => expect(screen.getAllByText("Concrete crew")).toHaveLength(2));
    expect(api.createModuleRecord).toHaveBeenCalledWith(props.selectedProjectId, "workforce", {
      title: "Concrete crew",
      subtitle: "Zone B",
      status: "active",
      details: { headcount: 12 }
    });
  });
});
