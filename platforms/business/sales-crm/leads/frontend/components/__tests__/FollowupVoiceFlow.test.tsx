import { screen, fireEvent, waitFor } from "@testing-library/react";
import FollowupTab from "../FollowupTab";
import { OWNER_ACTIONS, followupRow, followupsApi, makeLead, renderWithQuery, serverError } from "../../__tests__/test-utils";

const mockApi = followupsApi();
let mockActions: string[] = OWNER_ACTIONS;
jest.mock("@apex/sales-crm-shared/api", () => ({
  salesCrmFollowupsApi: new Proxy({}, { get: (_t, key: string) => (mockApi as any)[key] }),
  useSalesCrmAccess: (selector: (state: any) => unknown) => selector({ entitlement: { actions: mockActions } }),
}));
jest.mock("@apex/sales-crm-shared", () => ({
  ...jest.requireActual("@apex/sales-crm-shared"),
  useAuth: () => ({ user: { id: "u1", name: "User u1", role: "EMPLOYEE" } }),
}));
// The recorder itself is covered in VoiceNote.test.tsx; here it just hands the dialog a finished recording.
jest.mock("../VoiceNote", () => ({
  ...jest.requireActual("../VoiceNote"),
  VoiceNoteRecorder: ({ onChange }: any) => <button type="button" onClick={() => onChange({ blob: new Blob(["a"], { type: "audio/webm;codecs=opus" }), durationSeconds: 7 })}>stub-record</button>,
}));

const futureDate = () => { const d = new Date(Date.now() + 3 * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

async function openAndFill() {
  renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: /Add Follow-up/i }));
  fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: futureDate() } });
  fireEvent.change(document.querySelector('input[type="time"]')!, { target: { value: "10:30" } });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockActions = OWNER_ACTIONS;
  mockApi.list.mockResolvedValue([]);
  mockApi.create.mockResolvedValue({ id: "new1" });
});

describe("follow-up save with a voice note", () => {
  it("saves without a voice note and never calls the upload endpoint", async () => {
    await openAndFill();
    fireEvent.click(screen.getByRole("button", { name: "Save Follow-up" }));
    await waitFor(() => expect(mockApi.create).toHaveBeenCalledTimes(1));
    expect(mockApi.uploadVoiceNote).not.toHaveBeenCalled();
  });

  it("creates the follow-up, then uploads the recording to it", async () => {
    await openAndFill();
    fireEvent.click(screen.getByText("stub-record"));
    fireEvent.click(screen.getByRole("button", { name: "Save Follow-up" }));
    await waitFor(() => expect(mockApi.uploadVoiceNote).toHaveBeenCalledTimes(1));
    const [leadId, followupId, file, seconds] = mockApi.uploadVoiceNote.mock.calls[0] as any[];
    expect([leadId, followupId, seconds]).toEqual(["l1", "new1", 7]);
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("voice-note.webm");
    expect(file.type).toBe("audio/webm");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("an upload failure is explicit and recoverable: retry uploads again without creating a second follow-up", async () => {
    mockApi.uploadVoiceNote.mockRejectedValueOnce(serverError(500, "storage down"));
    await openAndFill();
    fireEvent.click(screen.getByText("stub-record"));
    fireEvent.click(screen.getByRole("button", { name: "Save Follow-up" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The follow-up was saved, but its voice note was not uploaded");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry voice upload" }));
    await waitFor(() => expect(mockApi.uploadVoiceNote).toHaveBeenCalledTimes(2));
    expect(mockApi.create).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("lets the person continue without the voice note after a failed upload", async () => {
    mockApi.uploadVoiceNote.mockRejectedValueOnce(serverError(500, "storage down"));
    await openAndFill();
    fireEvent.click(screen.getByText("stub-record"));
    fireEvent.click(screen.getByRole("button", { name: "Save Follow-up" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Continue without voice note" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mockApi.uploadVoiceNote).toHaveBeenCalledTimes(1);
  });
});

describe("voice note card controls", () => {
  const note = { fileName: "voice-note.webm", mimeType: "audio/webm", sizeBytes: 10, durationSeconds: 14 };
  it("offers Replace and Remove only with followups.manage, and shows nothing when the server sent no note", async () => {
    mockApi.list.mockResolvedValue([followupRow({ voiceNote: note }), followupRow({ id: "f2", nextAction: "Other", voiceNote: null })]);
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(await screen.findAllByRole("button", { name: "Play voice note" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Replace" })).toBeInTheDocument();
  });
  it("hides Replace and Remove from a read-only viewer", async () => {
    mockActions = ["leads.view"];
    mockApi.list.mockResolvedValue([followupRow({ voiceNote: note })]);
    renderWithQuery(<FollowupTab lead={makeLead()} onUpdate={jest.fn()} />);
    expect(await screen.findByRole("button", { name: "Play voice note" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();
  });
});
