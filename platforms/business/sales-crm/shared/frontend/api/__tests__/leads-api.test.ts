import { salesCrmLeadsApi, normalizeLeadPage, LEAD_PAGE_SIZE } from "@apex/sales-crm-shared/api";

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPatch = jest.fn();
const mockPut = jest.fn();
const mockDelete = jest.fn();
jest.mock("@apex/shared-auth", () => ({
  api: { get: (...args: unknown[]) => mockGet(...args), post: (...args: unknown[]) => mockPost(...args), patch: (...args: unknown[]) => mockPatch(...args), put: (...args: unknown[]) => mockPut(...args), delete: (...args: unknown[]) => mockDelete(...args) },
  unwrap: (promise: unknown) => promise,
}));

beforeEach(() => { mockGet.mockReset(); mockPost.mockReset(); mockPatch.mockReset(); mockPut.mockReset(); mockDelete.mockReset(); });

describe("paging: the envelope, and the legacy array during rollout", () => {
  it("accepts the paged envelope as is", () => {
    expect(normalizeLeadPage({ items: [{ id: 1 }], total: 250, page: 2, pageSize: 100 })).toEqual({ items: [{ id: 1 }], total: 250, page: 2, pageSize: 100 });
  });
  it("accepts the legacy bare array as one page holding everything", () => {
    expect(normalizeLeadPage([{ id: 1 }, { id: 2 }])).toEqual({ items: [{ id: 1 }, { id: 2 }], total: 2, page: 1, pageSize: 2 });
    expect(normalizeLeadPage([])).toEqual({ items: [], total: 0, page: 1, pageSize: LEAD_PAGE_SIZE });
  });
  it("copes with an empty or malformed answer", () => {
    expect(normalizeLeadPage(null)).toEqual({ items: [], total: 0, page: 1, pageSize: LEAD_PAGE_SIZE });
    expect(normalizeLeadPage({ items: "nope", total: "x" })).toMatchObject({ items: [], total: 0 });
  });
});

describe("salesCrmLeadsApi.getAll", () => {
  const page = (n: number, count: number, total: number) => ({ items: Array.from({ length: count }, (_, i) => ({ id: `l${(n - 1) * 100 + i + 1}` })), total, page: n, pageSize: 100 });

  it("uses the shared list page size and newest activity first", async () => {
    mockGet.mockResolvedValueOnce(page(1, 3, 3));
    await salesCrmLeadsApi.getAll();
    expect(mockGet).toHaveBeenCalledWith("/sales-crm/leads", { params: { page: 1, pageSize: LEAD_PAGE_SIZE, sortBy: "lastActivityDate", sortDirection: "desc" }, signal: undefined });
  });

  it("walks every page one after another and returns all rows in order, reporting progress", async () => {
    const order: number[] = [];
    mockGet.mockImplementation(async (_url: string, { params }: any) => { order.push(params.page); return page(params.page, params.page === 3 ? 30 : 100, 230); });
    const progress: Array<[number, number]> = [];
    const rows = await salesCrmLeadsApi.getAll({ onPage: (_r, loaded, total) => progress.push([loaded, total]) });
    expect(order).toEqual([1, 2, 3]);
    expect(rows).toHaveLength(230);
    expect(rows[0].id).toBe("l1");
    expect(rows[229].id).toBe("l230");
    expect(progress).toEqual([[100, 230], [200, 230], [230, 230]]);
  });

  it("does not start a page before the previous one has finished (small database pools)", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    mockGet.mockImplementation(async (_url: string, { params }: any) => {
      inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return page(params.page, 100, 300);
    });
    await salesCrmLeadsApi.getAll();
    expect(maxInFlight).toBe(1);
  });

  it("an old backend that answers the bare array still works (one request)", async () => {
    mockGet.mockResolvedValueOnce([{ id: "a" }, { id: "b" }]);
    expect(await salesCrmLeadsApi.getAll()).toEqual([{ id: "a" }, { id: "b" }]);
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("passes the overdue filter and the abort signal to every page, and stops when a later page fails", async () => {
    const controller = new AbortController();
    mockGet.mockResolvedValueOnce(page(1, 100, 250)).mockRejectedValueOnce({ status: 500, message: "boom" });
    await expect(salesCrmLeadsApi.getAll({ overdueOnly: true, signal: controller.signal })).rejects.toMatchObject({ status: 500 });
    expect(mockGet).toHaveBeenNthCalledWith(1, "/sales-crm/leads", { params: expect.objectContaining({ overdueOnly: true }), signal: controller.signal });
    expect(mockGet).toHaveBeenCalledTimes(2);
  });
});

describe("salesCrmLeadsApi routes", () => {
  it("uses the real Apex routes and methods", async () => {
    await salesCrmLeadsApi.update("l1", { company: "X" });
    expect(mockPatch).toHaveBeenCalledWith("/sales-crm/leads/l1", { company: "X" });
    await salesCrmLeadsApi.reassignOwner("l1", "u2");
    expect(mockPatch).toHaveBeenCalledWith("/sales-crm/leads/l1/owner", { ownerId: "u2" });
    await salesCrmLeadsApi.changeStage("l1", { stage: "Cold", comment: "c", stageChangeRequestId: "r" });
    expect(mockPost).toHaveBeenCalledWith("/sales-crm/leads/l1/stage-change", expect.objectContaining({ stage: "Cold" }));
    await salesCrmLeadsApi.checkIdentity("+91900");
    expect(mockPost).toHaveBeenCalledWith("/sales-crm/leads/identity-check", { phone: "+91900" }, { signal: undefined });
    await salesCrmLeadsApi.getEligibleOwners();
    expect(mockGet).toHaveBeenCalledWith("/sales-crm/lead-owners");
    await salesCrmLeadsApi.saveColumns([{ id: "company" }]);
    expect(mockPut).toHaveBeenCalledWith("/sales-crm/leads/columns", { columns: [{ id: "company" }] });
    await salesCrmLeadsApi.remove("l1");
    expect(mockDelete).toHaveBeenCalledWith("/sales-crm/leads/l1");
  });

  it("sends the idempotency key as a header on call logs", async () => {
    await salesCrmLeadsApi.logCall("l1", { notes: "n" }, "key-1");
    expect(mockPost).toHaveBeenCalledWith("/sales-crm/leads/l1/call-logs", { notes: "n" }, { headers: { "X-Idempotency-Key": "key-1" } });
  });
});

describe("salesCrmLeadsApi.create idempotency", () => {
  it("sends the key as X-Idempotency-Key, and sends no header when there is no key", async () => {
    await salesCrmLeadsApi.create({ company: "X" }, "create-key-0001");
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/leads", { company: "X" }, { headers: { "X-Idempotency-Key": "create-key-0001" } });
    await salesCrmLeadsApi.create({ company: "Y" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/leads", { company: "Y" }, undefined);
  });
});
