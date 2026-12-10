// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../lib/api";
import { WorkspaceRoute } from "./routes";
import type { ModulePageProps } from "./types";

vi.mock("../../../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/api")>();
  return { ...actual, api: { ...actual.api, listModuleRecords: vi.fn().mockResolvedValue([]) } };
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

describe("workspace module routes", () => {
  it("renders restored modules with database-backed empty states", async () => {
    render(<WorkspaceRoute module="Planning & Schedule" {...props} />);

    expect(screen.getByText("Planning & Schedule")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("No records have been added to this module yet.")).toBeInTheDocument());
    expect(api.listModuleRecords).toHaveBeenCalledWith(props.selectedProjectId, "planning");
  });
});
