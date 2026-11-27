import { salesCrmDashboardApi } from "@apex/sales-crm-shared/api";

const mockGet = jest.fn();
jest.mock("@apex/shared-auth", () => ({
  api: { get: (...a: unknown[]) => mockGet(...a) },
  unwrap: (promise: unknown) => promise,
}));

beforeEach(() => mockGet.mockReset());

describe("dashboard API: four read-only routes, the query and nothing else", () => {
  it("each call goes to its own route with exactly the mode and period and the abort signal", async () => {
    const controller = new AbortController();
    const params = { mode: "team", dateRange: "week" } as const;
    await salesCrmDashboardApi.summary(params, controller.signal);
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/dashboard/summary", { params, signal: controller.signal });
    await salesCrmDashboardApi.actionBoard(params);
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/dashboard/action-board", { params, signal: undefined });
    await salesCrmDashboardApi.ownerPerformance(params);
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/dashboard/owner-performance", { params, signal: undefined });
    await salesCrmDashboardApi.needsAttention(params);
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/dashboard/needs-attention", { params, signal: undefined });
  });

  it("exposes only reads: no create, update or delete", () => {
    // The unified Dashboard adds its section, filter-option, capability and export reads (all GET, including the drilldown lists and the CSV export).
    expect(Object.keys(salesCrmDashboardApi).sort()).toEqual(["actionBoard", "actionBoardPage", "capabilities", "drilldown", "exportSection", "exportSectionCsv", "filterOptions", "needsAttention", "ownerPerformance", "section", "summary"]);
  });
});
