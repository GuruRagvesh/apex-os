import { salesCrmClientsApi, salesCrmTrainersApi } from "@apex/sales-crm-shared/api";

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPatch = jest.fn();
const mockDelete = jest.fn();
const mockPut = jest.fn();
jest.mock("@apex/shared-auth", () => ({
  api: { get: (...a: unknown[]) => mockGet(...a), post: (...a: unknown[]) => mockPost(...a), patch: (...a: unknown[]) => mockPatch(...a), delete: (...a: unknown[]) => mockDelete(...a), put: (...a: unknown[]) => mockPut(...a) },
  unwrap: (promise: unknown) => promise,
}));

beforeEach(() => { [mockGet, mockPost, mockPatch, mockDelete, mockPut].forEach((m) => m.mockReset()); });

describe("clients API: the committed /api/sales-crm/clients routes and nothing else", () => {
  it("reads with the right paths, query strings and abort signal; blank filters never travel", async () => {
    const controller = new AbortController();
    await salesCrmClientsApi.list({ page: 2, pageSize: 25, search: "acme", status: "", classification: undefined, sortBy: "companyName", sortDirection: "asc" }, controller.signal);
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/clients", { params: { page: 2, pageSize: 25, search: "acme", sortBy: "companyName", sortDirection: "asc" }, signal: controller.signal });
    await salesCrmClientsApi.options({ search: "ac", limit: 10 });
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/clients/options", { params: { search: "ac", limit: 10 }, signal: undefined });
    await salesCrmClientsApi.get("c1", controller.signal);
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/clients/c1", { signal: controller.signal });
    await salesCrmClientsApi.contacts("c1");
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/clients/c1/contacts", { signal: undefined });
    await salesCrmClientsApi.requirements("c1", { page: 3, pageSize: 5, search: "" });
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/clients/c1/requirements", { params: { page: 3, pageSize: 5 }, signal: undefined });
  });

  it("creates and updates; an update always carries the version the editor loaded", async () => {
    const input = { companyName: "Beta", industry: "IT", classification: "SMB", status: "Active", pocFullName: "R S", pocDesignation: "CTO", pocEmail: "r@beta.test" };
    await salesCrmClientsApi.create(input);
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/clients", input);
    await salesCrmClientsApi.update("c1", { website: "https://beta.test", expectedUpdatedAt: "2026-11-05T10:00:00.000Z" });
    expect(mockPatch).toHaveBeenLastCalledWith("/sales-crm/clients/c1", { website: "https://beta.test", expectedUpdatedAt: "2026-11-05T10:00:00.000Z" });
  });

  it("posts activities and follow-ups with the idempotency header only when a key is given", async () => {
    await salesCrmClientsApi.addActivity("c1", { activityType: "CALL", comment: "x" }, "key-12345678");
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/clients/c1/activities", { activityType: "CALL", comment: "x" }, { headers: { "X-Idempotency-Key": "key-12345678" } });
    await salesCrmClientsApi.addActivity("c1", { activityType: "EMAIL", comment: "y" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/clients/c1/activities", { activityType: "EMAIL", comment: "y" }, undefined);
    await salesCrmClientsApi.addFollowup("c1", { type: "Call", nextAction: "Ring", dueAt: "2099-01-01T10:00:00+05:30" }, "key-87654321");
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/clients/c1/followups", { type: "Call", nextAction: "Ring", dueAt: "2099-01-01T10:00:00+05:30" }, { headers: { "X-Idempotency-Key": "key-87654321" } });
    await salesCrmClientsApi.addNote("c1", { body: "note", visibility: "OWNER" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/clients/c1/notes", { body: "note", visibility: "OWNER" });
    await salesCrmClientsApi.completeFollowup("c1", "f1", "done");
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/clients/c1/followups/f1/complete", { completionNote: "done" });
  });

  it("has no delete, archive, owner, or follow-up edit/cancel call", () => {
    expect(Object.keys(salesCrmClientsApi).sort()).toEqual(["addActivity", "addFollowup", "addNote", "completeFollowup", "contacts", "create", "get", "list", "options", "requirements", "update"]);
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockPut).not.toHaveBeenCalled();
  });
});

describe("trainers API: the committed /api/sales-crm/trainers routes and nothing else", () => {
  it("reads with the right paths, query strings and abort signal; blank filters never travel", async () => {
    const controller = new AbortController();
    await salesCrmTrainersApi.list({ page: 1, pageSize: 25, search: "  ", technology: "Java", availability: "ON_LEAVE", sortBy: "experienceYears", sortDirection: "desc" }, controller.signal);
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/trainers", { params: { page: 1, pageSize: 25, technology: "Java", availability: "ON_LEAVE", sortBy: "experienceYears", sortDirection: "desc" }, signal: controller.signal });
    await salesCrmTrainersApi.options({ technology: "Go", availability: "AVAILABLE", limit: 20 });
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/trainers/options", { params: { technology: "Go", availability: "AVAILABLE", limit: 20 }, signal: undefined });
    await salesCrmTrainersApi.get("t1");
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/trainers/t1", { signal: undefined });
    await salesCrmTrainersApi.requirements("t1", { page: 2, pageSize: 5 });
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/trainers/t1/requirements", { params: { page: 2, pageSize: 5 }, signal: undefined });
  });

  it("creates and updates; an update always carries the version the editor loaded", async () => {
    await salesCrmTrainersApi.create({ fullName: "Meera Nair", email: "m@t.test", technologies: ["Python"], dailyRate: 12000 });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/trainers", { fullName: "Meera Nair", email: "m@t.test", technologies: ["Python"], dailyRate: 12000 });
    await salesCrmTrainersApi.update("t1", { availability: "ON_LEAVE", expectedUpdatedAt: "2026-11-05T10:00:00.000Z" });
    expect(mockPatch).toHaveBeenLastCalledWith("/sales-crm/trainers/t1", { availability: "ON_LEAVE", expectedUpdatedAt: "2026-11-05T10:00:00.000Z" });
  });

  it("posts activities (with the idempotency header when keyed), feedback and document links", async () => {
    await salesCrmTrainersApi.addActivity("t1", { activityType: "Call", comment: "x" }, "key-12345678");
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/trainers/t1/activities", { activityType: "Call", comment: "x" }, { headers: { "X-Idempotency-Key": "key-12345678" } });
    await salesCrmTrainersApi.addFeedback("t1", { rating: 5, comment: "Great", requirementId: "r1" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/trainers/t1/feedback", { rating: 5, comment: "Great", requirementId: "r1" });
    await salesCrmTrainersApi.addDocumentLink("t1", { category: "RESUME", fileName: "cv.pdf", url: "https://files.test/cv" });
    expect(mockPost).toHaveBeenLastCalledWith("/sales-crm/trainers/t1/document-links", { category: "RESUME", fileName: "cv.pdf", url: "https://files.test/cv" });
  });

  it("has no upload, delete, archive or owner call", () => {
    expect(Object.keys(salesCrmTrainersApi).sort()).toEqual(["addActivity", "addDocumentLink", "addFeedback", "create", "get", "list", "options", "requirements", "update"]);
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
