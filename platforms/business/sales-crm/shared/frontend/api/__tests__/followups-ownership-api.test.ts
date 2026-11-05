import { salesCrmFollowupsApi, salesCrmOwnershipApi } from "@apex/sales-crm-shared/api";

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPatch = jest.fn();
const mockDelete = jest.fn();
jest.mock("@apex/shared-auth", () => ({
  api: { get: (...a: unknown[]) => mockGet(...a), post: (...a: unknown[]) => mockPost(...a), patch: (...a: unknown[]) => mockPatch(...a), delete: (...a: unknown[]) => mockDelete(...a) },
  unwrap: (promise: unknown) => promise,
}));

beforeEach(() => { mockGet.mockReset(); mockPost.mockReset(); mockPatch.mockReset(); mockDelete.mockReset(); });

describe("follow-up API: the committed /api/sales-crm routes and nothing else", () => {
  it("uses the six follow-up routes with the right methods and bodies", async () => {
    const controller = new AbortController();
    await salesCrmFollowupsApi.list("l1", controller.signal);
    expect(mockGet).toHaveBeenCalledWith("/sales-crm/leads/l1/followups", { signal: controller.signal });
    await salesCrmFollowupsApi.create("l1", { type: "Call", followupDate: "2099-01-01", followupTime: "10:00", creationRequestId: "req-1" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/leads/l1/followups", { type: "Call", followupDate: "2099-01-01", followupTime: "10:00", creationRequestId: "req-1" });
    await salesCrmFollowupsApi.update("l1", "f1", { dueAt: "2099-01-01T10:00:00+05:30" });
    expect(mockPatch).toHaveBeenLastCalledWith("/sales-crm/leads/l1/followups/f1", { dueAt: "2099-01-01T10:00:00+05:30" });
    await salesCrmFollowupsApi.remove("l1", "f1");
    expect(mockDelete).toHaveBeenCalledWith("/sales-crm/leads/l1/followups/f1");
    await salesCrmFollowupsApi.complete("l1", "f1", "done");
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/leads/l1/followups/f1/complete", { completionNote: "done" });
    await salesCrmFollowupsApi.updateById("f1", { note: "n" });
    expect(mockPatch).toHaveBeenLastCalledWith("/sales-crm/followups/f1", { note: "n" });
  });

  it("has no cancel call (there is no Cancelled status)", () => {
    expect(Object.keys(salesCrmFollowupsApi).sort()).toEqual(["complete", "create", "list", "remove", "update", "updateById"]);
  });
});

describe("ownership API: the committed routes, no cancel", () => {
  it("creates, lists, approves and rejects on the four ownership routes", async () => {
    await salesCrmOwnershipApi.createRequest("l1", { newOwnerId: "u2", reason: "r" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/leads/l1/ownership-requests", { newOwnerId: "u2", reason: "r" });
    await salesCrmOwnershipApi.list();
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/ownership-requests", { params: {}, signal: undefined });
    await salesCrmOwnershipApi.list({ status: "PENDING", leadId: "l1" });
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/ownership-requests", { params: { status: "PENDING", leadId: "l1" }, signal: undefined });
    await salesCrmOwnershipApi.approve("r1", "ok");
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/ownership-requests/r1/approve", { comment: "ok" });
    await salesCrmOwnershipApi.reject("r1");
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/ownership-requests/r1/reject", {});
  });

  it("exposes exactly four calls: no cancel, and no second direct owner-change route", () => {
    expect(Object.keys(salesCrmOwnershipApi).sort()).toEqual(["approve", "createRequest", "list", "reject"]);
  });
});
