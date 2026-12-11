import { afterEach, describe, expect, it, vi } from "vitest";
import { api, entityApi, listHistory } from "./api";

const projectId = "11111111-1111-4111-8111-111111111111";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("api", () => {
  it("loads public branding without authentication", async () => {
    const fetchMock = stubFetch({ name: "Example Construction", logo_url: null });

    await api.getPublicBranding();

    expect(fetchMock.mock.calls[0][0]).toBe("/api/public/branding");
  });

  it("loads and saves company settings through the platform service", async () => {
    const fetchMock = stubFetch({ singleton: true, name: "Example Construction" });

    await api.getCompanySettings();
    await api.saveCompanySettings({ name: "Example Construction", currency: "USD", timezone: "UTC", week_start: "Monday", report_header: "Example" });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/platform/admin/settings",
      "/api/platform/admin/settings"
    ]);
    expect(fetchMock.mock.calls[1][1].method).toBe("PUT");
  });
});

describe("entityApi", () => {
  it("sends each entity to its owning service", async () => {
    const fetchMock = stubFetch([]);

    await entityApi("cost_items").list(projectId);
    await entityApi("purchase_orders").list(projectId);
    await entityApi("wbs_packages").list(projectId);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `/api/cost/projects/${projectId}/cost-items`,
      `/api/resources/projects/${projectId}/purchase-orders`,
      `/api/projects/${projectId}/wbs-packages`
    ]);
  });

  it("encodes server-side list filters", async () => {
    const fetchMock = stubFetch({ items: [], next_cursor: null });

    await entityApi("purchase_orders").list(projectId, { q: "cement", filters: { status: "Requested" }, sort: "-updated_at" });

    expect(fetchMock.mock.calls[0][0]).toBe(`/api/resources/projects/${projectId}/purchase-orders?q=cement&sort=-updated_at&filter%5Bstatus%5D=Requested`);
  });

  it("normalizes legacy array list responses", async () => {
    stubFetch([{ id: "a", project_id: projectId, status: "Requested" }]);

    const page = await entityApi("purchase_orders").list(projectId);

    expect(page).toEqual({ items: [{ id: "a", project_id: projectId, status: "Requested" }], next_cursor: null });
  });

  it("posts flat fields as JSON", async () => {
    const fetchMock = stubFetch({ id: "a" }, 201);
    const input = { material: "Cement", quantity: 40, unit: "bag", supplier_id: null, status: "Requested" };

    await entityApi("purchase_orders").create(projectId, input);

    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual(input);
  });

  it("reads history from the entity's service", async () => {
    const fetchMock = stubFetch([]);

    await listHistory("resources", projectId, { entity: "crews", limit: 10 });

    expect(fetchMock.mock.calls[0][0]).toBe(`/api/resources/projects/${projectId}/history?limit=10&entity=crews`);
  });
});
