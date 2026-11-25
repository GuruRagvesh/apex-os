import { salesCrmDealsApi } from "@apex/sales-crm-shared/api";

const mockGet = jest.fn();
const mockPatch = jest.fn();
jest.mock("@apex/shared-auth", () => ({
  api: { get: (...a: unknown[]) => mockGet(...a), patch: (...a: unknown[]) => mockPatch(...a) },
  unwrap: (promise: unknown) => promise,
}));

beforeEach(() => { mockGet.mockReset(); mockPatch.mockReset(); });

describe("deals API: the committed /api/sales-crm/deals routes and nothing else", () => {
  it("lists with the right path, only the filters that have a value, and the abort signal", async () => {
    const controller = new AbortController();
    await salesCrmDealsApi.list({ search: "  ", stage: "Won", paymentStatus: "", page: 2, pageSize: 25 }, controller.signal);
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/deals", { params: { stage: "Won", page: 2, pageSize: 25 }, signal: controller.signal });
    await salesCrmDealsApi.list();
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/deals", { params: {}, signal: undefined });
  });

  it("an update always carries the version the editor loaded", async () => {
    await salesCrmDealsApi.update("d1", { stage: "Won", expectedUpdatedAt: "2026-11-12T10:00:00.000Z" });
    expect(mockPatch).toHaveBeenLastCalledWith("/sales-crm/deals/d1", { stage: "Won", expectedUpdatedAt: "2026-11-12T10:00:00.000Z" });
  });

  it("exposes exactly list and update: no create here (a deal is created from its lead) and no delete", () => {
    expect(Object.keys(salesCrmDealsApi).sort()).toEqual(["list", "update"]);
  });
});
