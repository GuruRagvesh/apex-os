import { salesCrmRequirementsApi } from "@apex/sales-crm-shared/api";

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPatch = jest.fn();
const mockDelete = jest.fn();
jest.mock("@apex/shared-auth", () => ({
  api: { get: (...a: unknown[]) => mockGet(...a), post: (...a: unknown[]) => mockPost(...a), patch: (...a: unknown[]) => mockPatch(...a), delete: (...a: unknown[]) => mockDelete(...a) },
  unwrap: (promise: unknown) => promise,
}));

beforeEach(() => { [mockGet, mockPost, mockPatch, mockDelete].forEach((m) => m.mockReset()); });

describe("requirements API: the committed /api/sales-crm/requirements routes and nothing else", () => {
  it("reads with the right paths, query strings and abort signal; blank filters never travel", async () => {
    const controller = new AbortController();
    await salesCrmRequirementsApi.queue({ view: "review", search: "  ", page: 2, pageSize: 25 }, controller.signal);
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/requirements/sourcing", { params: { view: "review", page: 2, pageSize: 25 }, signal: controller.signal });
    await salesCrmRequirementsApi.listFulfilled({ search: "aws" });
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/requirements/fulfilled", { params: { search: "aws" }, signal: undefined });
    await salesCrmRequirementsApi.get("r1", controller.signal);
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/requirements/r1", { signal: controller.signal });
    await salesCrmRequirementsApi.matches("r1");
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/requirements/r1/trainer-matches", { signal: undefined });
  });

  it("an update always carries the version the editor loaded", async () => {
    await salesCrmRequirementsApi.update("r1", { title: "New", expectedUpdatedAt: "2026-11-05T10:00:00.000Z" });
    expect(mockPatch).toHaveBeenLastCalledWith("/sales-crm/requirements/r1", { title: "New", expectedUpdatedAt: "2026-11-05T10:00:00.000Z" });
  });

  it("creates, notes and logs activities", async () => {
    await salesCrmRequirementsApi.createDirect({ title: "T", clientId: "c1", pocId: "p1", creationRequestId: "req-12345678" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/requirements/fulfilled", { title: "T", clientId: "c1", pocId: "p1", creationRequestId: "req-12345678" });
    await salesCrmRequirementsApi.addNote("r1", { body: "b" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/requirements/r1/notes", { body: "b" });
    await salesCrmRequirementsApi.addActivity("r1", { activityType: "CALL", comment: "c" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/requirements/r1/activities", { activityType: "CALL", comment: "c" });
    await salesCrmRequirementsApi.setFulfilledStatus("r1", "Completed");
    expect(mockPatch).toHaveBeenLastCalledWith("/sales-crm/requirements/fulfilled/r1/status", { status: "Completed" });
  });

  it("sourcing: recalculate, select, bulk select, review with the approval the reviewer saw, and links", async () => {
    await salesCrmRequirementsApi.recalculate("r1");
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/requirements/r1/trainer-matches/recalculate", {});
    await salesCrmRequirementsApi.selectTrainer("r1", { trainerId: "t1" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/requirements/r1/trainers", { trainerId: "t1" });
    await salesCrmRequirementsApi.bulkSelect("r1", ["t1", "t2"]);
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/requirements/r1/trainers/bulk", { trainerIds: ["t1", "t2"] });
    await salesCrmRequirementsApi.review("r1", "m1", { status: "APPROVED", approvedRate: 1000, expectedApprovedMappingId: null });
    expect(mockPatch).toHaveBeenLastCalledWith("/sales-crm/requirements/r1/trainers/m1", { status: "APPROVED", approvedRate: 1000, expectedApprovedMappingId: null });
    await salesCrmRequirementsApi.addDocumentLink("r1", { category: "CLIENT_PO", fileName: "po", url: "https://files.test/po" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/requirements/r1/document-links", { category: "CLIENT_PO", fileName: "po", url: "https://files.test/po" });
    await salesCrmRequirementsApi.transfer("r1", "transfer-12345678");
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/requirements/r1/transfer", { transferIdempotencyKey: "transfer-12345678" });
    await salesCrmRequirementsApi.deleteDocument("r1", "d1");
    expect(mockDelete).toHaveBeenLastCalledWith("/sales-crm/requirements/r1/documents/d1");
  });

  it("has no call that deletes a requirement or moves a file", () => {
    expect(Object.keys(salesCrmRequirementsApi).sort()).toEqual([
      "addActivity", "addDocumentLink", "addNote", "bulkSelect", "createDirect", "deleteDocument", "get", "listFulfilled", "matches", "queue", "recalculate", "review", "selectTrainer", "setFulfilledStatus", "transfer", "update",
    ]);
  });
});
