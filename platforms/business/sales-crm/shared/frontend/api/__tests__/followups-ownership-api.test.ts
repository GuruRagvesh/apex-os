import { salesCrmFollowupsApi } from "@apex/sales-crm-shared/api";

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
  it("uses the follow-up routes with the right methods and bodies", async () => {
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
    const voice = new File(["voice"], "note.webm", { type: "audio/webm" });
    await salesCrmFollowupsApi.uploadVoiceNote("l1", "f1", voice, 12.2);
    const uploadBody = mockPost.mock.calls.at(-1)?.[1] as FormData;
    expect(mockPost.mock.calls.at(-1)?.[0]).toBe("/sales-crm/leads/l1/followups/f1/voice-note");
    expect(uploadBody.get("file")).toBe(voice);
    expect(uploadBody.get("durationSeconds")).toBe("13");
    await salesCrmFollowupsApi.downloadVoiceNote("l1", "f1");
    expect(mockGet).toHaveBeenLastCalledWith("/sales-crm/leads/l1/followups/f1/voice-note", { responseType: "blob" });
    await salesCrmFollowupsApi.removeVoiceNote("l1", "f1");
    expect(mockDelete).toHaveBeenLastCalledWith("/sales-crm/leads/l1/followups/f1/voice-note");
  });

  it("has no cancel call (there is no Cancelled status)", () => {
    expect(Object.keys(salesCrmFollowupsApi).sort()).toEqual(["complete", "create", "downloadVoiceNote", "list", "remove", "removeVoiceNote", "update", "updateById", "uploadVoiceNote"]);
  });
});
